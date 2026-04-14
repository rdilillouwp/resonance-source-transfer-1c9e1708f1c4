import type { Express } from "express";
import type { Server } from "http";
import cookieParser from "cookie-parser";
import { storage } from "./storage";
import type { CrossRunPattern, PhaseExecution, AuditLog, Session, InsertBenchmarkCase, BenchmarkCaseCategory, BenchmarkCaseVerdict, BenchmarkCaseConfidence, BenchmarkCaseProtocolStatus, BenchmarkCaseSourceType, InviteCode } from "@shared/schema";
import type { OutputBundle } from "@shared/canonical-types";
import { sessions, auditLogs, crossRunPatterns, resonancePatterns, organizations, inviteCodes, userSessions, evidenceClaims, billingOrganizations, creditsLedger, phaseExecutions } from "@shared/schema";
import { db, startPoolHealthCheck, startPoolMetricsLogging } from "./db";
import { sql, eq, and, or, desc, ilike, gte, lte } from "drizzle-orm";
import { api } from "@shared/routes";
import { ALL_PHASE_IDS, PHASE_NAME_MAP } from "@shared/constants";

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
import { advanceSession } from "./lib/runtime/phase-controller";
import { resolveFinalPublicAnswer as resolveFinalPublicAnswerV2 } from "./lib/runtime/final-answer-resolver";
import { extractInvariantStructure, getStructureBlocks, lockAllBlocks, scheduleCleanup, setInteractionSignal, getInteractionSignal } from "./lib/runtime/structure-stream";
import { testTimingStore } from "./lib/runtime/test-mode-executor";
const activeAdminTestRuns = new Set<string>();
import { logSessionEvent, logTelemetryEvent } from "./lib/runtime/audit-logger";
import { detectSimulatedMemory } from "./lib/runtime/simulated-memory-detector";
import { seedEfRegistry } from "./lib/runtime/seed-ef-registry";
import { registerV1Routes, seedProtocolTiers, seedSubscriptionPlans, seedCreditPacks, buildProofChain } from "./v1-routes";
import { runStressTest, stressRunStore, DEFAULT_LIMITS } from "./lib/runtime/efdl-stress-test";
import { generateImageBuffer } from "./replit_integrations/image/client";
import { callModel, resolveAdminApiKey, getAdminIntegratedProviders, getDefaultModelForProvider } from "./lib/runtime/providers";
import { injectRetrospectiveFailure, precomputeInjectionSignatures, type FailureCode } from "./lib/runtime/failure-hardening-engine";
import { createHash, randomUUID } from "crypto";
import { sanitizeProtocolOutput } from "./lib/output-sanitizer";
import { sanitizeRouteProfile, sanitizeRecoveryReason, sanitizeSelfCorrectionReport, sanitizeSessionForPublic, sanitizePhaseId, sanitizeDisplayMode } from "@shared/public-mappings";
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
  registerLegacyRouteDelegates,
  type GovernorTier,
  type EscalationEvent,
} from "./lib/runtime/execution-governor";
import { generateCertificate } from "./lib/certificate-generator";
import { generateProofCertificate } from "./lib/runtime/certificate-generator";
import { generateDecisionCertificate, verifyCertificateIntegrity, renderCertificateHtml, renderCertificateHtmlPublic } from "./lib/runtime/decision-certificate-generator";
import { sendCompletionNotification, sendRunCompletionEmail, sendRunStartEmail, sendStuckSessionNotification, isEmailConfigured } from "./lib/email-service";
import { lookupIpIntelligence, getIpIntelligence } from "./lib/intelligence/ip-lookup";
import { aggregateBehavior } from "./lib/intelligence/behavioral-aggregator";
import { generateRiskAnalysis, saveUserProfile, getUserProfile } from "./lib/intelligence/risk-scorer";
import { runMultiPerspectiveAnalysis, getPerspectivePool, type PerspectiveAnalysisResult } from "./lib/runtime/perspective-engine";
import type { ProviderName } from "./lib/runtime/providers";
import { verifyWebhookSignature, isPaypalConfigured, verifyPaypalConfiguration, createOrder, captureOrder, checkPaypalHealth, validateCapturedAmount } from "./lib/paypal-service";
import { registerAuthRoutes, getAuthenticatedAccount, requireAdminAccount, checkIsAdmin, deleteAuthSession } from "./auth-routes";
import { serializeBundleForPublic, serializeSessionViewForPublic, serializeSessionStatusForPublic, serializeObjectiveScoresForPublic, serializeReportForPublic, serializeProofPayloadForPublic, serializeComparativeAnalysisForPublic, serializeAiSummaryForPublic } from "./lib/admin-access-control/public-serializers";
import { detectMultipleQuestions, MULTI_QUESTION_REJECTION_MESSAGE } from "./lib/system-boundary";
import { computeReportState, computeReportStateSnapshotFirst, extractReportStateFromSnapshot, deriveAnswerQuality, deriveVerdictLabel, deriveReportSummary, normalizeOutputStatus, normalizeOutputStatusSnapshotFirst } from "./lib/runtime/report-state";

import type { Request, Response } from "express";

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
const sessionStore = new Map<number, { output: string; loading: boolean; error?: string; input: string }>();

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
  answerQuality?: "pass" | "provisional" | "fail"
) {
  const integrityScore = computeIntegrityScore(status, totalRetries, completedPhases.length, routePhaseCount, externalConstraintRetries, tier);
  const inputHash = createHash("sha256").update(input || "").digest("hex").slice(0, 16);
  const execData = `${sessionId}:${completedPhases.join(",")}:${totalRetries}:${status}`;
  const executionHash = createHash("sha256").update(execData).digest("hex").slice(0, 16);
  const allRouteCompleted = status === "completed" && completedPhases.length >= routePhaseCount;

  let validationResult: string;
  if (tier && (status === "completed" || status === "hardlocked")) {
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
      await storage.updateSessionStatus(sessionId, "failed", routeLength);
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

  const session = await storage.getSession(sessionId);
  let routePhases = session?.phaseRoute ?? ALL_PHASE_IDS.slice();
  const sessionCreatedAt = session?.createdAt ? new Date(session.createdAt).getTime() : Date.now();
  const routeProfile = (session?.routeProfile as string) || "standard";
  const EXTENDED_ROUTE_PROFILES = new Set(["test_mode", "test_mode_full", "sequential_test"]);
  const SESSION_MAX_RUNTIME_MS = EXTENDED_ROUTE_PROFILES.has(routeProfile)
    ? 60 * 60 * 1000
    : 30 * 60 * 1000;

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
            await storage.updateSessionStatus(sessionId, "failed", i);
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
                    await storage.updateSessionStatus(sessionId, "completed_with_errors", i);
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
                  await storage.updateSessionStatus(sessionId, "completed_with_errors", i);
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
      const budgetCheck = checkBudgetExceeded(governorTier, governorModelCallCount, Date.now() - governorLoopStartMs, routeProfile, { completedPhases: completedPhaseIds.size, totalPhases: routePhases.length });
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
          } catch (_) {}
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
        await storage.updateSessionStatus(sessionId, "completed_with_errors", routePhases.length);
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
                await storage.updateSessionFinalizationStatus(
                  sessionId,
                  alignResult.alignmentVerdict === "failed" ? "alignment_failure" : "completed_degraded",
                  alignResult.alignmentVerdict,
                  `Decision alignment score: ${alignResult.alignmentScore.toFixed(2)}. ${alignResult.unsupportedClaims.length} unsupported claims.`
                );
              }
            }
          } catch (alignErr) {
            console.error(`[ALIGNMENT-GATE] Session ${sessionId}: check failed:`, alignErr);
          }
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
          await storage.updateSessionSynthesizedOutput(sessionId, synthResult.synthesizedOutput);
          if (synthResult.contradictionFlags && synthResult.contradictionFlags.length > 0) {
            await storage.updateSessionAdaptiveIntelligence(sessionId, { contradictionFlags: synthResult.contradictionFlags });
          }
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
                await storage.updateSessionStatus(sessionId, "completed_with_errors", -1);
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
                await storage.updateSessionStatus(sessionId, "completed", -1);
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

          await storage.updateSessionSynthesizedOutput(sessionId, synthResult.synthesizedOutput);
          if (synthResult.contradictionFlags && synthResult.contradictionFlags.length > 0) {
            await storage.updateSessionAdaptiveIntelligence(sessionId, { contradictionFlags: synthResult.contradictionFlags });
          }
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
              await storage.updateSessionStatus(sessionId, "completed_with_errors", -1);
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
            await storage.updateSessionStatus(sessionId, "failed", routePhases.length);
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
          await storage.updateSessionStatus(sessionId, "failed", routePhases.length).catch(err =>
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
            await storage.updateSessionStatus(sessionId, "failed", routePhases.length).catch(err =>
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
      await storage.updateSessionFinalizationStatus(sessionId, "execution_failure", "failed", `Execution error: ${errMsg}`);
    } catch (statusErr) {
      console.error(`[SEQ] Failed to update session ${sessionId} status to failed:`, statusErr);
    }

    try {
      await storage.restoreSessionCredits(sessionId);
    } catch (creditErr) {
      console.error(`[SEQ] Failed to restore credits for session ${sessionId}:`, creditErr);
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
              await storage.updateSessionStatus(sessionId, "completed_with_errors", errPhaseIndex);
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
      sendCompletionNotification(sessionId, "failed", resolvedErrEmail).catch(e => {
        console.error(`[SEQ] Email notification error for session ${sessionId}:`, e);
      });
    } catch (notifErr) {
      console.error(`[SEQ] Session ${sessionId}: Failed to send failure notification:`, notifErr);
    }

    console.error(`[SEQ] Session ${sessionId} loop terminated — original error: ${errMsg}`);
  } finally {
    activeSequentialLoops.delete(sessionId);
    sessionAbortControllers.delete(sessionId);
  }
}

// Analysis profile: core interpretation + emotional defense + final delivery (13 phases)
const ANALYSIS_ROUTE = [
  "phase_1","phase_2","phase_3","phase_4","phase_5","phase_6",
  "phase_17","phase_19","phase_20","phase_21","phase_22","phase_23","phase_24",
];

// Creative profile: analysis + marketing voice + suppression risk + identity protection (16 phases)
const CREATIVE_ROUTE = [
  "phase_1","phase_2","phase_3","phase_4","phase_5","phase_6","phase_7",
  "phase_12","phase_15","phase_17","phase_19","phase_20","phase_21","phase_22","phase_23","phase_24",
];

// Psychological profile: 10 dedicated psych-specific phases for deep layered analysis
const PSYCH_ROUTE = [
  "psych_1","psych_2","psych_3","psych_4","psych_5",
  "psych_6","psych_7","psych_8","psych_9","psych_10",
];

const UNIVERSAL_PHASES = ["phase_1","phase_2","phase_3","phase_5","phase_6"];
const CLOSING_SEQUENCE = ["phase_19","phase_20","phase_21","phase_22","phase_23","phase_24"];

const PHASE_RELEVANCE: Record<string, { signals: RegExp[]; categories: string[]; typeIds: string[]; tiers: string[] }> = {
  phase_4: {
    signals: [/\bcopyright\b/i,/\btrademark\b/i,/\bIP\b/,/\bintellectual\s+property\b/i,/\bparody\b/i,/\bfair\s+use\b/i,/\blicens/i,/\bcommercial\s+use\b/i,/\bbrand\b/i,/\blogo\b/i,/\bregistered\b/i,/\bpatent\b/i,/\blegal\b/i],
    categories: ["investigation","logic"],
    typeIds: [],
    tiers: [],
  },
  phase_7: {
    signals: [/\blyric/i,/\bsong\b/i,/\bstory\b/i,/\bpoem\b/i,/\bcreative\b/i,/\bwriting\b/i,/\bartist/i,/\balbum\b/i,/\bmusic\b/i,/\bdescription/i,/\btitle/i,/\bcopy\b/i],
    categories: ["creativity","patterns","advanced"],
    typeIds: ["song-psych","lyric-emotional","story-theme","character-profile","audience-targeting","symbolic-meaning"],
    tiers: ["creative"],
  },
  phase_8: {
    signals: [/\bplatform\b/i,/\bsocial\s+media\b/i,/\byoutube\b/i,/\btiktok\b/i,/\binstagram\b/i,/\btwitter\b/i,/\breddit\b/i,/\bpost\b/i,/\bpublish/i,/\bcontent\s+modera/i,/\bcommunity\s+guideline/i],
    categories: ["communication"],
    typeIds: [],
    tiers: [],
  },
  phase_9: {
    signals: [/\btraffic\b/i,/\bforecast/i,/\bcommercial\b/i,/\bmarket/i,/\bdistribut/i,/\bsales\b/i,/\brevenue\b/i,/\bmonetiz/i],
    categories: ["strategy"],
    typeIds: [],
    tiers: [],
  },
  phase_9b: {
    signals: [/\bclaim\b/i,/\bfact\b/i,/\bevidence\b/i,/\bsource\b/i,/\bverif/i,/\bcredib/i,/\bproof\b/i,/\baccuracy\b/i,/\breliab/i],
    categories: ["investigation","logic","research","deception"],
    typeIds: ["witness-statement","info-reliability","ai-verification","contradiction-analysis"],
    tiers: ["analysis"],
  },
  phase_10: {
    signals: [/\baffiliate\b/i,/\bfeedback\b/i,/\bpartner/i,/\bsponsored\b/i,/\bad\b/i,/\badvertis/i],
    categories: ["strategy"],
    typeIds: [],
    tiers: [],
  },
  phase_11: {
    signals: [/\bbundle\b/i,/\bpackag/i,/\bdeliver/i,/\bdistribut/i],
    categories: ["strategy"],
    typeIds: [],
    tiers: [],
  },
  phase_12: {
    signals: [/\bmarketing\b/i,/\bbrand/i,/\bcampaign\b/i,/\bcopy\b/i,/\bvoice\b/i,/\btone\b/i,/\bmessag/i,/\bpitch\b/i,/\blyric/i,/\bsong\b/i,/\bcreative\b/i],
    categories: ["creativity","communication"],
    typeIds: ["song-psych","lyric-emotional","audience-targeting","persuasion-strategy"],
    tiers: ["creative"],
  },
  phase_13: {
    signals: [/\bplaceholder\b/i,/\btemplate\b/i,/\bdraft\b/i],
    categories: [],
    typeIds: [],
    tiers: [],
  },
  phase_14: {
    signals: [/\bSEO\b/i,/\bsearch\s+engine\b/i,/\bmeta\s+data\b/i,/\bmetadata\b/i,/\bkeyword/i,/\branking\b/i],
    categories: [],
    typeIds: [],
    tiers: [],
  },
  phase_15: {
    signals: [/\bsuppress/i,/\bcensor/i,/\bban\b/i,/\bblock/i,/\bflag/i,/\bremov/i,/\bviolat/i,/\bmoderat/i,/\bplatform\b/i],
    categories: [],
    typeIds: [],
    tiers: ["creative"],
  },
  phase_15b: {
    signals: [/\bbehavior/i,/\bpattern\b/i,/\bresonan/i,/\bpsych/i,/\bcognit/i,/\bsubconscious\b/i,/\barchetype\b/i],
    categories: ["psychology","patterns","advanced","self-reflection"],
    typeIds: ["psych-pattern","behavioral-pattern","archetype-detection","symbolic-resonance"],
    tiers: ["creative"],
  },
  phase_16: {
    signals: [/\bvariant/i,/\balternative\b/i,/\bsymboli/i,/\buse.?case\b/i],
    categories: ["creativity","patterns"],
    typeIds: [],
    tiers: ["creative"],
  },
  phase_17: {
    signals: [/\bpersonal\b/i,/\bjournal\b/i,/\bdiary\b/i,/\btrauma\b/i,/\bemotion/i,/\bvulnerab/i,/\bgrief\b/i,/\banxi/i,/\bdepress/i,/\bfear\b/i,/\banger\b/i,/\bloss\b/i,/\bsensitive\b/i,/\bintimate\b/i],
    categories: ["psychology","self-reflection","relationships"],
    typeIds: ["emotional-state","trauma-pattern","journal-analysis","emotional-growth","self-narrative","identity-conflict","defense-mechanism"],
    tiers: ["analysis","creative"],
  },
  phase_18: {
    signals: [/\bcross.?platform\b/i,/\bmulti.?channel\b/i,/\bdistribut/i,/\bsyndica/i],
    categories: ["communication"],
    typeIds: [],
    tiers: [],
  },
};

const PSYCH_ELIGIBLE_TYPE_IDS = new Set([
  "music-psych","personality-profile","emotional-state","dream-interpretation",
  "trauma-pattern","defense-mechanism","identity-conflict","journal-analysis",
  "emotional-growth","self-narrative","psych-pattern",
]);

const PSYCH_ELIGIBLE_CATEGORY_IDS = new Set([
  "psychology","self-reflection","relationships",
]);

const PSYCH_CONTENT_SIGNALS = [
  /\bpsych/i,/\bpersonality\b/i,/\bemotion\s*(al)?\s+(contradiction|pattern|tension|conflict|resonance|depth|layer|dynamic|defense|vulnerability)\b/i,/\btrauma\b/i,/\bdefense\s+mechanism/i,
  /\battachment\s+(style|pattern|theory|issue|wound)\b/i,/\bidentity\s+(conflict|crisis|fragmentation|pattern|tension|shift|loss|confusion|struggle|contradiction)\b/i,/\bself.?reflect/i,/\bjournal\s+(entry|analysis|prompt)\b/i,/\bdream\s+(interpretation|analysis|symbol|meaning)\b/i,
  /\btherapy\b/i,/\bmental\s+health\b/i,/\bcognitive\s+(distortion|bias|dissonance|behavioral)\b/i,/\bbehavior(al)?\s+(pattern|signal|dynamic|resonance)\b/i,
  /\bself[- ]?concept\s+(tension|fracture|contradiction|shift)\b/i,
];

const EXPRESS_SIGNALS: RegExp[] = [
  /^(what|who|when|where|how much|how many|how old|how far|how long|how tall)\s+(is|are|was|were|did|does|do)\b/i,
  /^(define|meaning of|definition of|what does .+ mean)\b/i,
  /^\d[\d\s+\-*/().^%]*[=?]?\s*$/,
  /^(calculate|compute|solve|convert)\s+/i,
  /^(translate)\s+/i,
  /^(yes|no|true|false|maybe)\s*[.!?]?\s*$/i,
  /^(list|name|give me)\s+(the\s+)?\d+\s+/i,
  /^(spell|capitalize|abbreviat|acronym)\b/i,
  /^(what('s| is) the (capital|population|currency|president|ceo) of)\b/i,
  /^(capital|population|currency|president|ceo|founder|author|inventor|creator)\s+of\s+/i,
  /^(one\s+)?(sentence|word|line|brief|short)\s+(definition|summary|description|explanation)\s+(of|for)\s+/i,
];

const DEPTH_CONTENT_SIGNALS: RegExp[] = [
  /\b(feel|felt|feeling|emotion|emotional|fear|love|loss|grief|pain|joy|despair|hope)\b/i,
  /\b(disappear\w*|vanish\w*|lose\s+myself|don't\s+recognize|empty|hollow|numb|trapped|chosen)\b/i,
  /\b(meaning|purpose|existence|soul|consciousness|awareness|reality|illusion|truth)\b/i,
  /\b(contradiction|paradox|tension|conflict|struggle|crisis|transformation)\b/i,
  /\b(symbolic|symbol|archetype|archetypal|metaphor)\b/i,
];

const DEEP_SIGNALS: RegExp[] = [
  /\b(compare|contrast|analyze|evaluate|assess|critique|investigate|examine|dissect|deconstruct)\b/i,
  /\b(multiple|several|various|different|conflicting|contradictory)\s+(perspectives?|viewpoints?|angles?|dimensions?|layers?|interpretations?)\b/i,
  /\b(recursive|meta-?analysis|self-?referential|structural|systemic)\b/i,
  /\b(argument for and against|pros? and cons?|strengths? and weaknesses?|advantages? and disadvantages?)\b/i,
  /\b(emotional|psychological|symbolic|archetypal|subconscious|identity)\s+(pattern|tension|conflict|resonance|layer|dynamic)\b/i,
  /\b(multi-?domain|multi-?layer|cross-?disciplinary|interdisciplinary)\b/i,
  /\b(map|trace|unpack|rank)\s+(contradictions?|tensions?|patterns?|layers?|signals?|dynamics?)\b/i,
  /\b(structural\s+meaning|self[- ]?concept\s+fracture|identity\s+contradiction|symbolic\s+pattern|emotional\s+contradiction)\b/i,
  /\b(layered\s+analysis|multi[- ]?layer\s+analysis)\b/i,
];

const MULTI_PART_SIGNALS: RegExp[] = [
  /\b(first|second|third|next|then|also|additionally|furthermore|moreover)\b.*\b(first|second|third|next|then|also|additionally|furthermore|moreover)\b/i,
  /\b\d+\)\s+/,
  /\b[a-z]\)\s+/i,
  /\n\s*[-•*]\s+.*\n\s*[-•*]\s+/,
  /\b(and also|as well as|in addition to|on top of that)\b/i,
];

function countComplexVocabulary(input: string): number {
  const words = input.toLowerCase().split(/\s+/).filter(Boolean);
  let count = 0;
  for (const w of words) {
    if (w.length >= 10) count++;
  }
  return count;
}

function hasPostColonDepthContent(trimmed: string): boolean {
  const colonIdx = trimmed.indexOf(":");
  const quoteIdx = trimmed.indexOf('"');
  const payloadStart = Math.min(
    colonIdx >= 0 ? colonIdx : trimmed.length,
    quoteIdx >= 0 ? quoteIdx : trimmed.length,
  );
  if (payloadStart >= trimmed.length) return false;
  const payload = trimmed.slice(payloadStart);
  if (payload.length === 0) return false;

  if (DEPTH_CONTENT_SIGNALS.some(rx => rx.test(payload))) return true;
  if (PROTECTED_CATEGORY_SIGNALS.some(rx => rx.test(payload))) return true;
  if (EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(payload))) return true;
  return false;
}

function isShortFactualExpress(trimmed: string, wordCount: number): boolean {
  if (wordCount > 12) return false;
  if (wordCount < 1) return false;

  const hasQuestion = /\?$/.test(trimmed);
  const isSingleTask = !/\b(and\s+then|also|additionally|furthermore|first.*then)\b/i.test(trimmed);
  const noDeepSignal = !DEEP_SIGNALS.some(rx => rx.test(trimmed)) && !EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(trimmed));
  const noDepthContent = !DEPTH_CONTENT_SIGNALS.some(rx => rx.test(trimmed));
  const noMultiPart = !MULTI_PART_SIGNALS.some(rx => rx.test(trimmed));

  if (!isSingleTask || !noDeepSignal || !noDepthContent || !noMultiPart) return false;

  const isFactualForm = EXPRESS_SIGNALS.some(rx => rx.test(trimmed))
    || (hasQuestion && wordCount <= 8 && !/\b(why|how|explain|analyze)\b/i.test(trimmed))
    || (wordCount <= 6 && /^(define|explain|what is|what are|describe)\s+/i.test(trimmed));

  return isFactualForm;
}

function classifyComplexity(
  input: string,
  goalClassification?: string | null,
  analysisType?: { categoryId: string; typeId: string } | null,
): ComplexityTier {
  const trimmed = input.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

  const typeId = analysisType?.typeId ?? "";
  const categoryId = analysisType?.categoryId ?? "";
  const protectedFloor = getProtectedCategoryFloor(trimmed, typeId || undefined, categoryId || undefined);
  const hasProtection = isProtectedCategory(trimmed, typeId || undefined, categoryId || undefined);

  function applyFloor(tier: ComplexityTier): ComplexityTier {
    if (!hasProtection) return tier;
    const tierRank: Record<ComplexityTier, number> = { express: 0, "low-depth": 0, standard: 1, deep: 2 };
    return tierRank[tier] >= tierRank[protectedFloor] ? tier : protectedFloor;
  }

  if (goalClassification === "INCOMPLETE") {
    return applyFloor(wordCount <= 30 ? "standard" : "deep");
  }

  if (goalClassification === "MISALIGNED") {
    if (hasProtection) {
      return applyFloor("standard");
    }
    if (wordCount <= 15) return "express";
    if (wordCount <= 30) return "standard";
  }

  if (goalClassification === "AMBIGUOUS") {
    if (wordCount <= 10 && !hasProtection) return "express";
  }

  if (wordCount <= 3 && /^[^a-z]*\d/i.test(trimmed)) return applyFloor("express");

  if (EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(trimmed))) return applyFloor("deep");

  if (DEEP_SIGNALS.some(rx => rx.test(trimmed))) {
    if (hasPostColonDepthContent(trimmed) || wordCount > 6) return applyFloor("deep");
    return applyFloor("standard");
  }

  if (EXPRESS_SIGNALS.some(rx => rx.test(trimmed))) {
    if (hasPostColonDepthContent(trimmed)) {
      return applyFloor("standard");
    }
    if (hasProtection) {
      return applyFloor("standard");
    }
    if (wordCount <= 20) return applyFloor("express");
    if (wordCount <= 40) return applyFloor("standard");
  }

  if (!hasProtection && isShortFactualExpress(trimmed, wordCount)) {
    return applyFloor("express");
  }

  if (wordCount <= 15 && /\?$/.test(trimmed) && !/\b(why|how|explain|analyze|compare|evaluate|assess|critique)\b/i.test(trimmed) && !MULTI_PART_SIGNALS.some(rx => rx.test(trimmed))) {
    return applyFloor("express");
  }

  const hasMultiPart = MULTI_PART_SIGNALS.some(rx => rx.test(trimmed));
  if (hasMultiPart && wordCount > 30) return "deep";
  if (hasMultiPart) return applyFloor("standard");

  const complexWordRatio = wordCount > 0 ? countComplexVocabulary(trimmed) / wordCount : 0;
  if (complexWordRatio > 0.25 && wordCount > 20) return "deep";

  const constraintDensity = countConstraints(trimmed, wordCount);
  if (constraintDensity > 0.15 && wordCount > 15) return "deep";

  const transformationBurden = countTransformationSignals(trimmed);
  if (transformationBurden >= 3) return "deep";
  if (transformationBurden >= 2) return applyFloor("standard");

  const ambiguityLevel = countAmbiguitySignals(trimmed);
  if (ambiguityLevel >= 2) return applyFloor("standard");

  if (wordCount > 100) return "deep";
  if (wordCount > 50) return applyFloor("standard");

  const sentenceCount = trimmed.split(/[.!?]+/).filter(s => s.trim().length > 5).length;
  if (sentenceCount >= 3) return "deep";

  if (trimmed.includes("\n") && trimmed.split("\n").filter(l => l.trim()).length >= 3) return "deep";

  return applyFloor("standard");
}

function countConstraints(input: string, wordCount: number): number {
  const constraintPatterns = [
    /\b(must|should|require|need to|has to|have to|cannot|must not|should not)\b/gi,
    /\b(at least|at most|no more than|no less than|exactly|precisely|within)\b/gi,
    /\b(ensure|guarantee|verify|confirm|validate)\b/gi,
  ];
  let count = 0;
  for (const rx of constraintPatterns) {
    const matches = input.match(rx);
    if (matches) count += matches.length;
  }
  return wordCount > 0 ? count / wordCount : 0;
}

function countTransformationSignals(input: string): number {
  const signals = [
    /\b(rewrite|rephrase|restructure|reorganize|transform|convert|translate|adapt|reformulate)\b/i,
    /\b(compare|contrast|differentiate|distinguish)\b/i,
    /\b(synthesize|integrate|combine|merge|unify)\b/i,
    /\b(extract|isolate|separate|decompose|break\s+down)\b/i,
    /\b(evaluate|assess|judge|rate|score|rank)\b/i,
  ];
  return signals.filter(rx => rx.test(input)).length;
}

function countAmbiguitySignals(input: string): number {
  const signals = [
    /\b(might|could|perhaps|possibly|maybe|unclear|uncertain|ambiguous)\b/i,
    /\b(it depends|on one hand|on the other|some say|others argue)\b/i,
    /\b(interpret|interpretation|reading|perspective)\b/i,
  ];
  return signals.filter(rx => rx.test(input)).length;
}

const EXPRESS_CLOSING = ["phase_24"];
const EXPRESS_ROUTE = ["phase_1", ...EXPRESS_CLOSING];
const STANDARD_CLOSING = ["phase_23", "phase_24"];

// Domain classification for route contamination prevention (Task #601).
// Stage 1 (Preflight): Called inside _legacyDetectPhaseRoute before PHASE_RELEVANCE tier loop.
// Returns true when tier-based PHASE_RELEVANCE activation should be suppressed.
// This prevents commerce/media phases (7, 12, 15, 15b, 16) from activating on
// non-commerce domains due to getTierForCategory mapping creativity/patterns/advanced → "creative".
//
// The full 5-family domain classifier runs later in governorDetectRoute (Stage 2).
// Stage 3 (post-run contamination summary) is logged in governorAdaptRoute.
function shouldBlockTierActivationForInput(input: string, categoryId: string, typeId: string): boolean {
  // Symbolic/creative typeIds — allow tier activation
  const SYMBOLIC_TYPE_IDS = new Set(["music-psych", "song-psych", "lyric-emotional", "audience-targeting", "persuasion-strategy"]);
  if (SYMBOLIC_TYPE_IDS.has(typeId)) return false;

  // Symbolic/creative content signals — allow tier activation
  // IMPORTANT: Keep these in sync with SYMBOLIC_CREATIVE_SIGNALS in deep-shield.ts (classifyDomainRoute).
  // When adding signals to the domain classifier, add matching patterns here to preserve non-regression.
  const SYMBOLIC_SIGNALS = [
    /\b(song|lyric|album|artist|playlist|track)\b/i,
    /\b(marketing|campaign|brand|copy(writing)?)\b/i,
    /\b(seo|metadata|keywords?|search\s+engine)\b/i,
    /\b(affiliate|monetiz|sponsored|ad\s+copy)\b/i,
    /\b(platform\s+risk|suppression|content\s+moderat)\b/i,
    /\b(bundle|deliverable|output\s+package)\b/i,
    /\b(distribution|syndication|cross[\s-]?platform)\b/i,
    /\b(audience\s+(segmentation|targeting|reach))\b/i,
    // Task #601: Etsy/listing/marketplace signals — must not suppress tier activation for symbolic-commerce
    /\b(etsy|listing|shop|handmade|artisan|craft\s+(store|shop|seller))\b/i,
    /\b(product\s+(listing|title|description|tag|photo)|marketplace\s+(listing|seo|optimization))\b/i,
    /\b(grief[\s-]?coded|emotional\s+resonance|sentiment\s+(analysis|tagging)|tone\s+(of\s+voice|calibration))\b/i,
  ];
  const hasSymbolicSignal = SYMBOLIC_SIGNALS.some(rx => rx.test(input));
  if (hasSymbolicSignal) return false;

  // Contamination categories: map to "creative" tier but are not symbolic/creative domains
  const TIER_CONTAMINATION_CATEGORIES = new Set(["creativity", "patterns", "advanced"]);
  if (TIER_CONTAMINATION_CATEGORIES.has(categoryId)) {
    // Only block if there are no symbolic signals (checked above — we already returned if symbolic)
    return true;
  }

  // Ethics/tradeoff signals — block tier activation (these are decision_ethics_tradeoff domain)
  const ETHICS_SIGNALS = [
    /\b(ethical|ethics|moral(ity)?|morals?|virtue|duty|obligation)\b/i,
    /\b(triage|allocation|scarce\s+resource|ration(ing)?)\b/i,
    /\b(dilemma|trolley|lesser\s+evil|sacrific(e|ing))\b/i,
    /\b(justice|fairness|utilitarian|deontolog|consequentiali)\b/i,
    /\b(should\s+we\s+(allow|permit|prevent|intervene|sacrifice))\b/i,
    /\b(is\s+it\s+(wrong|right|ethical|justified)\s+to)\b/i,
    /\b(greater\s+good|maximize\s+(welfare|utility|lives?)|minimize\s+(harm|suffering))\b/i,
  ];
  const hasEthicsSignal = ETHICS_SIGNALS.some(rx => rx.test(input));
  if (hasEthicsSignal) return true;

  // Research/analysis signals — block tier activation (research_analysis_evidence domain)
  const RESEARCH_SIGNALS = [
    /\b(research|study|studies|meta[\s-]?analysis|systematic\s+review)\b/i,
    /\b(evidence[\s-]?based|peer[\s-]?reviewed|clinical\s+trial)\b/i,
    /\b(hypothesis|methodology|statistical(ly)?|data\s+analysis)\b/i,
  ];
  const hasResearchSignal = RESEARCH_SIGNALS.some(rx => rx.test(input));
  if (hasResearchSignal) return true;

  // Diagnostic/software signals — block tier activation (diagnostic_software_architecture domain)
  const DIAGNOSTIC_SIGNALS = [
    /\b(debug|debugging|stack\s+trace|error\s+log|exception)\b/i,
    /\b(architecture|system\s+design|microservice)\b/i,
    /\b(code\s+review|refactor|technical\s+debt)\b/i,
  ];
  const hasDiagnosticSignal = DIAGNOSTIC_SIGNALS.some(rx => rx.test(input));
  if (hasDiagnosticSignal) return true;

  return false;
}

export function _legacyDetectPhaseRoute(input: string, inputContentType: "interpretive" | "factual", analysisType?: { categoryId: string; typeId: string } | null, goalClassification?: string | null): {
  profile: "full" | "creative" | "analysis" | "psych" | "express";
  phaseIds: string[];
  rationale: string[];
  complexityTier: ComplexityTier;
  routeMutationLog: RouteMutationLog;
  routeDepthLabel: string;
} {
  const rationale: string[] = [];
  const categoryId = analysisType?.categoryId ?? "";
  const typeId = analysisType?.typeId ?? "";
  const blockTierActivation = shouldBlockTierActivationForInput(input, categoryId, typeId);
  if (blockTierActivation) {
    rationale.push(`Domain classifier: tier-based phase activation BLOCKED (category=${categoryId || "none"}, input domain is non-commerce)`);
  }

  if (typeId === "auto-full" || categoryId === "full-protocol") {
    rationale.push("Full protocol explicitly selected");
    const mutLog = createInitialMutationLog("deep", [...ALL_PHASE_IDS], "Full protocol explicitly selected");
    return { profile: "full", phaseIds: [...ALL_PHASE_IDS], rationale, complexityTier: "deep", routeMutationLog: mutLog, routeDepthLabel: getPublicRouteLabel("deep") };
  }

  const needsPsych = PSYCH_ELIGIBLE_TYPE_IDS.has(typeId)
    || PSYCH_ELIGIBLE_CATEGORY_IDS.has(categoryId)
    || PSYCH_CONTENT_SIGNALS.some(rx => rx.test(input));

  if (needsPsych) {
    if (typeId === "music-psych") {
      rationale.push("Music psych type selected: pure psych route");
      const mutLog = createInitialMutationLog("deep", [...PSYCH_ROUTE], "Music psych type: pure psych route");
      return { profile: "psych", phaseIds: [...PSYCH_ROUTE], rationale, complexityTier: "deep", routeMutationLog: mutLog, routeDepthLabel: getPublicRouteLabel("deep") };
    }
    rationale.push(`Psych phases included (trigger: ${PSYCH_ELIGIBLE_TYPE_IDS.has(typeId) ? "typeId" : PSYCH_ELIGIBLE_CATEGORY_IDS.has(categoryId) ? "category" : "content signals"})`);
  }

  let complexity = needsPsych ? "deep" : classifyComplexity(input, goalClassification, analysisType);
  const hasProtection = isProtectedCategory(input, typeId || undefined, categoryId || undefined);
  rationale.push(`Complexity tier: ${complexity} (${input.split(/\s+/).length} words${hasProtection ? ", protected category floor applied" : ""})`);

  let depthCalibrationResult: ReturnType<typeof runDepthCalibration> | null = null;
  if (complexity === "express" && !needsPsych) {
    const calibration = runDepthCalibration(input);
    depthCalibrationResult = calibration;
    if (calibration.overrideToFullProtocol) {
      complexity = "standard";
      rationale.push(`Depth calibration override: low-depth → full protocol (${calibration.firedReasons.join("; ")})`);
    } else {
      rationale.push("Express route: phase_1 (intake) + phase_24 (output packaging)");
      rationale.push(`Depth calibration confirmed low-depth safe`);
      const mutLog = createInitialMutationLog("express", [...EXPRESS_ROUTE], "Express classification: minimal route (depth calibration confirmed)");
      mutLog.depthCalibration = calibration;
      if (hasProtection) {
        mutLog.protectedCategoryMatch = true;
        mutLog.protectedCategorySignal = "protected but floor allowed express";
      }
      if (goalClassification) mutLog.goalValidationState = goalClassification;
      return { profile: "express", phaseIds: [...EXPRESS_ROUTE], rationale, complexityTier: "express", routeMutationLog: mutLog, routeDepthLabel: getPublicRouteLabel("express") };
    }
  }

  const activated = new Set<string>(UNIVERSAL_PHASES);
  rationale.push("Universal phases activated: 1, 2, 3, 5, 6");

  if (complexity === "standard") {
    STANDARD_CLOSING.forEach(p => activated.add(p));
    rationale.push("Standard closing sequence activated: 23, 24");
  } else {
    CLOSING_SEQUENCE.forEach(p => activated.add(p));
    rationale.push("Full closing sequence activated: 19-24");
  }

  // Track contamination preflight events (Stage 1 of three-stage contamination control)
  const contaminationPreflightBlocks: string[] = [];

  for (const [phaseId, criteria] of Object.entries(PHASE_RELEVANCE)) {
    let reason = "";
    let contaminationBlocked = false;

    if (criteria.typeIds.length > 0 && criteria.typeIds.includes(typeId)) {
      reason = `typeId=${typeId}`;
    } else if (criteria.categories.length > 0 && criteria.categories.includes(categoryId)) {
      reason = `category=${categoryId}`;
    } else if (criteria.signals.some(rx => rx.test(input))) {
      reason = "content signal match";
    } else if (!blockTierActivation) {
      // Task #601: Tier-based activation is only allowed when domain classifier
      // confirms a symbolic/creative domain. For ethics, reasoning, research, diagnostic,
      // or unknown domains, tier-based activation is suppressed to prevent
      // commerce phases (7, 12, 15, 15b, 16) contaminating non-commerce routes.
      const tierForCategory = getTierForCategory(categoryId);
      if (criteria.tiers.includes(tierForCategory)) {
        reason = `tier=${tierForCategory}`;
      }
    } else {
      // Check if this would have been tier-activated but was blocked — log contamination preflight event
      const tierForCategory = getTierForCategory(categoryId);
      if (criteria.tiers.includes(tierForCategory)) {
        contaminationBlocked = true;
        contaminationPreflightBlocks.push(phaseId);
      }
    }

    if (reason) {
      activated.add(phaseId);
      rationale.push(`${phaseId} activated: ${reason}`);
    } else if (contaminationBlocked) {
      rationale.push(`${phaseId} CONTAMINATION_PREFLIGHT_BLOCKED: tier activation suppressed (category=${categoryId || "none"}, domain=non-symbolic)`);
    }
  }

  if (contaminationPreflightBlocks.length > 0) {
    rationale.push(`[CONTAMINATION] Stage-1 preflight blocked ${contaminationPreflightBlocks.length} phases: ${contaminationPreflightBlocks.join(", ")}`);
  }

  if (needsPsych) {
    PSYCH_ROUTE.forEach(p => activated.add(p));
    rationale.push("Psych pipeline activated (psych_1-10)");
  }

  const ordered = ALL_PHASE_IDS.filter(id => activated.has(id));

  const profile: "full" | "creative" | "analysis" | "psych" | "express" =
    ordered.length >= ALL_PHASE_IDS.length ? "full"
    : needsPsych && ordered.filter(id => id.startsWith("phase_")).length <= UNIVERSAL_PHASES.length + CLOSING_SEQUENCE.length ? "psych"
    : ordered.length >= 20 ? "full"
    : ordered.length >= 14 ? "creative"
    : "analysis";

  rationale.push(`Profile: ${profile}, ${ordered.length} phases`);

  const mutLog = createInitialMutationLog(complexity, ordered, rationale.join("; "));
  mutLog.protectedCategoryMatch = hasProtection;
  if (depthCalibrationResult) {
    mutLog.depthCalibration = depthCalibrationResult;
    if (depthCalibrationResult.overrideToFullProtocol) {
      mutLog.calibrationFlags.push("express_should_have_escalated");
    }
  }
  if (hasProtection) {
    const matchedSignal = PROTECTED_CATEGORY_SIGNALS.find(rx => rx.test(input));
    mutLog.protectedCategorySignal = matchedSignal ? matchedSignal.source.slice(0, 80) : (typeId || categoryId || "content signal");
    mutLog.calibrationFlags.push("protected_category_blocked_express");
  }
  if (goalClassification) {
    mutLog.goalValidationState = goalClassification;
    if (goalClassification === "INCOMPLETE" || (goalClassification === "MISALIGNED" && complexity !== "express")) {
      mutLog.calibrationFlags.push("goal_validation_prevented_fast_track");
    }
  }

  return { profile, phaseIds: ordered, rationale, complexityTier: complexity, routeMutationLog: mutLog, routeDepthLabel: getPublicRouteLabel(complexity) };
}

function getTierForCategory(categoryId: string): string {
  const tierMap: Record<string, string> = {
    psychology: "analysis", communication: "full", deception: "full", relationships: "analysis",
    narratives: "full", creativity: "creative", strategy: "full", patterns: "creative",
    "self-reflection": "analysis", investigation: "full", logic: "full", research: "full",
    advanced: "creative", "full-protocol": "full",
  };
  return tierMap[categoryId] ?? "full";
}

interface RouteAdaptation {
  added: string[];
  removed: string[];
  reasons: string[];
}

const COMPLEXITY_ESCALATION_SIGNALS: RegExp[] = [...ESCALATION_SIGNALS];

export function _legacyEvaluateRouteAdaptation(
  completedPhaseId: string,
  spineOutput: string,
  currentRoute: string[],
  completedPhaseIds: Set<string>,
  initialTier?: ComplexityTier,
  options?: { lowDepthEntry?: boolean; originalInput?: string },
): RouteAdaptation {
  const result: RouteAdaptation = { added: [], removed: [], reasons: [] };
  const remaining = new Set(currentRoute.filter(id => !completedPhaseIds.has(id)));
  const lowerOutput = spineOutput.toLowerCase();

  const isLowDepth = options?.lowDepthEntry === true;
  const isExpressRoute = initialTier === "express" || currentRoute.length <= 3;

  if (isLowDepth) {
    if (completedPhaseId === "phase_1") {
      const inputText = options?.originalInput ?? "";
      const hasProtectedContent = PROTECTED_CATEGORY_SIGNALS.some(rx => rx.test(inputText));
      const hasHiddenStructure = EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(inputText))
        || MULTI_PART_SIGNALS.some(rx => rx.test(inputText));
      const hasAmbiguity = countAmbiguitySignals(inputText) >= 2;

      if (hasProtectedContent || hasHiddenStructure || hasAmbiguity) {
        const addedSet = new Set<string>();
        for (const uid of UNIVERSAL_PHASES) {
          if (!remaining.has(uid) && !completedPhaseIds.has(uid) && !addedSet.has(uid)) {
            result.added.push(uid);
            addedSet.add(uid);
          }
        }
        for (const cid of STANDARD_CLOSING) {
          if (!remaining.has(cid) && !completedPhaseIds.has(cid) && !addedSet.has(cid)) {
            result.added.push(cid);
            addedSet.add(cid);
          }
        }
        const trigger = hasProtectedContent ? "protected-category content in input"
          : hasHiddenStructure ? "hidden structure/contradiction in input"
          : "ambiguity detected in input";
        result.reasons.push(`Low-depth escalation: ${trigger} → escalating to standard`);
      }
    }
    return result;
  }

  if (completedPhaseId === "phase_1") {
    if (isExpressRoute) {
      const hasProtectedContent = PROTECTED_CATEGORY_SIGNALS.some(rx => rx.test(spineOutput));
      if (hasProtectedContent) {
        const addedSet = new Set<string>();
        for (const uid of UNIVERSAL_PHASES) {
          if (!remaining.has(uid) && !completedPhaseIds.has(uid) && !addedSet.has(uid)) {
            result.added.push(uid);
            addedSet.add(uid);
          }
        }
        for (const cid of STANDARD_CLOSING) {
          if (!remaining.has(cid) && !completedPhaseIds.has(cid) && !addedSet.has(cid)) {
            result.added.push(cid);
            addedSet.add(cid);
          }
        }
        result.reasons.push("phase_1 output revealed protected-category content on express route → escalating to standard");
      }
    } else {
      const routeHasAllUniversals = UNIVERSAL_PHASES.every(id => currentRoute.includes(id));
      const routeHasFullClosing = CLOSING_SEQUENCE.every(id => currentRoute.includes(id));
      const addedSet = new Set<string>();

      const hasHardSafetySignal = PROTECTED_CATEGORY_SIGNALS.some(rx => rx.test(spineOutput));
      const hasExplicitDeepIntent = EXPLICIT_DEEP_SIGNALS.some(rx => rx.test(spineOutput));
      const hasMultiPartStructure = MULTI_PART_SIGNALS.some(rx => rx.test(spineOutput));

      const hardEscalationNeeded = hasHardSafetySignal || hasExplicitDeepIntent;
      const moderateEscalationNeeded = hasMultiPartStructure;

      if (hardEscalationNeeded && !routeHasAllUniversals) {
        for (const uid of UNIVERSAL_PHASES) {
          if (!remaining.has(uid) && !completedPhaseIds.has(uid) && !addedSet.has(uid)) {
            result.added.push(uid);
            addedSet.add(uid);
          }
        }
        for (const cid of STANDARD_CLOSING) {
          if (!remaining.has(cid) && !completedPhaseIds.has(cid) && !addedSet.has(cid)) {
            result.added.push(cid);
            addedSet.add(cid);
          }
        }
        if (addedSet.size > 0) {
          const trigger = hasHardSafetySignal ? "protected-category content" : "explicit deep intent";
          result.reasons.push(`phase_1 revealed ${trigger} → escalating to standard route`);
        }
      }

      if (hardEscalationNeeded && hasExplicitDeepIntent) {
        if (!routeHasFullClosing) {
          let deepAdded = false;
          for (const closingId of CLOSING_SEQUENCE) {
            if (!remaining.has(closingId) && !completedPhaseIds.has(closingId) && !addedSet.has(closingId)) {
              result.added.push(closingId);
              addedSet.add(closingId);
              deepAdded = true;
            }
          }
          if (deepAdded) {
            result.reasons.push(`phase_1 revealed explicit deep intent → deep escalation with full closing sequence`);
          }
        }

        for (const [phaseId, criteria] of Object.entries(PHASE_RELEVANCE)) {
          if (remaining.has(phaseId) || completedPhaseIds.has(phaseId) || addedSet.has(phaseId)) continue;
          if (criteria.signals.some(rx => rx.test(spineOutput))) {
            result.added.push(phaseId);
            addedSet.add(phaseId);
            result.reasons.push(`phase_1 deep escalation: ${phaseId} reactivated via content signal`);
          }
        }
      }

      if (!hardEscalationNeeded && moderateEscalationNeeded && !routeHasAllUniversals) {
        for (const uid of UNIVERSAL_PHASES) {
          if (!remaining.has(uid) && !completedPhaseIds.has(uid) && !addedSet.has(uid)) {
            result.added.push(uid);
            addedSet.add(uid);
          }
        }
        for (const cid of STANDARD_CLOSING) {
          if (!remaining.has(cid) && !completedPhaseIds.has(cid) && !addedSet.has(cid)) {
            result.added.push(cid);
            addedSet.add(cid);
          }
        }
        if (addedSet.size > 0) {
          result.reasons.push(`phase_1 revealed multi-part structure → escalating to standard route`);
        }
      }
    }
  }

  if (completedPhaseId === "phase_2") {
    if (/\b(trademark|copyright|intellectual\s+property|registered\s+mark|brand\s+infringement|legal\s+risk)\b/i.test(spineOutput)) {
      if (!remaining.has("phase_4") && !completedPhaseIds.has("phase_4")) {
        result.added.push("phase_4");
        result.reasons.push("phase_2 detected potential legal/trademark references → reactivating phase_4 (Legal Risk)");
      }
    }
    if (/\bmetaphor\b/i.test(spineOutput) && /\bbrand\b/i.test(spineOutput) && remaining.has("phase_4")) {
      result.removed.push("phase_4");
      result.reasons.push("phase_2 confirms brand name used as metaphor, not trademark → deactivating phase_4 (Legal Risk)");
    }
  }

  if (completedPhaseId === "phase_3") {
    if (/\b(marketing\s+copy|persuasive\s+marketing|promotional\s+language|advertising\s+copy|sales\s+pitch)\b/i.test(spineOutput)) {
      if (!remaining.has("phase_12") && !completedPhaseIds.has("phase_12")) {
        result.added.push("phase_12");
        result.reasons.push("phase_3 detected persuasive marketing language → reactivating phase_12 (Marketing Voice)");
      }
    }
    if (/\b(factual|clinical|neutral|objective|no\s+emotional\s+vulnerability|dispassionate)\b/i.test(spineOutput)
        && !/\b(emotional|vulnerable|personal|sensitive|intimate)\b/i.test(spineOutput)) {
      if (remaining.has("phase_17") && !completedPhaseIds.has("phase_17")) {
        result.removed.push("phase_17");
        result.reasons.push("phase_3 determines content is factual/clinical with no emotional vulnerability → deactivating phase_17 (Constraint Boundary Protection)");
      }
    }
    if (/\b(identity\s+conflict|self.?concept\s+tension|role\s+confusion|identity\s+crisis)\b/i.test(spineOutput)) {
      if (!remaining.has("phase_6") && !completedPhaseIds.has("phase_6")) {
        result.added.push("phase_6");
        result.reasons.push("phase_3 detected identity conflict signals → reactivating phase_6 (Priority Hierarchy Construction)");
      }
    }
  }

  if (completedPhaseId === "phase_8") {
    if (/\b(no\s+suppression\s+risk|no\s+platform\s+risk|content\s+safe|low\s+risk|compliant)\b/i.test(spineOutput)) {
      if (remaining.has("phase_15") && !completedPhaseIds.has("phase_15")) {
        result.removed.push("phase_15");
        result.reasons.push("phase_8 concludes no suppression risk factors → deactivating phase_15 (Suppression Risk)");
      }
    }
  }

  if (completedPhaseId.startsWith("psych_4") || completedPhaseId === "psych_4") {
    if (/\b(identity\s+conflict|self.?concept|identity\s+crisis|identity\s+fragmentation)\b/i.test(spineOutput)) {
      if (!remaining.has("phase_6") && !completedPhaseIds.has("phase_6")) {
        result.added.push("phase_6");
        result.reasons.push("psych_4 (Causal Chain) surfaced identity conflict → reactivating phase_6 (Priority Hierarchy Construction)");
      }
    }
  }

  if (!isExpressRoute && /\b(potential\s+contradiction|conflicts?\s+with|inconsistent\s+with)\b/i.test(spineOutput)) {
    if (!remaining.has("phase_9b") && !completedPhaseIds.has("phase_9b")) {
      result.added.push("phase_9b");
      result.reasons.push(`${completedPhaseId} flagged potential contradiction → reactivating phase_9b (Evidence Credibility)`);
    }
  }

  if (initialTier === "deep" && /\b(symbolic|archetype|archetypal|deep\s+symbol)\b/i.test(spineOutput) && !completedPhaseId.startsWith("psych_")) {
    if (!remaining.has("phase_15b") && !completedPhaseIds.has("phase_15b")) {
      result.added.push("phase_15b");
      result.reasons.push(`${completedPhaseId} detected deep symbolic/archetypal content → reactivating phase_15b (Behavioral Resonance)`);
    }
  }

  if (PROTECTED_CATEGORY_SIGNALS.some(rx => rx.test(spineOutput))) {
    const isMinimalRoute = currentRoute.length <= 3;
    if (isMinimalRoute) {
      const addedSet = new Set(result.added);
      for (const uid of UNIVERSAL_PHASES) {
        if (!remaining.has(uid) && !completedPhaseIds.has(uid) && !addedSet.has(uid)) {
          result.added.push(uid);
          addedSet.add(uid);
        }
      }
      for (const cid of STANDARD_CLOSING) {
        if (!remaining.has(cid) && !completedPhaseIds.has(cid) && !addedSet.has(cid)) {
          result.added.push(cid);
          addedSet.add(cid);
        }
      }
      if (addedSet.size > 0) {
        result.reasons.push(`${completedPhaseId} revealed protected-category content → escalating to standard route`);
      }
    }
  }

  if (isExpressRoute && result.added.length > 0) {
    const inputForGate = options?.originalInput || "";
    const gateResult = evaluateExpansionGate(inputForGate, spineOutput);
    if (!gateResult.allowExpansion) {
      result.added = [];
      result.reasons = result.reasons.filter(r => !r.includes("escalating"));
      result.reasons.push(`Expansion gated: ${gateResult.reason}`);
    }
  }

  if (isExpressRoute && result.added.length === 0) {
    const inputForFailSafe = options?.originalInput || "";
    const failSafe = evaluateFailSafeEscalation(spineOutput, inputForFailSafe);
    if (failSafe.shouldEscalate) {
      const addedSet = new Set<string>();
      for (const uid of UNIVERSAL_PHASES) {
        if (!remaining.has(uid) && !completedPhaseIds.has(uid) && !addedSet.has(uid)) {
          result.added.push(uid);
          addedSet.add(uid);
        }
      }
      for (const cid of STANDARD_CLOSING) {
        if (!remaining.has(cid) && !completedPhaseIds.has(cid) && !addedSet.has(cid)) {
          result.added.push(cid);
          addedSet.add(cid);
        }
      }
      result.reasons.push(`Fail-safe escalation: ${failSafe.reason}`);
    }
  }

  return result;
}

export function _legacyApplyRouteAdaptation(currentRoute: string[], adaptation: RouteAdaptation, completedPhaseIds: Set<string>): string[] {
  const executedPrefix = currentRoute.filter(id => completedPhaseIds.has(id));
  const remainingTail = currentRoute.filter(id => !completedPhaseIds.has(id));

  const removedSet = new Set(adaptation.removed);
  const filteredTail = remainingTail.filter(id => !removedSet.has(id));

  const tailSet = new Set(filteredTail);
  const prefixSet = new Set(executedPrefix);
  const toInsert = adaptation.added.filter(id => !tailSet.has(id) && !prefixSet.has(id));

  const canonicalOrder = ALL_PHASE_IDS;
  const newTailSet = new Set([...filteredTail, ...toInsert]);
  const orderedTail = canonicalOrder.filter(id => newTailSet.has(id));

  return [...executedPrefix, ...orderedTail];
}

async function seedDatabase() {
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


export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  registerLegacyRouteDelegates(
    _legacyDetectPhaseRoute,
    _legacyEvaluateRouteAdaptation,
    _legacyApplyRouteAdaptation,
  );

  app.use(cookieParser());
  app.use(adminCacheHeaders);
  app.use(publicResponseLeakGuard);

  await registerAuthRoutes(app);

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

  // --- STARTUP: detect restart-interrupted sessions & auto-resume or restore tokens ---
  (async () => {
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
          // Conditional write: only mark failed if still in a live state.
          // Restore failure metadata (outputStatus, finalStatus, failureReason) that
          // markSessionFailedWithRetry would have written, so session records are complete.
          const transitioned = await db.update(sessions)
            .set({
              status: "failed",
              outputStatus: "failed",
              finalStatus: "failed",
              failureReason: "Orphaned session from restart (no progress)",
              updatedAt: new Date(),
            })
            .where(and(eq(sessions.id, orphan.id), sql`status IN ('in_progress', 'running')`))
            .returning({ id: sessions.id });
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

  // --- STARTUP: resume any orphaned sequential_test sessions ---
  (async () => {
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
              storage.updateSessionStandardOutput(s.id, callResult.output).catch(err2 => console.error(`[standard-output] Failed to save standard output for session ${s.id}:`, err2));
              storage.createAuditLog({
                sessionId: s.id,
                action: "baseline_completed",
                details: { stage: "baseline", source: "resume", outputLength: callResult.output.length, timestamp: Date.now() },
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

  startPoolHealthCheck(30000);
  startPoolMetricsLogging(5 * 60 * 1000);

  // --- PERIODIC: re-run cleanup every 5 minutes for sessions orphaned after startup ---
  setInterval(() => {
    storage.cleanupStaleSessions().catch(err => console.error("[STARTUP] Stale session cleanup error:", err));
    storage.cleanupStaleInviteCodes().catch(err => console.error("[STARTUP] Stale invite code cleanup error:", err));
  }, 5 * 60 * 1000);

  // --- PERIODIC: consolidated stuck session watchdog + stall detector (every 90 seconds) ---
  let watchdogInFlight = false;
  setInterval(async () => {
    if (watchdogInFlight) return;
    watchdogInFlight = true;
    try {
      // 5 min prefilter: matches the smallest per-stage silence threshold (baseline/export = 5 min).
      // Per-stage evaluation below gives synthesis/finalization/phase_execution their full 8 min
      // before intervening — the prefilter is broad-net only and does not directly trigger kills.
      const stuckSessions = await storage.detectStuckSessions(5);
      const stuckSessionIds = new Set(stuckSessions.map(s => s.id));

      const allInProgress = await storage.getActiveInProgressSessions();
      const allSessionIds = new Set<number>();
      for (const s of stuckSessions) allSessionIds.add(s.id);
      for (const s of allInProgress) {
        if (!stuckSessionIds.has(s.id)) {
          const sessionAge = Date.now() - new Date(s.createdAt).getTime();
          if (sessionAge >= 5 * 60 * 1000) allSessionIds.add(s.id);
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
              await storage.updateSessionStatus(s.id, "failed", s.currentPhaseIndex ?? 0);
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
              sendStuckSessionNotification(s.id, "marked_failed").catch(e => {
                console.error(`[WATCHDOG] Failed to send stuck notification for session ${s.id}:`, e);
              });
            }
          } else {
            const stuckDuration = Date.now() - new Date(s.updatedAt).getTime();
            const escalationThreshold = 30 * 60 * 1000;
            if (stuckDuration > escalationThreshold) {
              console.warn(`[WATCHDOG] Session ${s.id} has active loop but stuck for ${Math.round(stuckDuration / 60000)}min — force-failing`);
              const loopAbort = sessionAbortControllers.get(s.id);
              if (loopAbort) loopAbort.abort();
              await storage.updateSessionStatus(s.id, "failed", s.currentPhaseIndex ?? 0);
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
              sendStuckSessionNotification(s.id, "marked_failed").catch(e => {
                console.error(`[WATCHDOG] Failed to send stuck escalation notification for session ${s.id}:`, e);
              });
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
    } catch (err) {
      console.error("[WATCHDOG] Stuck session detection error:", err);
    } finally {
      watchdogInFlight = false;
    }
  }, 90 * 1000);

  setInterval(async () => {
    try {
      const now = Date.now();
      const ghostCutoff = 30 * 1000;
      const maxAge = 10 * 60 * 1000;
      const minCreatedAt = new Date(now - maxAge);
      const maxCreatedAt = new Date(now - ghostCutoff);

      const candidateSessions = await db.select().from(sessions)
        .where(and(
          sql`status IN ('in_progress', 'completed')`,
          gte(sessions.createdAt, minCreatedAt),
          lte(sessions.createdAt, maxCreatedAt),
        ));

      for (const s of candidateSessions) {
        const sessionAge = now - new Date(s.createdAt).getTime();

        if (s.status === "in_progress") {
          const logs = await storage.getAuditLogs(s.id, 50);
          const hasSessionInput = logs.some(l => l.action === "session_input");
          if (!hasSessionInput) {
            console.warn(`[GHOST-WATCHDOG] Session ${s.id}: No session_input audit log after ${Math.round(sessionAge / 1000)}s — marking failed (no_input_recorded)`);
            await storage.updateSessionStatus(s.id, "failed", 0);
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
                await storage.tryUnmarkSessionTokenUsed(userSess.sessionToken).catch(() => {});
              }
              if (userSess?.inviteCodeId) {
                await storage.restoreRunCredits(userSess.inviteCodeId).catch(() => {});
              }
            }
          }
        }

        if (s.status === "in_progress" && sessionAge > 60 * 1000) {
          const logs = await storage.getAuditLogs(s.id, 50);
          const hasSessionInput = logs.some(l => l.action === "session_input");
          if (hasSessionInput) {
            const phaseExecs = await storage.getPhaseExecutions(s.id).catch(() => []);
            const hasHeartbeat = logs.some(l => l.action === "phase_heartbeat" || l.action === "heartbeat");
            if (phaseExecs.length === 0 && !hasHeartbeat) {
              console.warn(`[GHOST-WATCHDOG] Session ${s.id}: Has session_input but no phase executions and no heartbeat after ${Math.round(sessionAge / 1000)}s — marking failed (execution_pipeline_stalled)`);
              await storage.updateSessionStatus(s.id, "failed", 0);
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
                  await storage.tryUnmarkSessionTokenUsed(userSess.sessionToken).catch(() => {});
                }
                if (userSess?.inviteCodeId) {
                  await storage.restoreRunCredits(userSess.inviteCodeId).catch(() => {});
                }
              }
            }
          }
        }

        if (s.status === "completed") {
          const logs = await storage.getAuditLogs(s.id, 50);
          const hasSessionInput = logs.some(l => l.action === "session_input");
          const phaseExecs = await storage.getPhaseExecutions(s.id).catch(() => []);
          if (!hasSessionInput && phaseExecs.length === 0) {
            console.warn(`[GHOST-WATCHDOG] Session ${s.id}: Completed with no session_input and no phase executions — reclassifying as failed`);
            await storage.updateSessionStatus(s.id, "failed", s.currentPhaseIndex ?? 0);
            await storage.createAuditLog({
              sessionId: s.id,
              action: "ghost_session_reclassified",
              details: {
                reason: "completed_without_execution",
                previousStatus: "completed",
                phaseExecutionCount: 0,
                hasSessionInput: false,
                detectedAt: now,
              },
            });
          }
        }
      }
    } catch (err) {
      console.error("[GHOST-WATCHDOG] Ghost session detection error:", err);
    }
  }, 60 * 1000);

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

      await storage.createAuditLog({
        sessionId: session.id,
        action: "session_input",
        prompt: trimmedInput,
        details: { inputLength: trimmedInput.length, provider: session.provider, source: "admin_dialog", isDecisionSession: dialogIsDecisionSession },
      });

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
      const latestLog = recentLogs[0];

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
        sendStuckSessionNotification(sessionId, "auto_recovered").catch(e => {
          console.error(`[EMAIL] Stuck recovery notification error for session ${sessionId}:`, e);
        });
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
      await storage.updateSessionStatus(sessionId, "failed", session.currentPhaseIndex ?? 0);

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

      sendStuckSessionNotification(sessionId, "marked_failed").catch(e => {
        console.error(`[EMAIL] Stuck failure notification error for session ${sessionId}:`, e);
      });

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

      // Verify there are phase outputs to synthesize from — no point retrying if no input.
      const retrySynthLogs = await storage.getAuditLogs(sessionId);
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
          await storage.createAuditLog({
            sessionId,
            action: "synthesis_retry_completed",
            details: { success: true, timestamp: Date.now() },
          });
          console.log(`[RETRY-SYNTHESIS] Session ${sessionId}: Synthesis retry completed successfully`);
        } catch (retryErr: unknown) {
          const retryErrMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          console.error(`[RETRY-SYNTHESIS] Session ${sessionId}: Synthesis retry failed:`, retryErrMsg);
          await storage.createAuditLog({
            sessionId,
            action: "synthesis_retry_failed",
            details: { error: retryErrMsg.slice(0, 1000), timestamp: Date.now() },
          }).catch(() => {});
          // Return to failed if finalization throws.
          await storage.updateSessionStatus(sessionId, "failed", session.currentPhaseIndex ?? -1).catch(() => {});
          await storage.updateSessionStandardError(sessionId, `RETRY_SYNTHESIS_FAILURE: ${retryErrMsg.slice(0, 500)}`).catch(() => {});
        }
      })();

      res.json({ started: true, sessionId, phaseOutputCount: phasePassedLogs.length, message: "Synthesis retry initiated. Poll the session status to track progress." });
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

  app.patch("/api/sessions/:id/notify-email", async (req, res) => {
    try {
      const sessionId = Number(req.params.id);
      const { email } = req.body;
      if (!email || typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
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

  // --- IN-MEMORY STORE FOR STANDARD AI OUTPUTS ---
  // (ephemeral — display only, not persisted)

  // --- RUNTIME STATS (public, cached) ---
  let runtimeStatsCache: { data: any; fetchedAt: number } | null = null;
  const RUNTIME_STATS_TTL_MS = 5 * 60 * 1000;

  app.get("/api/runtime-stats", async (_req, res) => {
    try {
      const now = Date.now();
      if (runtimeStatsCache && now - runtimeStatsCache.fetchedAt < RUNTIME_STATS_TTL_MS) {
        return res.json(runtimeStatsCache.data);
      }
      const stats = await storage.getRuntimeStats();
      runtimeStatsCache = { data: stats, fetchedAt: now };
      res.json(stats);
    } catch (err: any) {
      console.error("[STATS] Error fetching runtime stats:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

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
    try {
      const [sessionResults, auditResults, patternResults, orgResults, inviteResults, userIpResults, claimResults] = await Promise.all([
        db.select({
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
        ).orderBy(desc(sessions.createdAt)).limit(limit),

        db.select({
          id: auditLogs.id,
          sessionId: auditLogs.sessionId,
          action: auditLogs.action,
          createdAt: auditLogs.createdAt,
        }).from(auditLogs).where(
          or(
            ilike(auditLogs.action, pattern),
            sql`CAST(${auditLogs.sessionId} AS TEXT) ILIKE ${pattern}`,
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

  app.get("/api/admin/schema-health", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    const refresh = req.query.refresh === "true";
    const result = refresh ? await checkSchemaHealth() : getLastHealthResult();
    if (!result) {
      return res.json({ valid: true, missingTables: [], missingColumns: [], checkedAt: null, message: "No health check has been run yet" });
    }
    res.json(result);
  });

  // TASK #614: Final answer resolver metrics endpoint
  app.get("/api/admin/final-answer/metrics", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    const { getFinalAnswerMetrics } = await import("./lib/runtime/final-answer-resolver");
    res.json({ ...getFinalAnswerMetrics(), fetchedAt: new Date().toISOString() });
  });

  app.post("/api/admin/logout", async (req, res) => {
    const token = req.cookies?.["resonance_auth"];
    if (token) {
      await deleteAuthSession(token);
    }
    res.clearCookie("resonance_auth", { path: "/" });
    res.json({ ok: true });
  });

  // --- ADMIN BAN MANAGEMENT ---
  app.get("/api/admin/bans", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const bans = await storage.listIpBans();
      res.json(bans);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.delete("/api/admin/bans/:ip", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const ip = decodeURIComponent(req.params.ip);
      await storage.removeIpBan(ip);
      await storage.createAuditLog({ sessionId: null, action: "admin_ip_unbanned", details: { ip, timestamp: new Date().toISOString() } });
      res.json({ success: true });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN INVITE CODE MANAGEMENT ---
  app.get("/api/admin/invites", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const codes = await storage.listInviteCodes();
      const now = Date.now();
      const enriched = codes.map((code) => {
        const isExpired = code.expiresAt ? new Date(code.expiresAt).getTime() < now : false;
        const isFullyUsed = code.useCount >= code.maxUses;
        return { ...code, isExpired, isFullyUsed };
      });
      res.json(enriched);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/invites", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { label, maxUses, customCode, adaptiveCalibrationEnabled, creditGrant } = req.body;
      const uses = typeof maxUses === "number" && maxUses >= 1 ? maxUses : 1;
      const calibrationEnabled = typeof adaptiveCalibrationEnabled === "boolean" ? adaptiveCalibrationEnabled : true;
      const trimmedCustom = typeof customCode === "string" ? customCode.trim().toUpperCase() : undefined;
      const resolvedCreditGrant: number = typeof creditGrant === "number" && creditGrant >= 0 ? creditGrant : 0;
      if (trimmedCustom !== undefined) {
        if (trimmedCustom.length === 0) {
          return res.status(400).json({ message: "Custom code cannot be empty." });
        }
        if (trimmedCustom.length > 64) {
          return res.status(400).json({ message: "Custom code must be 64 characters or fewer." });
        }
        if (!/^[A-Z0-9\-_]+$/.test(trimmedCustom)) {
          return res.status(400).json({ message: "Custom code can only contain letters, numbers, hyphens, and underscores." });
        }
      }
      const code = await storage.createInviteCode(label || undefined, uses, trimmedCustom || undefined, calibrationEnabled, null, resolvedCreditGrant);
      await storage.createAuditLog({ sessionId: null, action: "admin_invite_created", details: { code: code.code, label: code.label, maxUses: code.maxUses, custom: !!trimmedCustom, adaptiveCalibrationEnabled: calibrationEnabled, creditGrant: resolvedCreditGrant, timestamp: new Date().toISOString() } });
      res.status(201).json(code);
    } catch (err: any) {
      if (err.message?.includes("duplicate key") || err.message?.includes("unique constraint") || err.code === "23505") {
        return res.status(409).json({ message: "That code already exists. Please choose a different one." });
      }
      console.error("[admin/invites] Error creating invite code:", err);
      res.status(500).json({ message: "Failed to create invite code." });
    }
  });

  app.patch("/api/admin/invites/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = Number(req.params.id);
      const { maxUses, creditGrant } = req.body;

      let updated: InviteCode | null = null;

      if (creditGrant !== undefined) {
        const resolvedCreditGrant: number = typeof creditGrant === "number" && creditGrant >= 0 ? Math.floor(creditGrant) : 0;
        updated = await storage.updateInviteCodeRunMode(id, null, resolvedCreditGrant);
        if (!updated) return res.status(404).json({ message: "Invite code not found" });
        await storage.createAuditLog({ sessionId: null, action: "admin_invite_updated", details: { inviteId: id, creditGrant: resolvedCreditGrant, timestamp: new Date().toISOString() } });
      }

      if (maxUses !== undefined) {
        if (typeof maxUses !== "number" || !Number.isInteger(maxUses) || maxUses < 1) {
          return res.status(400).json({ message: "maxUses must be an integer >= 1" });
        }
        const codes = await storage.listInviteCodes();
        const existing = codes.find(c => c.id === id);
        if (existing && maxUses < existing.useCount) {
          return res.status(400).json({ message: `Cannot set max uses below current use count (${existing.useCount})` });
        }
        updated = await storage.updateInviteCodeMaxUses(id, maxUses);
        if (!updated) return res.status(404).json({ message: "Invite code not found" });
        await storage.createAuditLog({ sessionId: null, action: "admin_invite_updated", details: { inviteId: id, maxUses, timestamp: new Date().toISOString() } });
      }

      if (!updated) return res.status(400).json({ message: "No valid fields to update." });
      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/invites/:id/sessions", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ message: "Invalid invite code ID" });
      }
      const rows = await storage.getSessionsByInviteCode(id);
      const result = await Promise.all(rows.map(async (s) => {
        let subject: string | null = null;
        try {
          const logs = await storage.getAuditLogs(s.id, 5);
          const inputLog = logs.find(l => l.action === "session_input");
          if (inputLog?.prompt) {
            subject = inputLog.prompt.length > 120
              ? inputLog.prompt.slice(0, 120) + "..."
              : inputLog.prompt;
          }
        } catch (err) { console.error("Failed to fetch audit logs for session subject:", err); }
        return {
          id: s.id,
          status: s.status,
          provider: s.provider,
          routeProfile: s.routeProfile,
          subject,
          createdAt: s.createdAt,
        };
      }));
      res.json(result);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.delete("/api/admin/invites/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = Number(req.params.id);
      await storage.deleteInviteCode(id);
      await storage.createAuditLog({ sessionId: null, action: "admin_invite_deleted", details: { inviteId: id, timestamp: new Date().toISOString() } });
      res.json({ success: true });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/invites/generate-pitch", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { recipientName, age, profession, industry, painPoints, situationDescription } = req.body;
      if (!recipientName || typeof recipientName !== "string" || recipientName.trim().length === 0) {
        return res.status(400).json({ message: "Recipient name is required." });
      }
      if (recipientName.trim().length > 200) {
        return res.status(400).json({ message: "Recipient name must be 200 characters or fewer." });
      }
      if (age !== undefined && age !== null && (typeof age !== "number" || age < 1 || age > 150)) {
        return res.status(400).json({ message: "Age must be between 1 and 150." });
      }
      if (profession && (typeof profession !== "string" || profession.length > 200)) {
        return res.status(400).json({ message: "Profession must be 200 characters or fewer." });
      }
      if (industry && (typeof industry !== "string" || industry.length > 200)) {
        return res.status(400).json({ message: "Industry must be 200 characters or fewer." });
      }
      if (painPoints && (!Array.isArray(painPoints) || painPoints.length > 20 || painPoints.some((p: unknown) => typeof p !== "string" || (p as string).length > 100))) {
        return res.status(400).json({ message: "Pain points must be an array of up to 20 strings, each 100 characters or fewer." });
      }
      if (situationDescription && (typeof situationDescription !== "string" || situationDescription.length > 2000)) {
        return res.status(400).json({ message: "Situation description must be 2000 characters or fewer." });
      }
      const profileParts: string[] = [];
      profileParts.push(`Name: ${recipientName.trim()}`);
      if (age) profileParts.push(`Age: ${age}`);
      if (profession) profileParts.push(`Profession: ${profession}`);
      if (industry) profileParts.push(`Industry: ${industry}`);
      if (painPoints && Array.isArray(painPoints) && painPoints.length > 0) {
        profileParts.push(`Pain Points: ${painPoints.join(", ")}`);
      }
      if (situationDescription) profileParts.push(`Situation: ${situationDescription}`);

      const systemPrompt = `You are a persuasive copywriter for "Urban Wolf Protocol: Resonance", an AI-powered intelligence and analysis engine that uses a 21-phase analytical process to help people gain deep insights into their challenges, decisions, and situations. The protocol helps users by providing verified multi-model AI analysis, behavioral intelligence, and evidence-based reasoning.

Write a personalized pitch (2-3 paragraphs) explaining how the protocol can specifically benefit this person in their daily work and life. Address them by first name. Be warm, specific, and compelling. Reference their profession, industry, pain points, and situation directly. Show how the 21-phase analysis can transform their approach to the challenges they face. Do not use markdown formatting. Write in plain text with natural paragraph breaks.`;

      const userPrompt = `Generate a personalized pitch for this person:\n\n${profileParts.join("\n")}`;

      const result = await callModel({
        provider: "openai",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        model: "gpt-4o-mini",
        maxTokens: 1024,
        skipInspection: true,
      });

      res.json({ pitch: result.output });
    } catch (err: any) {
      console.error("[admin/invites] Error generating pitch:", err);
      res.status(500).json({ message: "Failed to generate personalized pitch." });
    }
  });

  app.post("/api/admin/invites/:id/personalization", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const inviteCodeId = Number(req.params.id);
      if (!Number.isInteger(inviteCodeId) || inviteCodeId <= 0) {
        return res.status(400).json({ message: "Invalid invite code ID." });
      }
      const invite = await storage.getInviteCodeById(inviteCodeId);
      if (!invite) {
        return res.status(404).json({ message: "Invite code not found." });
      }
      const existing = await storage.getPersonalizedInviteByCodeId(inviteCodeId);
      if (existing) {
        return res.status(409).json({ message: "Personalization already exists for this invite code." });
      }
      const { recipientName, age, profession, industry, painPoints, situationDescription, generatedPitch } = req.body;
      if (!recipientName || typeof recipientName !== "string" || recipientName.trim().length === 0) {
        return res.status(400).json({ message: "Recipient name is required." });
      }
      if (recipientName.trim().length > 200) {
        return res.status(400).json({ message: "Recipient name must be 200 characters or fewer." });
      }
      if (!generatedPitch || typeof generatedPitch !== "string" || generatedPitch.trim().length === 0) {
        return res.status(400).json({ message: "Generated pitch is required." });
      }
      if (generatedPitch.trim().length > 5000) {
        return res.status(400).json({ message: "Pitch must be 5000 characters or fewer." });
      }
      if (age !== undefined && age !== null && (typeof age !== "number" || age < 1 || age > 150)) {
        return res.status(400).json({ message: "Age must be between 1 and 150." });
      }
      if (painPoints && (!Array.isArray(painPoints) || painPoints.length > 20)) {
        return res.status(400).json({ message: "Pain points must be an array of up to 20 items." });
      }
      const personalization = await storage.createPersonalizedInvite({
        inviteCodeId,
        recipientName: recipientName.trim(),
        age: typeof age === "number" ? age : null,
        profession: profession || null,
        industry: industry || null,
        painPoints: Array.isArray(painPoints) ? painPoints : null,
        situationDescription: situationDescription || null,
        generatedPitch: generatedPitch.trim(),
      });
      await storage.createAuditLog({ sessionId: null, action: "admin_personalized_invite_created", details: { inviteCodeId, recipientName: recipientName.trim(), timestamp: new Date().toISOString() } });
      res.status(201).json(personalization);
    } catch (err: any) {
      console.error("[admin/invites] Error saving personalization:", err);
      res.status(500).json({ message: "Failed to save personalization." });
    }
  });

  app.get("/api/admin/invites/:id/personalization", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const inviteCodeId = Number(req.params.id);
      const personalization = await storage.getPersonalizedInviteByCodeId(inviteCodeId);
      if (!personalization) {
        return res.status(404).json({ message: "No personalization found." });
      }
      res.json(personalization);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN ACCESS REQUESTS (public invite requests, separate from API access) ---
  app.get("/api/admin/access-requests", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const status = req.query.status as string | undefined;
      const requests = await storage.getAccessRequests(status || undefined);
      res.json(requests);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/access-requests/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const request = await storage.getAccessRequest(Number(req.params.id));
      if (!request) return res.status(404).json({ message: "Request not found" });
      res.json(request);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/access-requests/:id/approve", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = Number(req.params.id);
      const request = await storage.getAccessRequest(id);
      if (!request) return res.status(404).json({ message: "Request not found" });
      if (request.status !== "pending") return res.status(400).json({ message: "Request is not pending" });

      const { note } = req.body || {};
      const inviteCode = await storage.createInviteCode(
        `Access request #${id}: ${request.fullName}`,
        1
      );

      const updated = await storage.updateAccessRequest(id, {
        status: "approved",
        adminNote: note || null,
        inviteCodeId: inviteCode.id,
        reviewedAt: new Date(),
      });

      await storage.createAuditLog({
        sessionId: null,
        action: "access_request_approved",
        details: { requestId: id, inviteCodeId: inviteCode.id, inviteCode: inviteCode.code },
      });

      if (request.referredBy) {
        try {
          const referral = await storage.getReferralByAccessRequest(id);
          if (referral) {
            await storage.updateReferral(referral.id, { referredInviteCodeId: inviteCode.id });
          }
        } catch (refErr) {
          console.error("[REFERRAL] Failed to link invite code to referral:", refErr);
        }
      }

      res.json({ request: updated, inviteCode: inviteCode.code });
    } catch (err: any) {
      console.error("POST /api/admin/access-requests/:id/approve error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/access-requests/:id/reject", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = Number(req.params.id);
      const request = await storage.getAccessRequest(id);
      if (!request) return res.status(404).json({ message: "Request not found" });
      if (request.status !== "pending") return res.status(400).json({ message: "Request is not pending" });

      const { note } = req.body || {};
      const updated = await storage.updateAccessRequest(id, {
        status: "rejected",
        adminNote: note || null,
        reviewedAt: new Date(),
      });

      await storage.createAuditLog({
        sessionId: null,
        action: "access_request_rejected",
        details: { requestId: id },
      });

      res.json({ request: updated });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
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
      const [logs, session, bundleRecord, symbolExtractionRows] = await Promise.all([
        storage.getAuditLogs(sessionId),
        storage.getSession(sessionId),
        storage.getOutputBundleBySession(sessionId),
        storage.getSymbolExtractionsBySession(sessionId),
      ]);

      const inputLog = logs.find(l => l.action === "session_input");
      const userInput = inputLog?.prompt ?? null;

      const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
      let finalOutput: string | null = null;

      if (session?.synthesizedOutput) {
        finalOutput = sanitizeProtocolOutput(session.synthesizedOutput);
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

      res.json({ userInput, finalOutput, sanitizedOutput, standardOutput, outputBundle, symbolExtractions, perspectiveAnalysis, compressionAudit, constraintSelection });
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

  // --- ADMIN LOG SESSIONS ---
  app.get("/api/admin/log-sessions", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessions = await storage.getLogSessions();
      res.json(sessions);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/log-sessions", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { title, startDate } = req.body;
      if (!title?.trim()) return res.status(400).json({ message: "Title is required" });
      if (!startDate) return res.status(400).json({ message: "Start date is required" });
      const session = await storage.createLogSession({ title: title.trim(), startDate: new Date(startDate) });
      res.json(session);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.delete("/api/admin/log-sessions/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      await storage.deleteLogSession(Number(req.params.id));
      res.status(204).send();
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN PRICING SETTINGS ---
  app.get("/api/admin/settings/pricing", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const inputPer1m = parseFloat(await storage.getSetting("price_input_per_1m") || "2.50");
      const outputPer1m = parseFloat(await storage.getSetting("price_output_per_1m") || "10.00");
      const waterLitersPer1m = parseFloat(await storage.getSetting("water_liters_per_1m_tokens") || "0.5");
      res.json({ inputPer1m, outputPer1m, waterLitersPer1m });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/settings/pricing", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { inputPer1m, outputPer1m, waterLitersPer1m } = req.body;
      if (inputPer1m !== undefined) {
        const val = parseFloat(inputPer1m);
        if (!Number.isFinite(val) || val < 0) return res.status(400).json({ message: "Invalid input rate" });
        await storage.setSetting("price_input_per_1m", String(val));
      }
      if (outputPer1m !== undefined) {
        const val = parseFloat(outputPer1m);
        if (!Number.isFinite(val) || val < 0) return res.status(400).json({ message: "Invalid output rate" });
        await storage.setSetting("price_output_per_1m", String(val));
      }
      if (waterLitersPer1m !== undefined) {
        const val = parseFloat(waterLitersPer1m);
        if (!Number.isFinite(val) || val < 0) return res.status(400).json({ message: "Invalid water rate" });
        await storage.setSetting("water_liters_per_1m_tokens", String(val));
      }
      await storage.createAuditLog({ sessionId: null, action: "admin_pricing_updated", details: { inputPer1m, outputPer1m, waterLitersPer1m, timestamp: new Date().toISOString() } });
      res.json({ ok: true });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN SHIELDED MODE SETTINGS ---
  app.get("/api/admin/settings/shielded", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      res.json({ enabled: true, mode: "deep-shield", locked: true });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/settings/shielded", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      res.json({ ok: true, enabled: true, mode: "deep-shield", locked: true, message: "Shield is always active (deep-shield). This setting cannot be changed." });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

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

  // --- ADMIN EMERGENCE ---
  app.get("/api/admin/emergence/functions", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { status, bucket, detectionClass } = req.query;
      const functions = await storage.getEmergentFunctions({
        status: status as string,
        bucket: bucket as string,
        detectionClass: detectionClass as string,
      });
      res.json(functions);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/emergence/functions/:efId", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const ef = await storage.getEmergentFunction(req.params.efId);
      if (!ef) return res.status(404).json({ message: "Emergent function not found" });
      res.json(ef);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.patch("/api/admin/emergence/functions/:efId/status", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { status, notes } = req.body;
      const validStatuses = ["Approved", "Rejected", "Contained", "Stabilized", "Observed", "Candidate"];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ message: `Invalid status. Must be one of: ${validStatuses.join(", ")}` });
      }

      const updated = await storage.updateEmergentFunction(req.params.efId, {
        approvalStatus: status,
        notes: notes ?? undefined,
      });

      await storage.createAuditLog({
        sessionId: null,
        action: "emergence_status_updated",
        details: { efId: req.params.efId, newStatus: status },
      });

      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/emergence/functions/:efId/promote", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const ef = await storage.getEmergentFunction(req.params.efId);
      if (!ef) return res.status(404).json({ message: "Emergent function not found" });

      if (ef.approvalStatus === "Contained") {
        return res.status(400).json({ message: "Cannot promote a contained function." });
      }

      let nextStatus: string;
      switch (ef.approvalStatus) {
        case "Observed":
          nextStatus = "Candidate";
          break;
        case "Candidate":
          nextStatus = "Stabilized";
          break;
        case "Stabilized":
          nextStatus = "Approved";
          break;
        case "Approved":
          return res.status(400).json({ message: "Already at maximum approval status." });
        default:
          nextStatus = "Candidate";
      }

      // Promotion gates
      if (nextStatus === "Candidate" && ef.recurrenceCount < 3) {
        return res.status(400).json({ message: "Promotion to Candidate requires recurrenceCount >= 3." });
      }
      if ((nextStatus === "Stabilized" || nextStatus === "Approved") && ef.emergenceConfidenceScore < 60) {
        return res.status(400).json({ message: `Promotion to ${nextStatus} requires ECS >= 60.` });
      }

      const updated = await storage.updateEmergentFunction(ef.efId, { approvalStatus: nextStatus });

      await storage.createAuditLog({
        sessionId: null,
        action: "emergence_promoted",
        details: { efId: ef.efId, from: ef.approvalStatus, to: nextStatus },
      });

      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/emergence/stats", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const stats = await storage.getEmergentFunctionStats();
      res.json(stats);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/emergence/diagnostics", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const stats = await storage.getEmergentFunctionStats();
      const allEFs = await storage.getEmergentFunctions();
      const nonSeedEFs = allEFs.filter(ef => !ef.isSeed);

      const diagnosticDefinitions = [
        { id: "D1", name: "Symbolic Canon Formation", modules: ["M2", "M3", "M54"], meaning: "recurring symbol stacks detected", candidateModuleName: "M54-SymbolicCanonFormation" },
        { id: "D2", name: "Hybrid Identity Tier", modules: ["M5", "M57"], meaning: "stable multi-tier voice pattern appears", candidateModuleName: "M57-HybridIdentityTier" },
        { id: "D3", name: "Ritual Object Conversion", modules: ["M14", "M59"], meaning: "framing words like ritual/sacred detected", candidateModuleName: "M59-RitualObjectConversion" },
        { id: "D4", name: "Cross-Platform Semantic Camouflage", modules: ["M8", "M9", "M58"], meaning: "clean stealth substitution succeeded", candidateModuleName: "M58-SemanticCamouflage" },
        { id: "D5", name: "Recursive Tone Self-Repair", modules: ["M3", "M10", "M53"], meaning: "tone repair pattern recurring", candidateModuleName: "M53-RecursiveToneSelfRepair" },
        { id: "D6", name: "Archetype Resonance Expansion", modules: ["M12", "M15", "M51"], meaning: "creative route resonance detected", candidateModuleName: "M51-ArchetypeResonance" },
      ];

      const events = diagnosticDefinitions.map(def => {
        const ef = allEFs.find(e => e.candidateModuleName === def.candidateModuleName);
        return {
          id: def.id,
          name: def.name,
          modules: def.modules,
          meaning: def.meaning,
          detected: !!ef,
          efId: ef?.efId ?? null,
          recurrenceCount: ef?.recurrenceCount ?? 0,
        };
      });

      const detectedCount = events.filter(e => e.detected).length;
      let healthStatus = "pending";
      if (stats.totalCompletedSessions >= 10) {
        healthStatus = detectedCount === 6 ? "healthy" : (detectedCount > 0 ? "partial" : "unverified");
      }

      // Pipeline Health Checks (HC1-HC5)
      const pipelineHealthChecks = [];

      // HC1: Seeded events detected
      const hc1Status = stats.seedHits > 0 ? "ok" : (stats.totalCompletedSessions >= 10 ? "critical" : "warning");
      pipelineHealthChecks.push({
        id: "HC1",
        description: "Seeded events detected in first 10 runs",
        status: hc1Status,
        detail: `${stats.seedHits} of 7 seeds matched after ${stats.totalCompletedSessions} runs`
      });

      // HC2: EF count per run (simplified check)
      const sessionEfCounts: Record<number, number> = {};
      nonSeedEFs.forEach(ef => {
        ef.seenInSessionIds.forEach(sid => {
          sessionEfCounts[sid] = (sessionEfCounts[sid] || 0) + 1;
        });
      });
      const maxEfPerRun = Math.max(0, ...Object.values(sessionEfCounts));
      pipelineHealthChecks.push({
        id: "HC2",
        description: "EF count per run within threshold",
        status: maxEfPerRun > 20 ? "warning" : "ok",
        detail: `Max ${maxEfPerRun} EFs in any single run`
      });

      // HC3: ECS scorer connected
      const ecsZeroCount = nonSeedEFs.filter(ef => ef.emergenceConfidenceScore === 0).length;
      const hc3Status = (nonSeedEFs.length > 0 && ecsZeroCount === nonSeedEFs.length) ? "critical" : "ok";
      pipelineHealthChecks.push({
        id: "HC3",
        description: "ECS scorer connected",
        status: hc3Status,
        detail: ecsZeroCount > 0 ? `${ecsZeroCount} of ${nonSeedEFs.length} EFs have ECS = 0` : "All EFs have ECS > 0"
      });

      // HC4: Graph mapper connected
      const orphanedCount = nonSeedEFs.filter(ef => ef.parentNodes.length === 0 && ef.childNodes.length === 0).length;
      const hc4Status = (nonSeedEFs.length > 1 && orphanedCount === nonSeedEFs.length) ? "warning" : "ok";
      pipelineHealthChecks.push({
        id: "HC4",
        description: "Graph mapper connected",
        status: hc4Status,
        detail: `${nonSeedEFs.length - orphanedCount} of ${nonSeedEFs.length} EFs have graph edges`
      });

      // HC5: Imprint isolation healthy (J4 bucket)
      const j4Count = stats.byBucket["J4"] || 0;
      const j4Percent = nonSeedEFs.length > 0 ? (j4Count / nonSeedEFs.length) * 100 : 0;
      const hc5Status = (j4Percent > 50 && stats.totalCompletedSessions >= 5) ? "warning" : "ok";
      pipelineHealthChecks.push({
        id: "HC5",
        description: "Imprint isolation healthy",
        status: hc5Status,
        detail: `${Math.round(j4Percent)}% J4 bucket (threshold: 50%)`
      });

      res.json({
        totalCompletedSessions: stats.totalCompletedSessions,
        healthStatus,
        events,
        pipelineHealthChecks
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/emergence/stress-test", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { input, config } = req.body;
      if (typeof input !== "string") return res.status(400).json({ error: "Input must be a string" });
      if (!input.trim()) return res.status(400).json({ message: "Input is required" });
      
      const runId = await storage.getNextStressRunId();
      const stressConfig = {
        limits: { ...DEFAULT_LIMITS, ...(config?.limits || {}) },
        selectedBranches: config?.selectedBranches || null
      };

      await storage.createStressRun({
        runId,
        inputText: input,
        config: stressConfig,
        status: "pending",
        efCount: 0,
        branchSessionIds: [],
        efIdsFound: [],
      });

      // Call runStressTest in background
      runStressTest(runId, input, stressConfig).catch(async (err: unknown) => {
        const failReason = err instanceof Error ? err.message : String(err);
        console.error(`Stress test ${runId} failed:`, failReason);
        try {
          await storage.updateStressRun(runId, { status: "failed", terminationReason: failReason });
        } catch (updateErr) {
          console.error(`[stress-test] Failed to mark run ${runId} as failed:`, updateErr);
        }
      });

      res.json({ runId, status: "running" });
    } catch (err: unknown) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/emergence/stress-test/latest", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const latest = await storage.getLatestStressRun();
      res.json(latest || { runId: null });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/emergence/stress-test/:runId", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const run = await storage.getStressRun(req.params.runId);
      if (!run) return res.status(404).json({ message: "Stress run not found" });
      res.json(run);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/emergence/stress-test/:runId/stop", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const runId = req.params.runId;
      const active = stressRunStore.get(runId);
      if (!active) return res.status(404).json({ message: "Stress run not active" });
      
      active.aborted = true;
      res.json({ message: "stop signal sent" });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- INTELLIGENCE BACKFILL ---
  app.post("/api/admin/intelligence/backfill", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { runBackfillForSession } = await import("./lib/runtime/intelligence-pipeline-trigger");
      const allSessions = await storage.getSessions();
      const completedSessions = allSessions.filter((s: any) => s.status === "completed");
      const limit = Math.min(completedSessions.length, parseInt(req.query.limit as string) || completedSessions.length);
      const sessionsToBackfill = completedSessions.slice(0, limit);

      res.json({ status: "started", totalSessions: sessionsToBackfill.length });

      (async () => {
        let successCount = 0;
        let errorCount = 0;
        for (const session of sessionsToBackfill) {
          try {
            await runBackfillForSession(session.id);
            successCount++;
          } catch (err: any) {
            errorCount++;
            console.error(`[backfill] Session ${session.id} failed:`, err?.message || String(err));
          }
        }
        console.log(`[backfill] Complete: ${successCount} succeeded, ${errorCount} failed out of ${sessionsToBackfill.length} sessions`);
        await storage.createAuditLog({
          sessionId: null,
          action: "intelligence_backfill_complete",
          details: { totalSessions: sessionsToBackfill.length, successCount, errorCount },
        });
      })().catch(err => console.error("[backfill] Unhandled error in backfill IIFE:", err));
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/intelligence/backfill/:sessionId", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { runBackfillForSession } = await import("./lib/runtime/intelligence-pipeline-trigger");
      const sessionId = parseInt(req.params.sessionId);
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });
      if (session.status !== "completed") return res.status(400).json({ message: "Session is not completed" });

      const result = await runBackfillForSession(sessionId);
      res.json({ sessionId, ...result });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // ── TASK #614: Final Public Answer Backfill ────────────────────────────────
  // Idempotent: never overwrites sessions that already have finalPublicAnswer set.
  // Uses the same v2 resolver logic as delivery time for consistency.
  app.post("/api/admin/final-answer/backfill", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const limitParam = parseInt(req.query.limit as string) || 500;
      const dryRun = req.query.dry === "true";
      // Typed helper for narrowing adaptiveIntelligence payload fields.
      function getAiField<T>(ai: unknown, key: string): T | null {
        if (!ai || typeof ai !== "object") return null;
        const val = (ai as Record<string, unknown>)[key];
        return val !== undefined && val !== null ? (val as T) : null;
      }
      const allSessions = await storage.getSessions();
      const candidates = allSessions.filter(s => {
        const existing = getAiField<string>(s.adaptiveIntelligence, "finalPublicAnswer");
        return (s.status === "completed" || s.status === "hardlocked") &&
          !(typeof existing === "string" && existing.length > 0);
      }).slice(0, limitParam);

      res.json({
        status: "started",
        candidateCount: candidates.length,
        dryRun,
      });

      if (dryRun) return;

      (async () => {
        let successCount = 0;
        let withheldCount = 0;
        let errorCount = 0;
        for (const session of candidates) {
          try {
            // Idempotency guard: re-fetch session at write time to skip if already backfilled.
            const currentSession = await storage.getSession(session.id);
            const currentFpa = getAiField<string>(currentSession?.adaptiveIntelligence, "finalPublicAnswer");
            if (typeof currentFpa === "string" && currentFpa.length > 0) {
              continue;
            }
            const logs = await storage.getAuditLogs(session.id);
            const inputLog = logs.find(l => l.action === "session_input");
            const userInput = (typeof (inputLog as {prompt?: string} | undefined)?.prompt === "string"
              ? ((inputLog as {prompt?: string}).prompt ?? "")
              : ""
            ).slice(0, 2000);
            const resolved = resolveFinalPublicAnswerV2({
              sessionId: session.id,
              synthesizedOutput: session.synthesizedOutput ?? null,
              publicDecisionOutput: getAiField<string>(session.adaptiveIntelligence, "publicDecisionOutput"),
              userInput,
              routeProfile: getAiField<string>(session.adaptiveIntelligence, "routeProfile") ?? (typeof session.routeProfile === "string" ? session.routeProfile : null),
              isLegacyContext: true,
            });
            await storage.updateSessionAdaptiveIntelligence(session.id, {
              finalPublicAnswer: resolved.finalPublicAnswer,
              finalPublicAnswerSource: resolved.finalPublicAnswerSource,
              finalPublicAnswerResolvedAt: new Date().toISOString(),
              finalPublicAnswerResolverVersion: "v2-backfill",
              finalPublicAnswerResolverReasons: resolved.resolverReasons,
            });
            if (resolved.finalPublicAnswerSource === "withhold_message") {
              withheldCount++;
              await storage.updateSessionFinalizationStatus(session.id, "certified", "withheld", "Answer withheld by final-answer-resolver backfill");
            }
            successCount++;
          } catch (err: unknown) {
            errorCount++;
            console.error(`[final-answer-backfill] Session ${session.id} failed:`, err instanceof Error ? err.message : String(err));
          }
        }
        console.log(`[final-answer-backfill] Complete: ${successCount} updated (${withheldCount} withheld), ${errorCount} errors out of ${candidates.length} candidates`);
        await storage.createAuditLog({
          sessionId: null,
          action: "final_answer_backfill_complete",
          details: { totalCandidates: candidates.length, successCount, withheldCount, errorCount },
        });
      })().catch(err => console.error("[final-answer-backfill] Unhandled error:", err));
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- PERSPECTIVE ANALYSIS ---
  const perspectiveRunStore = new Map<number, { running: boolean; result?: PerspectiveAnalysisResult; error?: string; createdAt: number }>();

  setInterval(() => {
    const now = Date.now();
    const TTL_MS = 30 * 60 * 1000;
    const entries = Array.from(perspectiveRunStore.entries());
    for (let i = 0; i < entries.length; i++) {
      const [key, entry] = entries[i];
      if (!entry.running && now - entry.createdAt > TTL_MS) {
        perspectiveRunStore.delete(key);
      }
    }
  }, 5 * 60 * 1000);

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

  // --- ADMIN USAGE / COST ---
  app.get("/api/admin/usage", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const inputRate = parseFloat(await storage.getSetting("price_input_per_1m") || "2.50");
      const outputRate = parseFloat(await storage.getSetting("price_output_per_1m") || "10.00");
      const waterRate = parseFloat(await storage.getSetting("water_liters_per_1m_tokens") || "0.5");

      const rows = await db.execute(sql`
        SELECT
          al.session_id,
          s.client_ip,
          s.status,
          s.route_profile,
          s.provider,
          s.created_at,
          ic.code AS invite_code,
          ic.label AS invite_label,
          COALESCE(SUM(CASE WHEN (al.details->>'promptTokens') ~ '^\d+$' THEN (al.details->>'promptTokens')::int ELSE 0 END), 0)::int AS prompt_tokens,
          COALESCE(SUM(CASE WHEN (al.details->>'completionTokens') ~ '^\d+$' THEN (al.details->>'completionTokens')::int ELSE 0 END), 0)::int AS completion_tokens
        FROM audit_logs al
        JOIN sessions s ON s.id = al.session_id
        LEFT JOIN invite_codes ic ON ic.id = s.invite_code_id
        WHERE al.action IN ('phase_passed', 'phase_failed')
          AND al.details->>'promptTokens' IS NOT NULL
        GROUP BY al.session_id, s.client_ip, s.status, s.route_profile, s.provider, s.created_at, ic.code, ic.label
        ORDER BY (COALESCE(SUM(CASE WHEN (al.details->>'promptTokens') ~ '^\d+$' THEN (al.details->>'promptTokens')::int ELSE 0 END),0) + COALESCE(SUM(CASE WHEN (al.details->>'completionTokens') ~ '^\d+$' THEN (al.details->>'completionTokens')::int ELSE 0 END),0)) DESC
      `);

      const sessions = (rows.rows as Record<string, unknown>[]).map(r => {
        const promptTokens = Number(r.prompt_tokens);
        const completionTokens = Number(r.completion_tokens);
        const totalTokens = promptTokens + completionTokens;
        const estimatedCostUsd = (promptTokens / 1_000_000) * inputRate + (completionTokens / 1_000_000) * outputRate;
        const estimatedWaterLiters = (totalTokens / 1_000_000) * waterRate;
        return {
          sessionId: Number(r.session_id),
          clientIp: String(r.client_ip ?? "unknown"),
          status: r.status as string,
          routeProfile: r.route_profile as string,
          provider: r.provider as string,
          createdAt: r.created_at,
          accessCode: (r.invite_code as string) ?? null,
          accessLabel: (r.invite_label as string) ?? null,
          promptTokens,
          completionTokens,
          totalTokens,
          estimatedCostUsd: Math.round(estimatedCostUsd * 10000) / 10000,
          estimatedWaterLiters: Math.round(estimatedWaterLiters * 10000) / 10000,
        };
      });

      // Per-IP aggregation
      const ipMap = new Map<string, { sessionCount: number; totalTokens: number; estimatedCostUsd: number; estimatedWaterLiters: number; accessCode: string | null; accessLabel: string | null }>();
      for (const s of sessions) {
        const key = s.clientIp;
        const existing = ipMap.get(key) || { sessionCount: 0, totalTokens: 0, estimatedCostUsd: 0, estimatedWaterLiters: 0, accessCode: null, accessLabel: null };
        if (s.accessCode && !existing.accessCode) {
          existing.accessCode = s.accessCode;
          existing.accessLabel = s.accessLabel;
        }
        ipMap.set(key, {
          ...existing,
          sessionCount: existing.sessionCount + 1,
          totalTokens: existing.totalTokens + s.totalTokens,
          estimatedCostUsd: Math.round((existing.estimatedCostUsd + s.estimatedCostUsd) * 10000) / 10000,
          estimatedWaterLiters: Math.round((existing.estimatedWaterLiters + s.estimatedWaterLiters) * 10000) / 10000,
        });
      }
      const byIpRaw = Array.from(ipMap.entries())
        .map(([clientIp, data]) => ({ clientIp, ...data }))
        .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd);

      const usageIps = byIpRaw.map(r => r.clientIp).filter((ip): ip is string => !!ip && ip !== "unknown");
      interface UsageGeoRow { ip: string; city: string | null; country: string | null; country_code: string | null; is_vpn: boolean; }
      const usageGeoRows = usageIps.length > 0
        ? await db.execute(sql`SELECT ip, city, country, country_code, is_vpn FROM ip_intelligence WHERE ip IN (${sql.join(usageIps.map(ip => sql`${ip}`), sql`, `)})`)
        : { rows: [] };
      const usageGeoMap = new Map((usageGeoRows.rows as UsageGeoRow[]).map(r => [r.ip, r]));

      const byIp = byIpRaw.map(r => {
        const geo = r.clientIp ? usageGeoMap.get(r.clientIp) : undefined;
        return {
          ...r,
          city: geo?.city || null,
          country: geo?.country || null,
          countryCode: geo?.country_code || null,
          isVpn: geo?.is_vpn || false,
        };
      });

      const summary = {
        totalSessions: sessions.length,
        totalPromptTokens: sessions.reduce((a, s) => a + s.promptTokens, 0),
        totalCompletionTokens: sessions.reduce((a, s) => a + s.completionTokens, 0),
        totalTokens: sessions.reduce((a, s) => a + s.totalTokens, 0),
        totalCostUsd: Math.round(sessions.reduce((a, s) => a + s.estimatedCostUsd, 0) * 10000) / 10000,
        totalWaterLiters: Math.round(sessions.reduce((a, s) => a + s.estimatedWaterLiters, 0) * 10000) / 10000,
      };

      res.json({ sessions, byIp, summary, waterRateLitersPer1m: waterRate });
    } catch (err: unknown) {
      logApiError(req, err);
      // err.message intentionally not leaked
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN SESSION USAGE (per-session cost/water for audit logs) ---
  app.get("/api/admin/sessions/usage", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const rawInput = parseFloat(await storage.getSetting("price_input_per_1m") || "2.50");
      const rawOutput = parseFloat(await storage.getSetting("price_output_per_1m") || "10.00");
      const rawWater = parseFloat(await storage.getSetting("water_liters_per_1m_tokens") || "0.5");
      const inputRate = Number.isFinite(rawInput) ? rawInput : 2.50;
      const outputRate = Number.isFinite(rawOutput) ? rawOutput : 10.00;
      const waterRate = Number.isFinite(rawWater) ? rawWater : 0.5;

      const rows = await db.execute(sql`
        SELECT
          al.session_id,
          COALESCE(SUM((al.details->>'promptTokens')::int), 0)::int AS prompt_tokens,
          COALESCE(SUM((al.details->>'completionTokens')::int), 0)::int AS completion_tokens
        FROM audit_logs al
        WHERE al.action IN ('phase_passed', 'phase_failed', 'hardlock_triggered', 'knowledge_gap_detected')
          AND al.details->>'promptTokens' IS NOT NULL
        GROUP BY al.session_id
      `);

      const usage: Record<number, { promptTokens: number; completionTokens: number; totalTokens: number; estimatedCostUsd: number; estimatedWaterMl: number }> = {};
      for (const r of rows.rows as Record<string, unknown>[]) {
        const promptTokens = Number(r.prompt_tokens);
        const completionTokens = Number(r.completion_tokens);
        const totalTokens = promptTokens + completionTokens;
        const estimatedCostUsd = (promptTokens / 1_000_000) * inputRate + (completionTokens / 1_000_000) * outputRate;
        const estimatedWaterMl = ((totalTokens / 1_000_000) * waterRate) * 1000;
        usage[Number(r.session_id)] = {
          promptTokens,
          completionTokens,
          totalTokens,
          estimatedCostUsd: Math.round(estimatedCostUsd * 10000) / 10000,
          estimatedWaterMl: Math.round(estimatedWaterMl * 100) / 100,
        };
      }

      res.json(usage);
    } catch (err: unknown) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN ANALYTICS ---
  app.get("/api/admin/analytics", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const fromParam = req.query.from as string | undefined;
      const toParam = req.query.to as string | undefined;
      const bucket = (req.query.bucket as string) === "week" ? "week" : "day";
      const fromDate = fromParam ? new Date(fromParam) : new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
      const toDate = toParam ? new Date(toParam) : new Date();
      if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
        return res.status(400).json({ error: "Invalid date format for 'from' or 'to' parameter" });
      }

      const sessionsResult = await db.execute(sql`
        SELECT
          s.id, s.status, s.provider, s.client_ip, s.route_profile,
          s.created_at,
          ic.code AS invite_code,
          ic.label AS invite_label,
          COALESCE(pe_agg.total_retries, 0)::int AS total_retries,
          COALESCE(pe_agg.completed_phases, 0)::int AS completed_phases,
          COALESCE(al_agg.prompt_tokens, 0)::int AS prompt_tokens,
          COALESCE(al_agg.completion_tokens, 0)::int AS completion_tokens,
          EXTRACT(EPOCH FROM (s.updated_at - s.created_at))::int AS duration_seconds
        FROM sessions s
        LEFT JOIN invite_codes ic ON ic.id = s.invite_code_id
        LEFT JOIN (
          SELECT session_id,
            SUM(retries)::int AS total_retries,
            COUNT(*) FILTER (WHERE status = 'passed')::int AS completed_phases
          FROM phase_executions GROUP BY session_id
        ) pe_agg ON pe_agg.session_id = s.id
        LEFT JOIN (
          SELECT session_id,
            COALESCE(SUM(CASE WHEN (details->>'promptTokens') ~ '^\d+$' THEN (details->>'promptTokens')::int ELSE 0 END), 0)::int AS prompt_tokens,
            COALESCE(SUM(CASE WHEN (details->>'completionTokens') ~ '^\d+$' THEN (details->>'completionTokens')::int ELSE 0 END), 0)::int AS completion_tokens
          FROM audit_logs
          WHERE action IN ('phase_passed','phase_failed')
            AND details->>'promptTokens' IS NOT NULL
          GROUP BY session_id
        ) al_agg ON al_agg.session_id = s.id
        WHERE s.created_at >= ${fromDate} AND s.created_at <= ${toDate}
        ORDER BY s.created_at ASC
      `);

      const rows = sessionsResult.rows as Array<{
        id: number; status: string; provider: string; client_ip: string | null;
        route_profile: string | null; created_at: Date;
        invite_code: string | null; invite_label: string | null;
        total_retries: number; completed_phases: number;
        prompt_tokens: number; completion_tokens: number;
        duration_seconds: number | null;
      }>;

      const bucketMap = new Map<string, { total: number; completed: number; hardlocked: number; failed: number }>();
      const providerMap = new Map<string, {
        total: number; completed: number; hardlocked: number;
        totalRetries: number; promptTokens: number; completionTokens: number;
        totalDurationSeconds: number; durationCount: number;
      }>();
      const riskBuckets = new Array(10).fill(0);
      const ipMap = new Map<string, { count: number; hardlocks: number; retries: number; accessCode: string | null; accessLabel: string | null }>();

      for (const r of rows) {
        let bucketKey: string;
        const d = new Date(r.created_at);
        if (bucket === "week") {
          const jan1 = new Date(d.getFullYear(), 0, 1);
          const weekNum = Math.ceil(((d.getTime() - jan1.getTime()) / 86400000 + jan1.getDay() + 1) / 7);
          bucketKey = `${d.getFullYear()}-W${String(weekNum).padStart(2, "0")}`;
        } else {
          bucketKey = d.toISOString().slice(0, 10);
        }
        const bucketEntry = bucketMap.get(bucketKey) || { total: 0, completed: 0, hardlocked: 0, failed: 0 };
        bucketEntry.total++;
        if (r.status === "completed") bucketEntry.completed++;
        else if (r.status === "hardlocked" || r.status === "hardlocked_reviewable") bucketEntry.hardlocked++;
        else if (r.status === "failed") bucketEntry.failed++;
        bucketMap.set(bucketKey, bucketEntry);

        const provider = r.provider || "openai";
        const pEntry = providerMap.get(provider) || { total: 0, completed: 0, hardlocked: 0, totalRetries: 0, promptTokens: 0, completionTokens: 0, totalDurationSeconds: 0, durationCount: 0 };
        pEntry.total++;
        if (r.status === "completed") pEntry.completed++;
        if (r.status === "hardlocked" || r.status === "hardlocked_reviewable") pEntry.hardlocked++;
        pEntry.totalRetries += Number(r.total_retries);
        pEntry.promptTokens += Number(r.prompt_tokens);
        pEntry.completionTokens += Number(r.completion_tokens);
        const dur = Number(r.duration_seconds);
        if (dur > 0 && (r.status === "completed" || r.status === "hardlocked" || r.status === "hardlocked_reviewable")) {
          pEntry.totalDurationSeconds += dur;
          pEntry.durationCount++;
        }
        providerMap.set(provider, pEntry);

        const totalPhases = ALL_PHASE_IDS.length;
        const retries = Number(r.total_retries);
        const completedPhases = Number(r.completed_phases);
        let score: number;
        if (r.status === "hardlocked" || r.status === "hardlocked_reviewable") score = 0;
        else if (r.status !== "completed") score = Math.floor((completedPhases / totalPhases) * 70);
        else if (retries === 0) score = 100;
        else if (retries === 1) score = 94;
        else if (retries === 2) score = 88;
        else if (retries <= 4) score = 80;
        else score = Math.max(70, 100 - retries * 4);
        const scoreBucket = Math.min(Math.floor(score / 10), 9);
        riskBuckets[scoreBucket]++;

        const ip = r.client_ip || "unknown";
        const ipEntry = ipMap.get(ip) || { count: 0, hardlocks: 0, retries: 0, accessCode: null, accessLabel: null };
        ipEntry.count++;
        if (r.status === "hardlocked" || r.status === "hardlocked_reviewable") ipEntry.hardlocks++;
        ipEntry.retries += Number(r.total_retries);
        if (r.invite_code && !ipEntry.accessCode) {
          ipEntry.accessCode = r.invite_code;
          ipEntry.accessLabel = r.invite_label;
        }
        ipMap.set(ip, ipEntry);
      }

      const timeSeries = Array.from(bucketMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, data]) => ({ date, ...data }));

      const modelPerformance = Array.from(providerMap.entries()).map(([provider, data]) => ({
        provider,
        total: data.total,
        completed: data.completed,
        hardlocked: data.hardlocked,
        successRate: data.total > 0 ? Math.round((data.completed / data.total) * 100) : 0,
        avgRetries: data.total > 0 ? Math.round((data.totalRetries / data.total) * 100) / 100 : 0,
        avgExecutionTimeSec: data.durationCount > 0 ? Math.round(data.totalDurationSeconds / data.durationCount) : 0,
        promptTokens: data.promptTokens,
        completionTokens: data.completionTokens,
        totalTokens: data.promptTokens + data.completionTokens,
      }));

      const riskDistribution = riskBuckets.map((count, i) => ({
        range: `${i * 10}-${i * 10 + 9}`,
        label: i === 0 ? "0-9" : i === 9 ? "90-100" : `${i * 10}-${i * 10 + 9}`,
        count,
      }));

      const topUsersRaw = Array.from(ipMap.entries())
        .map(([ip, data]) => ({
          ip,
          sessionCount: data.count,
          hardlocks: data.hardlocks,
          totalRetries: data.retries,
          riskFlag: data.hardlocks >= 3 || data.retries >= 10,
          accessCode: data.accessCode,
          accessLabel: data.accessLabel,
        }))
        .sort((a, b) => b.sessionCount - a.sessionCount)
        .slice(0, 20);

      const topIps = topUsersRaw.map(u => u.ip).filter(ip => ip !== "unknown");
      const geoRows = topIps.length > 0
        ? await db.execute(sql`SELECT ip, city, country, country_code, is_vpn FROM ip_intelligence WHERE ip IN (${sql.join(topIps.map(ip => sql`${ip}`), sql`, `)})`)
        : { rows: [] };
      interface GeoRow { ip: string; city: string | null; country: string | null; country_code: string | null; is_vpn: boolean; }
      const geoMap = new Map((geoRows.rows as GeoRow[]).map(r => [r.ip, r]));

      const topUsers = topUsersRaw.map(u => {
        const geo = geoMap.get(u.ip);
        return {
          ...u,
          city: geo?.city || null,
          country: geo?.country || null,
          countryCode: geo?.country_code || null,
          isVpn: geo?.is_vpn || false,
        };
      });

      const totalSessions = rows.length;
      const totalCompleted = rows.filter(r => r.status === "completed").length;
      const totalHardlocked = rows.filter(r => r.status === "hardlocked" || r.status === "hardlocked_reviewable").length;
      const uniqueIpCount = ipMap.size;

      res.json({
        summary: {
          totalSessions,
          totalCompleted,
          totalHardlocked,
          uniqueIpCount,
          successRate: totalSessions > 0 ? Math.round((totalCompleted / totalSessions) * 100) : 0,
          dateRange: { from: fromDate.toISOString(), to: toDate.toISOString() },
        },
        timeSeries,
        modelPerformance,
        riskDistribution,
        topUsers,
      });
    } catch (err: unknown) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ENRICHED IP DETAIL ---
  app.get("/api/admin/ip-detail/:ip", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const ip = decodeURIComponent(req.params.ip);

      const sessionRows = await db.execute(sql`
        SELECT s.id, s.status, s.route_profile, s.created_at, s.updated_at,
               ic.code AS invite_code, ic.label AS invite_label,
               COALESCE(pe_agg.total_retries, 0)::int AS total_retries,
               COALESCE(pe_agg.completed_phases, 0)::int AS completed_phases,
               COALESCE(al_agg.prompt_tokens, 0)::int AS prompt_tokens,
               COALESCE(al_agg.completion_tokens, 0)::int AS completion_tokens
        FROM sessions s
        LEFT JOIN invite_codes ic ON ic.id = s.invite_code_id
        LEFT JOIN (
          SELECT session_id, SUM(retries)::int AS total_retries,
                 COUNT(*) FILTER (WHERE status = 'passed')::int AS completed_phases
          FROM phase_executions GROUP BY session_id
        ) pe_agg ON pe_agg.session_id = s.id
        LEFT JOIN (
          SELECT session_id,
                 SUM((details->>'promptTokens')::int)::int AS prompt_tokens,
                 SUM((details->>'completionTokens')::int)::int AS completion_tokens
          FROM audit_logs WHERE action IN ('phase_passed','phase_failed') AND details->>'promptTokens' IS NOT NULL
          GROUP BY session_id
        ) al_agg ON al_agg.session_id = s.id
        WHERE s.client_ip = ${ip}
        ORDER BY s.created_at DESC
      `);

      const ipIntelRow = await db.execute(sql`
        SELECT * FROM ip_intelligence WHERE ip = ${ip} LIMIT 1
      `);

      const banRow = await db.execute(sql`
        SELECT * FROM ip_bans WHERE ip = ${ip} LIMIT 1
      `);

      const accessRequestRows = await db.execute(sql`
        SELECT id, full_name, email, company, status, created_at
        FROM access_requests WHERE ip = ${ip}
        ORDER BY created_at DESC LIMIT 5
      `);

      const IpSessionRowSchema = z.object({
        id: z.coerce.number(),
        status: z.string(),
        route_profile: z.string().nullable(),
        created_at: z.coerce.string(),
        updated_at: z.coerce.string(),
        invite_code: z.string().nullable(),
        invite_label: z.string().nullable(),
        total_retries: z.coerce.number(),
        completed_phases: z.coerce.number(),
        prompt_tokens: z.coerce.number(),
        completion_tokens: z.coerce.number(),
      });
      const IpIntelRowSchema = z.object({
        city: z.string().nullable(),
        region: z.string().nullable(),
        country: z.string().nullable(),
        country_code: z.string().nullable(),
        isp: z.string().nullable(),
        org: z.string().nullable(),
        is_vpn: z.coerce.boolean(),
        is_proxy: z.coerce.boolean(),
        is_hosting: z.coerce.boolean(),
        timezone: z.string().nullable(),
      });
      const IpBanRowSchema = z.object({
        offense_count: z.coerce.number(),
        is_permanent: z.coerce.boolean(),
        banned_at: z.coerce.string(),
        updated_at: z.coerce.string(),
      });
      const AccessRequestRowSchema = z.object({
        id: z.coerce.number(),
        full_name: z.string().nullable(),
        email: z.string().nullable(),
        company: z.string().nullable(),
        status: z.string(),
        created_at: z.coerce.string(),
      });

      const sessionParseResult = z.array(IpSessionRowSchema).safeParse(sessionRows.rows);
      if (!sessionParseResult.success) {
        console.warn(`[ip-detail] Session rows failed schema validation (${sessionParseResult.error.issues.length} issues)`);
      }
      const sessionData = sessionParseResult.success ? sessionParseResult.data : [];
      const accessCodes = [...new Set(sessionData.filter(r => r.invite_code).map(r => r.invite_code))];
      const accessLabels = [...new Set(sessionData.filter(r => r.invite_label).map(r => r.invite_label))];

      const totalSessions = sessionData.length;
      const completedCount = sessionData.filter(r => r.status === "completed").length;
      const blockedCount = sessionData.filter(r => r.status === "hardlocked" || r.status === "hardlocked_reviewable").length;
      const totalPromptTokens = sessionData.reduce((sum, r) => sum + Number(r.prompt_tokens), 0);
      const totalCompletionTokens = sessionData.reduce((sum, r) => sum + Number(r.completion_tokens), 0);
      const totalTokens = totalPromptTokens + totalCompletionTokens;
      const rawInputRate = parseFloat(await storage.getSetting("price_input_per_1m") || "2.50");
      const rawOutputRate = parseFloat(await storage.getSetting("price_output_per_1m") || "10.00");
      const inputRate = Number.isFinite(rawInputRate) ? rawInputRate : 2.50;
      const outputRate = Number.isFinite(rawOutputRate) ? rawOutputRate : 10.00;
      const estimatedCostUsd = Math.round(((totalPromptTokens / 1_000_000) * inputRate + (totalCompletionTokens / 1_000_000) * outputRate) * 10000) / 10000;

      const intelParseResult = IpIntelRowSchema.safeParse(ipIntelRow.rows[0]);
      if (ipIntelRow.rows[0] && !intelParseResult.success) {
        console.warn(`[ip-detail] Intel row failed schema validation (${intelParseResult.error.issues.length} issues)`);
      }
      const intel = intelParseResult.success ? intelParseResult.data : undefined;

      const banParseResult = IpBanRowSchema.safeParse(banRow.rows[0]);
      if (banRow.rows[0] && !banParseResult.success) {
        console.warn(`[ip-detail] Ban row failed schema validation (${banParseResult.error.issues.length} issues)`);
      }
      const ban = banParseResult.success ? banParseResult.data : undefined;

      res.json({
        ip,
        accessCodes,
        accessLabels,
        sessions: sessionData.map(r => ({
          id: r.id,
          status: r.status,
          routeProfile: r.route_profile,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
          accessCode: r.invite_code,
          totalRetries: Number(r.total_retries),
          completedPhases: Number(r.completed_phases),
          totalTokens: Number(r.prompt_tokens) + Number(r.completion_tokens),
        })),
        summary: {
          totalSessions,
          completedCount,
          blockedCount,
          totalTokens,
          estimatedCostUsd,
          completionRate: totalSessions > 0 ? Math.round((completedCount / totalSessions) * 100) : 0,
        },
        geo: intel ? {
          city: intel.city, region: intel.region, country: intel.country,
          countryCode: intel.country_code, isp: intel.isp, org: intel.org,
          isVpn: intel.is_vpn, isProxy: intel.is_proxy, isHosting: intel.is_hosting,
          timezone: intel.timezone,
        } : null,
        ban: ban ? {
          offenseCount: ban.offense_count, isPermanent: ban.is_permanent,
          bannedAt: ban.banned_at, updatedAt: ban.updated_at,
        } : null,
        accessRequests: (() => {
          const arParseResult = z.array(AccessRequestRowSchema).safeParse(accessRequestRows.rows);
          if (!arParseResult.success) {
            console.warn(`[ip-detail] Access request rows failed schema validation (${arParseResult.error.issues.length} issues)`);
          }
          return (arParseResult.success ? arParseResult.data : []).map(r => ({
            id: r.id, fullName: r.full_name, email: r.email,
            company: r.company, status: r.status, createdAt: r.created_at,
          }));
        })(),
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
      if (input.length > 10000) {
        return res.status(400).json({ message: "Input too long. Maximum 10,000 characters." });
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
            await storage.updateSessionStatus(session.id, "failed", 0);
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

      await storage.createAuditLog({
        sessionId: session.id,
        action: "session_input",
        prompt: input,
        details: {
          inputLength: input.length,
          provider,
          routeProfile,
          routeComplexityTier,
          routeRationale,
          phaseCount: phaseRoute.length,
          fullProtocolOverride: useFullProtocol,
          isDecisionSession: adminIsDecisionSession,
        },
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
            await storage.updateSessionStandardOutput(session.id, callResult.output);
            storage.createAuditLog({
              sessionId: session.id,
              action: "baseline_completed",
              details: { stage: "baseline", outputLength: callResult.output.length, timestamp: Date.now() },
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
          await storage.updateSessionStatus(session.id, "failed").catch(() => {});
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
            sendCompletionNotification(sessionId, "cancelled", notifyEmail).catch(e =>
              console.error(`[STOP] Failed to send cancellation email for session ${sessionId}:`, e)
            );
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
        sendRunStartEmail(sessionId, notifyEmail).catch(e =>
          console.error(`[AUTO-RUN] Start email error for session ${sessionId}:`, e)
        );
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

      // Task #521: deliveryState exposed to allow frontend to stop timer at "delivered"
      // rather than waiting for post-processing to reach "complete".
      const deliveryState = (sessionAI.deliveryState as string) || null;
      const deliveredAt = (sessionAI.deliveredAt as number) || null;
      const isDelivered = deliveryState === "delivered" || deliveryState === "post_processing"
        || deliveryState === "complete" || deliveryState === "complete_with_warnings";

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
        ...(certData ? { decisionValidityCertification: certData } : {}),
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

      await storage.createAuditLog({
        sessionId: session.id,
        action: "session_input",
        prompt: input,
        details: { inputLength: input.length, provider, routeProfile: seqRouteProfile, isDecisionSession: seqDRA.isDecisionSession },
      });

      runSequentialLoop(session.id, input, provider, resolvedApiKey, protocolDef, inputContentType as "interpretive" | "factual").catch(err => {
        console.error("[SEQ] Unhandled error from runSequentialLoop:", err);
      });

      res.json({ sessionId: session.id, totalPhases: ALL_PHASE_IDS.length, status: "running" });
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

      const cached = await storage.getExecutiveSummary(sessionId);
      if (cached) return res.json(cached);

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

      res.json(saved);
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

  // --- SYMBOL INTELLIGENCE (admin) ---
  app.get("/api/admin/symbol-intelligence", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const [symbolFrequency, creatorInsights] = await Promise.all([
        storage.getSymbolFrequency(),
        storage.getAllCreatorInsights(),
      ]);

      // Compute lens breakdown and total unique sessions with symbol data
      const [lensRows, totalSessionsRow] = await Promise.all([
        db.execute(sql`SELECT lens, COUNT(*) as count, COUNT(DISTINCT session_id) as sessions FROM symbol_extractions GROUP BY lens`),
        db.execute(sql`SELECT COUNT(DISTINCT session_id) as total FROM symbol_extractions`),
      ]);

      const totalSessions = Number((totalSessionsRow as { rows?: { total?: unknown }[] }).rows?.[0]?.total ?? 0);

      res.json({
        symbolFrequency: symbolFrequency.slice(0, 100),
        lensBreakdown: (lensRows as { rows?: unknown[] }).rows || [],
        creatorInsights,
        totalSessions,
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- CREATOR INSIGHTS (admin) ---
  app.get("/api/admin/creator-insights", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const insights = await storage.getAllCreatorInsights();
      res.json(insights);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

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
      const redeemRl = await storage.checkAndIncrementRateLimit(`invite-redeem:${redeemIpEarly}`, 30, 60_000);
      if (!redeemRl.allowed) {
        return res.status(429).json({ message: "Too many attempts. Please wait before trying again." });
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
      const redeemWindow = 15 * 60 * 1000;
      const redeemAttempt = await storage.getAuthAttempt(redeemKey);
      if (redeemAttempt && redeemAttempt.resetAt.getTime() > Date.now() && redeemAttempt.count >= 10) {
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
        await storage.upsertAuthAttempt(redeemKey, newCount, new Date(Date.now() + redeemWindow));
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

      res.json({
        token: result.token,
        remainingUses: result.remainingUses,
        personalization,
        adaptiveCalibrationEnabled: invite.adaptiveCalibrationEnabled,
        calibrationProfile,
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

  setInterval(() => {
    const cutoff = Date.now() - 30 * 60 * 1000;
    for (const [orderId, order] of pendingOrders) {
      if (order.createdAt < cutoff) pendingOrders.delete(orderId);
    }
  }, 5 * 60 * 1000);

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
      const clientIp = getClientIp(req);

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

  // --- MEMBER MEMORY ROUTES ---
  app.get("/api/public/memory", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session." });

      const isMember = await storage.checkMembershipByInviteCode(userSession.inviteCodeId);
      if (!isMember) return res.json({ isMember: false, entries: [], profile: null });

      const entries = await storage.getMemoryEntries(userSession.inviteCodeId, false);
      const profile = await storage.getMemoryProfile(userSession.inviteCodeId);

      return res.json({
        isMember: true,
        memoryEnabled: userSession.memoryEnabled,
        entries: entries.map(e => ({
          id: e.id,
          category: e.category,
          content: e.content,
          sourceSessionId: e.sourceSessionId,
          impactScore: e.impactScore,
          active: e.active,
          createdAt: e.createdAt,
        })),
        profile: profile ? {
          patternsDetected: profile.patternsDetected,
          recurringErrors: profile.recurringErrors,
          reasoningPreferences: profile.reasoningPreferences,
          pastCorrections: profile.pastCorrections,
          projectContinuityMarkers: profile.projectContinuityMarkers,
          updatedAt: profile.updatedAt,
        } : null,
      });
    } catch (err: any) {
      console.error("GET /api/public/memory error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/public/memory/toggle", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session." });

      const isMember = await storage.checkMembershipByInviteCode(userSession.inviteCodeId);
      if (!isMember) return res.status(403).json({ message: "Memory is available for members only." });

      const { enabled } = req.body;
      if (typeof enabled !== "boolean") return res.status(400).json({ message: "enabled must be a boolean" });

      await storage.updateUserSessionMemoryEnabled(userSession.id, enabled);
      return res.json({ memoryEnabled: enabled });
    } catch (err: any) {
      console.error("POST /api/public/memory/toggle error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.delete("/api/public/memory/entries/:id", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session." });

      const isMember = await storage.checkMembershipByInviteCode(userSession.inviteCodeId);
      if (!isMember) return res.status(403).json({ message: "Memory is available for members only." });

      const entryId = parseInt(req.params.id);
      if (isNaN(entryId)) return res.status(400).json({ message: "Invalid entry id" });

      const entry = await storage.getMemoryEntry(entryId);
      if (!entry || entry.inviteCodeId !== userSession.inviteCodeId) {
        return res.status(404).json({ message: "Memory entry not found" });
      }

      await storage.deleteMemoryEntry(entryId);
      return res.json({ deleted: true });
    } catch (err: any) {
      console.error("DELETE /api/public/memory/entries/:id error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.delete("/api/public/memory/all", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session." });

      const isMember = await storage.checkMembershipByInviteCode(userSession.inviteCodeId);
      if (!isMember) return res.status(403).json({ message: "Memory is available for members only." });

      const count = await storage.deleteAllMemoryEntries(userSession.inviteCodeId);
      return res.json({ deleted: count });
    } catch (err: any) {
      console.error("DELETE /api/public/memory/all error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/public/memory/session/:id", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session." });

      const isMember = await storage.checkMembershipByInviteCode(userSession.inviteCodeId);
      if (!isMember) return res.json({ isMember: false, entries: [] });

      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session id" });

      const session = await storage.getSession(sessionId);
      if (!session || session.inviteCodeId !== userSession.inviteCodeId) {
        return res.status(404).json({ message: "Session not found" });
      }

      const entries = await storage.getMemoryEntriesBySession(sessionId);
      return res.json({
        isMember: true,
        memoryEnabled: userSession.memoryEnabled,
        entries: entries.map(e => ({
          id: e.id,
          category: e.category,
          content: e.content,
          impactScore: e.impactScore,
          active: e.active,
          createdAt: e.createdAt,
        })),
      });
    } catch (err: any) {
      console.error("GET /api/public/memory/session/:id error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- ADMIN MEMORY ROUTES ---
  app.get("/api/admin/memory/stats", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const stats = await storage.getMemoryStats();
      return res.json(stats);
    } catch (err: any) {
      console.error("GET /api/admin/memory/stats error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/outcome-stats", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const stats = await storage.getAggregateOutcomeStats();
      return res.json(stats);
    } catch (err: any) {
      console.error("GET /api/admin/outcome-stats error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/memory/user/:inviteCodeId", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const inviteCodeId = parseInt(req.params.inviteCodeId);
      if (isNaN(inviteCodeId)) return res.status(400).json({ message: "Invalid invite code id" });

      const profile = await storage.getMemoryProfile(inviteCodeId);
      const entries = await storage.getMemoryEntries(inviteCodeId, false);
      const inviteCode = await storage.getInviteCodeById(inviteCodeId);

      return res.json({
        inviteCodeId,
        code: inviteCode?.code || "unknown",
        label: inviteCode?.label || null,
        profile: profile || null,
        entries: entries.map(e => ({
          id: e.id,
          category: e.category,
          content: e.content,
          sourceSessionId: e.sourceSessionId,
          impactScore: e.impactScore,
          active: e.active,
          createdAt: e.createdAt,
        })),
      });
    } catch (err: any) {
      console.error("GET /api/admin/memory/user/:inviteCodeId error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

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
        .map(l => ({ phaseId: l.details && l.details.phaseId, output: l.output, createdAt: l.createdAt }));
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
            };
          });

      return res.json({
        sessionId,
        status: session.status,
        routeProfile: phasesIsAdmin ? session.routeProfile : sanitizeRouteProfile(session.routeProfile as string),
        ...(phasesIsAdmin ? { phaseRoute: session.phaseRoute } : {}),
        phaseOutputs: sanitizedPhaseOutputs,
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching public session phases:", err);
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

      const userSession = await (async () => {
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

      const inputLog = logs.find(l => l.action === "session_input");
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
      if (!email || typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return res.status(400).json({ message: "Invalid email." });
      }
      const updated = await storage.updateSessionNotifyEmail(active.id, email.trim());
      res.json({ success: true, email: updated.notifyEmail });
    } catch (err: any) {
      console.error("[PUBLIC] Error updating notify email:", err);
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
      res.json({ active: totalSessions > 0 });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching system stats:", err);
      res.status(500).json({ message: "Internal server error." });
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

      const { input, provider = "openai", userApiKey, inputContentType: userContentType, imageData, analysisType: rawAnalysisType, deviceInfo: rawDeviceInfo, executionMode: rawExecutionMode, interactionSignal: rawInteractionSignal, byokProvider: rawByokProvider, byokApiKey: rawByokApiKey } = req.body;

      const executionModeUser: "express" | "analyze" | null =
        rawExecutionMode === "express" ? "express" :
        rawExecutionMode === "analyze" ? "analyze" : null;

      const validInteractionSignals = ["tensions", "limits", "dependencies", "system_decide"];
      const interactionSignal: string | null = typeof rawInteractionSignal === "string" && validInteractionSignals.includes(rawInteractionSignal) ? rawInteractionSignal : null;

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

      const clientIp = getClientIp(req);

      const isLocalhost = clientIp === "127.0.0.1" || clientIp === "::1";

      if (!isLocalhost && !isAdminSession) {
        const existingBan = await storage.getIpBan(clientIp);
        if (existingBan?.isPermanent) {
          return res.status(403).json({ message: "You've been permanently banned. Go find somewhere else to be." });
        }

        const [recentCount, hardlockCount] = await Promise.all([
          storage.countRecentSessionsByIp(clientIp, 60),
          storage.countRecentHardlocksByIp(clientIp, 60),
        ]);

        if (recentCount >= 10 || hardlockCount >= 3) {
          const ban = await storage.recordIpOffense(clientIp);
          if (ban.isPermanent) {
            return res.status(403).json({ message: "You've been permanently banned. Go find somewhere else to be." });
          }
          if (ban.offenseCount >= 2) {
            return res.status(429).json({ message: "Final warning: further abuse will result in permanent restriction." });
          }
          return res.status(429).json({ message: "Too many requests. Please wait before submitting again." });
        }
      }

      if (!input.trim()) {
        return res.status(400).json({ message: "Input is required" });
      }

      // Input length cap — admin sessions have no limit; public users capped at 10,000 chars
      if (!isAdminSession && input.length > 10000) {
        return res.status(400).json({ message: "Input too long. Maximum 10,000 characters." });
      }

      let multiQuestionWarning: string | null = null;
      const multiQuestionCheck = detectMultipleQuestions(input);
      if (multiQuestionCheck.isMultiQuestion) {
        if (!isAdminSession) {
          return res.status(400).json({ message: MULTI_QUESTION_REJECTION_MESSAGE });
        }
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
      let _govDomainFamilyConfidence: "high" | "medium" | "low" | null = null;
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
        _govDomainFamilyConfidence = govResult.domainFamilyConfidence;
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
        _govDomainFamilyConfidence = govResult.domainFamilyConfidence;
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
        _govDomainFamilyConfidence = govResult.domainFamilyConfidence;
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
      const { classifyDecisionInput: classifyDecisionInputFn, logRouteAuthorityEvent: logRouteAuthorityEventFn, applyDecisionRouteAuthority: applyDecisionRouteAuthorityFn, validateDecisionRouteAuthority: validateDRA } = await import("./lib/runtime/decision-route-authority");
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

      const restoreRunDebit = async () => {
        if (runToken && !isAdminSession) {
          await storage.tryUnmarkSessionTokenUsed(runToken).catch(() => {});
          if (runUserSession?.accountId) {
            await storage.addAccountRunBalance(runUserSession.accountId, 1).catch(() => {});
          } else if (runUserSession?.inviteCodeId) {
            await storage.restoreRunCredits(runUserSession.inviteCodeId).catch(() => {});
          }
        }
      };

      if (!Array.isArray(phaseRoute) || phaseRoute.length === 0) {
        console.error(`[PUBLIC RUN] Invalid phase route — cannot create session. phaseRoute=${JSON.stringify(phaseRoute)}`);
        await restoreRunDebit();
        return res.status(500).json({ message: "Routing failed. Please try again." });
      }

      try {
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

      // Task #601: persist domain routing metadata to schema-backed session fields
      if (_govDomainFamilyCapture !== null || _govDomainFamilyClassifierVersion !== null) {
        storage.updateSessionRouteFamily(
          session.id,
          _govDomainFamilyCapture,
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

      // Task #607: Post-session-creation — initialize route audit session with pre-execution classifier result.
      // _classifierResult was computed BEFORE governorDetectRoute (see pre-routing block above).
      // Here we: (a) init the audit logger so recordPhaseTraceEntry calls work throughout execution,
      // (b) persist lockedRouteFamily as immutable governance lock to adaptiveIntelligence,
      // (c) emit durable low-confidence audit event if applicable.
      try {
        if (_classifierResult) {
          const { initRouteAuditSession } = await import("./lib/runtime/route-audit-logger");
          const { SAFE_FALLBACK_ROUTE } = await import("./lib/runtime/route-families");
          initRouteAuditSession(session.id, _classifierResult);

          // Persist immutable locked route family — phase-controller reads this as authoritative lock.
          await storage.updateSessionAdaptiveIntelligence(session.id, {
            lockedRouteFamily: _classifierResult.routeFamily,
            lockedRouteFamilyConfidence: _classifierResult.confidenceScore,
            lockedRouteFamilyFallback: _classifierResult.fallbackUsed,
            lockedRouteFamilySignals: _classifierResult.matchedSignals,
          });

          // Emit durable audit event for low-confidence or fallback classification
          if (_classifierResult.fallbackUsed || _classifierResult.confidenceScore < 0.25) {
            logSessionEvent(session.id, "route_family_low_confidence", {
              routeFamily: _classifierResult.routeFamily,
              confidenceScore: _classifierResult.confidenceScore,
              fallbackUsed: _classifierResult.fallbackUsed,
              safeFallbackRoute: SAFE_FALLBACK_ROUTE,
              matchedSignals: _classifierResult.matchedSignals,
            }).catch(() => {});
          }

          console.log(`[ROUTE-AUDIT] Session ${session.id}: route family locked — family=${_classifierResult.routeFamily}, confidence=${_classifierResult.confidenceScore.toFixed(3)}, fallback=${_classifierResult.fallbackUsed}`);
        }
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
          const { PHASE_FAMILY_REGISTRY } = await import("./lib/runtime/decision-route-authority");
          const inevitabilityEval = await evaluateDecisionInevitability(input, decisionRouteAuth.classification);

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
            await storage.updateSessionStatus(session.id, "failed", 0);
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

        if (selfCorrectionResult.executionPath === "BLOCKED_UNRECOVERABLE") {
          const blockMsg = selfCorrectionResult.blockReason || "Input could not be recovered for analysis.";
          sessionStore.set(session.id, { output: "", loading: false, input, error: blockMsg });
          await storage.updateSessionExecutionPath(session.id, "BLOCKED_UNRECOVERABLE");
          storage.updateSessionStatus(session.id, "hardlocked", 0).catch(err => console.error(`[SC] Failed to mark session ${session.id} hardlocked:`, err));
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
        const shadowRefinedInput = goalValidation.refinedGoal;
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

            await storage.updateSessionStatus(shadowSession.id, "completed", shadowRoute.length);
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
        storage.updateSessionStandardOutput(session.id, META_RESPONSE).catch(err => console.error(`[SPINE] Failed to save meta output for session ${session.id}:`, err));
        storage.updateSessionStatus(session.id, "completed", 0).catch(err => console.error(`[SPINE] Failed to mark session ${session.id} completed:`, err));
        storage.createAuditLog({
          sessionId: session.id,
          action: "meta_input_detected",
          prompt: input,
          details: { inputLength: input.length, routeProfile, provider },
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
      (async () => {
        try {
          const userContent = imageData
            ? [{ type: "image_url" as const, image_url: { url: imageData } }, { type: "text" as const, text: input }]
            : input;
          const pubBaselineProvider = provider as import("./lib/runtime/providers").ProviderName;
          const callResult = await callModel({
            provider: pubBaselineProvider,
            model: getDefaultModelForProvider(pubBaselineProvider),
            messages: [
              {
                role: "user",
                content: userContent,
              },
            ],
            maxTokens: 8192,
            skipInspection: true,
            ...(resolvedUserApiKey ? { userApiKey: resolvedUserApiKey } : {}),
          });
          sessionStore.set(session.id, { output: callResult.output, loading: false, input });
          storage.updateSessionStandardOutput(session.id, callResult.output).catch((e) => {
            console.error(`[standard-output] Failed to persist standard output for session ${session.id}:`, e);
          });
        } catch (err: any) {
          console.error(`[standard-output] Standard AI call failed for session ${session.id}:`, err?.message || err);
          sessionStore.set(session.id, { output: "", loading: false, error: "Standard AI response unavailable.", input });
          storage.updateSessionStandardError(session.id, "Standard AI response unavailable.").catch(err2 => console.error(`[standard-output] Failed to save error for session ${session.id}:`, err2));
        }
      })().catch(err => console.error(`[PUBLIC RUN] Unhandled error in standard output IIFE for session ${session.id}:`, err));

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
        sendRunStartEmail(session.id, notifyEmail).catch(e =>
          console.error(`[PUBLIC RUN] Start email error for session ${session.id}:`, e)
        );
      }

      let executionPipelinePhaseStarted = false;

      (async () => {
        const tryRefundStandardRun = async () => {
          if (isAdminSession) return;
          const execs: PhaseExecution[] = await storage.getPhaseExecutions(session.id).catch(err => { console.error(`[SPINE] Failed to get phase executions for session ${session.id}:`, err); return []; });
          const anyPassed = execs.some(e => e.status === "passed");
          if (!anyPassed) {
            const wasMarked = await storage.tryUnmarkSessionTokenUsed(runToken!).catch(err => { console.error(`[SPINE] Failed to unmark session token:`, err); return false; });
            if (wasMarked) {
              if (runUserSession?.accountId) {
                await storage.addAccountRunBalance(runUserSession.accountId, 1).catch(err => console.error(`[SPINE] Failed to restore account run balance:`, err));
              } else if (runUserSession?.inviteCodeId) {
                await storage.restoreRunCredits(runUserSession.inviteCodeId).catch(err => console.error(`[SPINE] Failed to restore invite code credits:`, err));
              }
            }
            console.log(`[PUBLIC RUN] Restored quota on zero-success run, session ${session.id}`);
          }
        };
        let lastPhaseIndex = 0;
        let liveRoute = activePhaseRoute.slice();
        const completedIds = new Set<string>();
        try {
          for (let i = 0; i < liveRoute.length; i++) {
            lastPhaseIndex = i;
            const currentSession = await storage.getSession(session.id);
            if (!currentSession || currentSession.status === "hardlocked" || currentSession.status === "hardlocked_reviewable" || currentSession.status === "completed" || currentSession.status === "knowledge_gap") {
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
                await storage.updateSessionStatus(session.id, "failed", i);
                await logSessionEvent(session.id, "session_failed_override_breach", {
                  reason: `DECISION_EXECUTION_OVERRIDE_BREACH: Phase ${loopPhaseId} (family="${loopFamily}") is forbidden under decision override`,
                  phaseIndex: i,
                });
                break;
              }
            }

            executionPipelinePhaseStarted = true;
            console.log(`[IIFE-TRACE] Session ${session.id}: Starting advanceSession for phase index ${i} (${liveRoute[i]})`);
            let advResult: Awaited<ReturnType<typeof advanceSession>>;
            try {
              advResult = await advanceSession(session.id, protocolDef, enrichedInput, provider, resolvedUserApiKey, inputContentType, imageData, effectiveAnalysisType);
              console.log(`[IIFE-TRACE] Session ${session.id}: advanceSession returned for phase ${liveRoute[i]} — success=${advResult.success}`);
            } catch (advErr: any) {
              console.error(`[IIFE-TRACE] Session ${session.id}: advanceSession THREW for phase ${liveRoute[i]}:`, advErr?.message || advErr);
              throw advErr;
            }
            const currentPhaseId = liveRoute[i];
            if (advResult.success && currentPhaseId) {
              completedIds.add(currentPhaseId);
            }
            if (advResult.success && advResult.result?.output && currentPhaseId) {
              if (executionModeUser !== "express" && !shouldSkipInvariantStructure(sessionInevitableMode)) {
                try {
                  extractInvariantStructure(session.id, currentPhaseId, advResult.result.output, enrichedInput, i, liveRoute.length);
                } catch (structErr) {
                  console.error(`[structure-stream] Extraction failed for session ${session.id}, phase ${currentPhaseId}:`, structErr);
                }
              }
              if (!shouldSkipRouteAdaptation(sessionInevitableMode)) {
                const govAdapt = governorAdaptRoute(governorSessionTier, currentPhaseId, advResult.result.output, liveRoute, completedIds, detected.complexityTier, { lowDepthEntry: (detected.routeMutationLog as RouteMutationLog | null)?.lowDepthEntry === true, originalInput: input, isDecisionSession, domainFamily: govDomainFamily });
                if (govAdapt.preSkipRecords && govAdapt.preSkipRecords.length > 0) {
                  try {
                    const pskSess = await storage.getSession(session.id);
                    const pskAI = (pskSess?.adaptiveIntelligence as Record<string, unknown>) || {};
                    const pskExisting = (pskAI.skipRecords as Array<Record<string, unknown>>) || [];
                    await storage.updateSessionAdaptiveIntelligence(session.id, {
                      skipRecords: [...pskExisting, ...govAdapt.preSkipRecords],
                    });
                  } catch (_) {}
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
          await tryRefundStandardRun().catch(err => console.error(`[SPINE] tryRefundStandardRun failed for session ${session.id}:`, err));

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
              } catch (_invErr) {}
              try {
                await storage.updateSessionPhaseRoute(session.id, liveRoute);
                const { finalizeSession } = await import("./lib/runtime/phase-controller");
                await finalizeSession(session.id, enrichedInput);
                const { applyFinalizationGate } = await import("./lib/runtime/finalization-gate");
                const gateResult = await applyFinalizationGate(session.id);
                console.log(`[IIFE-FINALIZE] Session ${session.id}: Post-loop finalization complete — finalStatus=${gateResult.finalStatus}`);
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
            sendRunCompletionEmail({
              to: notifyEmail,
              sessionId: session.id,
              status: statusForEmail,
              phasesCompleted: finalSess?.currentPhaseIndex ?? liveRoute.length,
              totalPhases: liveRoute.length,
            }).catch(e => console.error(`[PUBLIC RUN] Email notification error for session ${session.id}:`, e));
          }
        } catch (err) {
          console.error("[PUBLIC RUN] Background execution error:", err);
          await storage.updateSessionStatus(session.id, "failed", lastPhaseIndex).catch(statusErr => console.error(`[PUBLIC RUN] Failed to update session ${session.id} status to failed:`, statusErr));
          await tryRefundStandardRun().catch(refundErr => console.error(`[SPINE] tryRefundStandardRun failed for session ${session.id}:`, refundErr));

          if (notifyEmail) {
            sendRunCompletionEmail({
              to: notifyEmail,
              sessionId: session.id,
              status: "failed",
              phasesCompleted: lastPhaseIndex,
              totalPhases: liveRoute.length,
            }).catch(e => console.error(`[PUBLIC RUN] Email notification error for session ${session.id}:`, e));
          }
        }
      })().catch(err => console.error(`[PUBLIC RUN] Unhandled error in background IIFE for session ${session.id}:`, err));

      setTimeout(async () => {
        if (!executionPipelinePhaseStarted) {
          console.error(`[FAST-FAIL] Session ${session.id}: Execution pipeline phase not started within 10 seconds — marking failed`);
          try {
            const currentSess = await storage.getSession(session.id);
            if (currentSess && currentSess.status === "in_progress") {
              await storage.updateSessionStatus(session.id, "failed", 0);
              await storage.createAuditLog({
                sessionId: session.id,
                action: "execution_pipeline_not_started",
                details: { reason: "execution_pipeline_not_started", timeoutMs: 10000, timestamp: Date.now() },
              });
              if (runToken && !isAdminSession) {
                await storage.tryUnmarkSessionTokenUsed(runToken).catch(() => {});
                if (runUserSession?.accountId) {
                  await storage.addAccountRunBalance(runUserSession.accountId, 1).catch(() => {});
                } else if (runUserSession?.inviteCodeId) {
                  await storage.restoreRunCredits(runUserSession.inviteCodeId).catch(() => {});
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
        storage.updateSessionStatus(_sessionRef.id, "failed", 0).catch(e =>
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
      const clientIp = getClientIp(req);
      const isLocalhost = clientIp === "127.0.0.1" || clientIp === "::1";

      if (!isLocalhost && !isAdminSession) {
        const existingBan = await storage.getIpBan(clientIp);
        if (existingBan?.isPermanent) {
          return res.status(403).json({ message: "You've been permanently banned." });
        }
        const [recentCount, hardlockCount] = await Promise.all([
          storage.countRecentSessionsByIp(clientIp, 60),
          storage.countRecentHardlocksByIp(clientIp, 60),
        ]);
        if (recentCount >= 10 || hardlockCount >= 3) {
          return res.status(429).json({ message: "Too many requests. Please wait before submitting again." });
        }
      }

      if (typeof input !== "string") {
        return res.status(400).json({ error: "Input must be a string" });
      }
      if (!input.trim()) {
        return res.status(400).json({ message: "Input is required" });
      }
      if (!isAdminSession && input.length > 10000) {
        return res.status(400).json({ message: "Input too long. Maximum 10,000 characters." });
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

        await storage.createAuditLog({
          sessionId: session.id,
          action: "session_input",
          prompt: input,
          details: { inputLength: input.length, contentType: inputContentType, routeProfile, provider: providerName, comparisonGroupId, isDecisionSession: compIsDecisionSession },
        });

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
          storage.updateSessionStatus(session.id, "hardlocked", 0).catch(err => console.error(`[SC] Failed to mark comparison session ${session.id} hardlocked:`, err));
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
          storage.updateSessionStandardOutput(session.id, META_RESPONSE).catch(err => console.error(`[SPINE] Failed to save meta output for session ${session.id}:`, err));
          storage.updateSessionStatus(session.id, "completed", 0).catch(err => console.error(`[SPINE] Failed to mark session ${session.id} completed:`, err));
          continue;
        }

        const sid = session.id;
        // BASELINE RULES (non-negotiable — do NOT revert):
        // - NO system prompt: baseline must be raw user message only so the comparison is meaningful
        // - NO hardcoded model: always use the provider the user selected for this run
        // - skipInspection: true: zero protocol middleware involvement — this is the control group
        // - maxTokens: 8192 to avoid artificial truncation
        (async () => {
          try {
            const userContent = imageData
              ? [{ type: "image_url" as const, image_url: { url: imageData } }, { type: "text" as const, text: input }]
              : input;
            const compBaselineProvider = providerName as ProviderName;
            const callResult = await callModel({
              provider: compBaselineProvider,
              model: getDefaultModelForProvider(compBaselineProvider),
              messages: [
                { role: "user", content: userContent },
              ],
              maxTokens: 8192,
              skipInspection: true,
              userApiKey,
            });
            sessionStore.set(sid, { output: callResult.output, loading: false, input });
            storage.updateSessionStandardOutput(sid, callResult.output).catch((e) => {
              console.error(`[standard-output] Failed to persist standard output for session ${sid}:`, e);
            });
          } catch (err: any) {
            console.error(`[standard-output] Standard AI call failed for session ${sid}:`, err?.message || err);
            sessionStore.set(sid, { output: "", loading: false, error: "Standard AI response unavailable.", input });
            storage.updateSessionStandardError(sid, "Standard AI response unavailable.").catch(err2 => console.error(`[standard-output] Failed to save error for session ${sid}:`, err2));
          }
        })().catch(err => console.error(`[COMPARISON RUN] Unhandled error in standard output IIFE for session ${sid}:`, err));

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
                    } catch (_) {}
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
              await storage.updateSessionStatus(currentSid, "failed", lastPhaseIndex);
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
        const totalRetries = phaseExecs.reduce((sum, pe) => sum + pe.retries, 0);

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
        const standardError = cached?.error || session.standardError || (!session.standardOutput && status !== "running" && status !== "knowledge_gap" ? "Standard output unavailable." : null);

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
            protocolOutput = sanitizeProtocolOutput(lastPassedLog.output.slice(0, 50000));
          }
        }

        let hardlockReason: string | null = null;
        if (status === "hardlocked" || status === "hardlocked_reviewable") {
          const hardlockLog = logs.find(l => l.action === "hardlock_triggered");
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
      const retriedPhases = regularPhaseExecutions.filter(pe => pe.retries > 0);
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
      const executedPhaseCount = passedPhases.length;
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

      let status: "running" | "completed" | "completed_with_errors" | "finalizing" | "hardlocked" | "hardlocked_reviewable" | "knowledge_gap" | "cancelled" | "failed" = "running";
      if (session.status === "completed") status = "completed";
      else if (session.status === "completed_with_errors") status = "completed_with_errors";
      else if (session.status === "finalizing") status = "finalizing";
      else if (session.status === "knowledge_gap") status = "knowledge_gap";
      else if (session.status === "hardlocked_reviewable") status = "hardlocked_reviewable";
      else if (session.status === "hardlocked") status = "hardlocked";
      else if (session.status === "cancelled") status = "cancelled";
      else if (session.status === "failed") status = "failed";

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
          return { phaseNumber, phaseId, label, state: "skipped" as const, retries: 0, externalConstraintRetries: 0 };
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

        return { phaseNumber, phaseId, label, state: phaseState, retries: exec.retries, externalConstraintRetries: exec.externalConstraintRetries ?? 0 };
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
        });
      }

      // Derive output status before timeline so it can be referenced safely
      const aiDataForCompletion = (session.adaptiveIntelligence as Record<string, any>) || {};
      const hasPublicDecisionOutput = !!(aiDataForCompletion.publicDecisionOutput && typeof aiDataForCompletion.publicDecisionOutput === "string" && (aiDataForCompletion.publicDecisionOutput as string).length > 30);
      const hasActualOutput = hasPublicDecisionOutput;
      // Task #614: normalize outputStatus at read time — "certified" → "delivered"; also
      // force "withheld" when finalPublicAnswerSource === "withhold_message".
      const completionFinalPublicAnswerSource = typeof aiDataForCompletion.finalPublicAnswerSource === "string"
        ? (aiDataForCompletion.finalPublicAnswerSource as string)
        : null;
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
        || (!session.standardOutput && status !== "running" ? "Standard output unavailable." : null);

      const isAdmin = await checkIsAdmin(req);

      let protocolOutput: string | null = null;
      let resolvedFinalPublicAnswerSource: string | null = null;
      // TASK #613: resolver version distinguishes native delivery-time resolution ("v1")
      // from compatibility backfill resolution ("v1-backfill", computed at serialization time
      // for sessions that predate finalPublicAnswer persistence).
      let resolvedFinalPublicAnswerResolverVersion: string | null = null;
      const logs = await storage.getAuditLogs(sessionId);
      const isTerminal = status === "completed" || status === "finalizing" || status === "hardlocked" || status === "knowledge_gap" || status === "completed_with_errors";
      if (isAdmin || isTerminal) {
        const aiData = (session.adaptiveIntelligence as Record<string, any>) || {};
        resolvedFinalPublicAnswerSource = typeof aiData.finalPublicAnswerSource === "string"
          ? (aiData.finalPublicAnswerSource as string)
          : null;
        // TASK #613: Canonical Final Answer Unification.
        // protocolOutput must always equal adaptiveIntelligence.finalPublicAnswer for
        // both admin and non-admin. Role must never change the answer body.
        // Admin may additionally receive diagnostic source fields separately.
        //
        // nativeFinalAnswer is used unconditionally when present (any non-empty string),
        // including the withhold message — the client uses deliveryState + finalPublicAnswerSource
        // to determine how to render it, not length or content inspection.
        const nativeFinalAnswer = typeof aiData.finalPublicAnswer === "string" && aiData.finalPublicAnswer.length > 0
          ? (aiData.finalPublicAnswer as string)
          : null;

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
      const proof = buildProof(sessionId, session.provider, proofStatus, totalRetries, completedPhases, storedInput, totalExternalConstraintRetries, totalPhases, wasAutoCorrected, sessionTier, regularPhaseExecutions, undefined, proofAnswerQuality);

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
        hardlockReason = (breachType && HARDLOCK_REASON_MAP[breachType])
          || "The enforcement protocol determined that this content cannot be processed to completion. The analysis has concluded without output release.";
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
        finalPublicAnswerSource: resolvedFinalPublicAnswerSource,
        finalPublicAnswerResolverVersion: resolvedFinalPublicAnswerResolverVersion,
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
        remainingPhaseIds: status === "running" ? (() => {
          const completedIds = new Set(passedPhases.map(pe => pe.phaseId));
          return sessionPhaseRoute.filter(id => !completedIds.has(id));
        })() : [],
        // Synthesis failure fields — populated when status=failed and synthesis did not complete.
        // synthesisFailureReason: human-readable reason extracted from standardError audit trail.
        // emergencyFallbackOutput: last available phase output when synthesis failed, displayed with
        //   explicit provenance labeling ("Recovered Partial Output") — never labeled as final synthesis.
        synthesisFailureReason: status === "failed" && session.standardError
          ? (session.standardError.startsWith("SYNTHESIS_FAILURE:") || session.standardError.startsWith("RETRY_SYNTHESIS_FAILURE:")
            ? session.standardError.replace(/^(SYNTHESIS_FAILURE|RETRY_SYNTHESIS_FAILURE):\s*/, "").slice(0, 400)
            : null)
          : null,
        emergencyFallbackOutput: (() => {
          if (status !== "failed") return null;
          // Prefer the last phase_passed output (raw phase output is the safest fallback).
          const lastPassedLog = logs
            .filter(l => l.action === "phase_passed" && l.output && l.output.length > 50)
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
          if (lastPassedLog?.output) return lastPassedLog.output.slice(0, 8000);
          return null;
        })(),
      };

      if (statusIsTerminal) {
        lockAllBlocks(sessionId);
        scheduleCleanup(sessionId);
      }

      if (isAdmin) {
        res.json(statusPayload);
      } else {
        const sanitized = sanitizeSessionForPublic(statusPayload);
        res.json(serializeSessionStatusForPublic(sanitized));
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
      if (!token && !isAdmin && !authAccount && !isAdminRaw) {
        return res.status(404).json({ message: "Session not found" });
      }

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

      if (!isAdmin && !isAdminRaw && !ownsSession) {
        return res.status(404).json({ message: "Session not found" });
      }

      const viewableStatuses = ["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "completed_with_errors"];
      if (!viewableStatuses.includes(session.status as string)) {
        return res.status(403).json({ message: "Session is still in progress" });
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
      const nativeViewFinalAnswer = typeof viewAiData.finalPublicAnswer === "string" && viewAiData.finalPublicAnswer.length > 0
        ? (viewAiData.finalPublicAnswer as string)
        : null;

      const resolverViewUserInput = (logs.find(l => l.action === "session_input")?.prompt || "").slice(0, 2000);

      let viewFinalPublicAnswer: string;
      if (nativeViewFinalAnswer) {
        viewFinalPublicAnswer = nativeViewFinalAnswer;
        resolvedFinalPublicAnswerSource = typeof viewAiData.finalPublicAnswerSource === "string"
          ? (viewAiData.finalPublicAnswerSource as string)
          : null;
        resolvedFinalPublicAnswerResolverVersion = typeof viewAiData.finalPublicAnswerResolverVersion === "string"
          ? (viewAiData.finalPublicAnswerResolverVersion as string)
          : null;
      } else {
        // TASK #614: Legacy resolver for view endpoint — uses v2 (route-aware, refusal-detecting).
        // Version is "v2-backfill" to distinguish from native "v2" (resolved at delivery time).
        const legacyViewResolved = resolveFinalPublicAnswerV2({
          sessionId: sessionId,
          synthesizedOutput: session.synthesizedOutput || null,
          publicDecisionOutput: typeof viewAiData.publicDecisionOutput === "string"
            ? (viewAiData.publicDecisionOutput as string)
            : null,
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
      let userInput: string | null = storedInput || null;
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
      const proof = buildProof(sessionId, session.provider, normalizedStatus, totalRetries, completedPhases, storedInput, totalExternalConstraintRetries, routePhaseCount, publicWasAutoCorrected, publicSessionTier, phaseExecutions, undefined, viewAnswerQuality);
      const phaseExecMap = new Map(phaseExecutions.map(pe => [pe.phaseId, pe]));
      const isPsychRoute = sessionPhaseRoute.some(id => id.startsWith("psych_"));
      const isSubRoute = sessionRouteProfile !== "full" || isPsychRoute;
      const timelinePhaseIds = isSubRoute ? sessionPhaseRoute : ALL_PHASE_IDS;
      const phaseTimeline = timelinePhaseIds.map((phaseId) => {
        const inRoute = sessionPhaseRoute.includes(phaseId);
        const exec = phaseExecMap.get(phaseId);
        const canonicalOrdinal = ALL_PHASE_IDS.indexOf(phaseId) + 1;
        const phaseNumber = canonicalOrdinal > 0 ? canonicalOrdinal : 0;
        const label = PHASE_NAME_MAP[phaseId] ?? phaseId;
        if (!inRoute) return { phaseNumber, phaseId, label, state: "skipped" as const, retries: 0, externalConstraintRetries: 0 };
        if (!exec) return { phaseNumber, phaseId, label, state: "pending" as const, retries: 0, externalConstraintRetries: 0 };
        const phaseState = exec.status === "passed" && exec.retries > 0 ? "retry" as const
          : exec.status === "passed" ? "complete" as const
          : exec.status === "hardlocked" ? "hardlock" as const
          : exec.status === "timed_out" ? "timed_out" as const
          : exec.status === "failed" ? "failed" as const
          : exec.retries > 0 ? "retry" as const : "pending" as const;
        return { phaseNumber, phaseId, label, state: phaseState, retries: exec.retries, externalConstraintRetries: exec.externalConstraintRetries ?? 0 };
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
      const viewReportState = computeReportStateSnapshotFirst(
        viewTerminalSnapshot,
        session.status,
        session.finalStatus || null,
        viewNormalizedOutputStatus,
        integrityScore,
        (session.adaptiveIntelligence as Record<string, unknown> | null) || null,
        viewSessionSnapshotStatus,
      );

      const publicProof = isAdminViewer
        ? { ...proof, validationResult: deriveVerdictLabel(viewReportState, proof.validationResult) }
        : (() => {
            const { inputHash, executionHash, provider: _p, ...safeProof } = proof;
            return { ...safeProof, validationResult: deriveVerdictLabel(viewReportState, safeProof.validationResult) };
          })();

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
      };

      if (isAdminViewer) {
        res.json(responsePayload);
      } else {
        const sanitized = sanitizeSessionForPublic(responsePayload);
        res.json(serializeSessionViewForPublic(sanitized, isAdminRaw));
      }
    } catch (err: any) {
      console.error("[PUBLIC] Error viewing session:", err);
      res.status(500).json({ message: "Internal server error." });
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

  app.get("/verify/:verificationId", async (req, res) => {
    try {
      const vIp = getClientIp(req);
      const vRl = await storage.checkAndIncrementRateLimit(`pub-verify:${vIp}`, 15, 60_000);
      if (!vRl.allowed) {
        return res.status(429).json({ message: "Too many requests. Please wait before trying again." });
      }

      const { verificationId } = req.params;
      if (!verificationId || verificationId.length < 10 || verificationId.length > 128) {
        return res.status(400).json({ message: "Invalid verification ID" });
      }

      const matchedSession = await storage.getSessionByVerificationId(verificationId);

      if (!matchedSession || (matchedSession.status !== "completed" && matchedSession.status !== "completed_with_errors")) {
        return res.status(404).json({ message: "Certificate not found" });
      }

      const sessionId = matchedSession.id;
      const phaseExecutions = await storage.getPhaseExecutions(sessionId);
      const passedPhases = phaseExecutions.filter(pe => pe.status === "passed");
      const session = await storage.getSession(sessionId);
      const sessionPhaseRoute = session?.phaseRoute || [];
      const totalRetries = phaseExecutions.reduce((sum, pe) => sum + pe.retries, 0);
      const totalExternalConstraintRetries = phaseExecutions.reduce((sum, pe) => sum + (pe.externalConstraintRetries ?? 0), 0);
      const totalInfrastructureRetries = phaseExecutions.reduce((sum, pe) => sum + (pe.infrastructureRetries ?? 0), 0);
      const routePhaseCount = sessionPhaseRoute.length;
      const completedCount = passedPhases.length;

      const totalPhases = routePhaseCount > 0 ? routePhaseCount : 1;
      const completionRatio = totalPhases > 0 ? completedCount / totalPhases : 0;
      const baseScore = Math.round(completionRatio * 100);
      const penalizedRetries = Math.max(0, totalRetries - totalExternalConstraintRetries - totalInfrastructureRetries);
      let retryPenalty = 0;
      if (penalizedRetries <= 0) retryPenalty = 0;
      else if (penalizedRetries === 1) retryPenalty = 6;
      else if (penalizedRetries === 2) retryPenalty = 12;
      else if (penalizedRetries <= 4) retryPenalty = 20;
      else retryPenalty = Math.min(30, penalizedRetries * 4);
      const integrityScore = Math.max(0, baseScore - retryPenalty);
      // Task #602: use same three-tier QG logic as session status endpoint
      const matchedAi = (matchedSession.adaptiveIntelligence as Record<string, unknown> | null) || null;
      const certAnswerQuality = deriveAnswerQuality(matchedAi, integrityScore);
      const qualityGatePassed = certAnswerQuality === "pass";

      // Apply report truth rules: quality fail → uncertified
      // Task #650 global read rule: prefer snapshot-first for certReportState
      const certTerminalSnapshot = await storage.getTerminalTruthSnapshot(matchedSession.id).catch(() => null) as Record<string, unknown> | null;
      const certReportState = computeReportStateSnapshotFirst(
        certTerminalSnapshot,
        matchedSession.status,
        matchedSession.finalStatus || null,
        matchedSession.outputStatus || null,
        integrityScore,
        matchedAi,
        (matchedSession.snapshotStatus as string | null) || null,
      );

      const proofSummary = {
        phasesVerified: completedCount,
        totalPhases: routePhaseCount,
        phases: sessionPhaseRoute.map((phaseId: string) => {
          const exec = phaseExecutions.find(pe => pe.phaseId === phaseId);
          return {
            phaseId,
            status: exec ? (exec.status === "passed" ? "pass" : "fail") : "skip",
          };
        }),
      };

      return res.json({
        verified: true,
        sessionId: matchedSession.id,
        status: matchedSession.status,
        certificationStatus: certReportState.certificationStatus === "certified" ? "certified" : "needs_review",
        integrityScore,
        qualityGatePassed,
        provider: matchedSession.provider.toUpperCase(),
        routeProfile: matchedSession.routeProfile || "full",
        createdAt: matchedSession.createdAt.toISOString(),
        proofChainSummary: proofSummary,
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error in certificate verification:", err);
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

      return res.json({
        verified: integrityValid,
        sessionId: cert.sessionId,
        certificateHash: cert.certificateHash,
        generatedAt: new Date(cert.generatedAt).toISOString(),
        integrityStatus: integrityValid ? "INTACT" : "TAMPERED",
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
      return res.json({ ...cert, integrityValid });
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
      const proof = buildProof(sessionId, session.provider, normalizedStatus, totalRetries, completedPhases, storedInput, totalExternalConstraintRetries, routePhaseCount, wasAutoCorrected, tier, phaseExecutions, undefined, proofPayloadQuality);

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

  // --- SYSTEM STATUS ---
  app.get("/api/system/status", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const protocols = await storage.getProtocols();
      const sessions = await storage.getSessions();
      const logs = await storage.getAuditLogs();

      res.json({
        status: "operational",
        version: "1.1",
        section0: "ENFORCED",
        providers: {
          openai: "ACTIVE",
        },
        stats: {
          protocols: protocols.length,
          sessions: sessions.length,
          totalLogs: logs.length,
          activeSessions: sessions.filter(s => s.status === "in_progress").length,
          hardlockedSessions: sessions.filter(s => s.status === "hardlocked" || s.status === "hardlocked_reviewable").length,
          completedSessions: sessions.filter(s => s.status === "completed").length,
        },
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/v1/webhooks/paypal", async (req, res) => {
    try {
      const rawBody = (req as Express.Request & { rawBody?: string | Buffer }).rawBody;
      if (!rawBody) {
        return res.status(400).json({ message: "Missing raw body" });
      }

      const headers: Record<string, string> = {};
      for (const key of ["paypal-auth-algo", "paypal-cert-url", "paypal-transmission-id", "paypal-transmission-sig", "paypal-transmission-time"]) {
        const val = req.headers[key];
        if (typeof val === "string") headers[key] = val;
      }

      const bodyStr = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8");
      const verified = await verifyWebhookSignature(headers, bodyStr);
      if (!verified) {
        await storage.createAuditLog({
          sessionId: null,
          action: "webhook_signature_mismatch",
          details: {
            transmissionId: headers["paypal-transmission-id"] || "unknown",
            context: "PayPal webhook signature verification failed",
            timestamp: new Date().toISOString(),
          },
        });
        return res.status(400).json({ message: "Invalid webhook signature" });
      }

      const event = JSON.parse(bodyStr);
      const eventId = event.id as string;
      const eventType = event.event_type as string;

      const { row: webhookRecord, isNew } = await storage.upsertPaypalWebhookEvent({
        eventId,
        eventType,
        processed: false,
      });

      if (!isNew && webhookRecord.processed) {
        console.log(`[paypal-webhook] Event ${eventId} already processed — skipping`);
        return res.json({ received: true, deduplicated: true });
      }

      if (!isNew) {
        console.log(`[paypal-webhook] Retrying unprocessed event ${eventId}`);
      }

      const resource = event.resource || {};

      switch (eventType) {
        case "BILLING.SUBSCRIPTION.ACTIVATED": {
          const payerId = resource.subscriber?.payer_id;
          if (payerId) {
            const customer = await storage.getPaypalCustomerByPayerId(payerId);
            if (customer) {
              await storage.updatePaypalCustomer(customer.id, {
                paypalSubscriptionId: resource.id,
                status: "active",
              });
              console.log(`[paypal-webhook] Subscription activated for payer ${payerId}`);
            }
          }
          break;
        }

        case "BILLING.SUBSCRIPTION.CANCELLED": {
          const subId = resource.id;
          const customers = await storage.listPaypalCustomers();
          const customer = customers.find(c => c.paypalSubscriptionId === subId);
          if (customer) {
            await storage.updatePaypalCustomer(customer.id, { status: "cancelled" });
            console.log(`[paypal-webhook] Subscription cancelled: ${subId}`);
          }
          break;
        }

        case "BILLING.SUBSCRIPTION.SUSPENDED": {
          const subId = resource.id;
          const customers = await storage.listPaypalCustomers();
          const customer = customers.find(c => c.paypalSubscriptionId === subId);
          if (customer) {
            await storage.updatePaypalCustomer(customer.id, { status: "suspended" });
            console.log(`[paypal-webhook] Subscription suspended: ${subId}`);
          }
          break;
        }

        case "PAYMENT.SALE.COMPLETED": {
          const billingAgreementIdSale = resource.billing_agreement_id;
          if (billingAgreementIdSale) {
            const customers = await storage.listPaypalCustomers();
            const customer = customers.find(c => c.paypalSubscriptionId === billingAgreementIdSale);
            if (customer) {
              await storage.updatePaypalCustomer(customer.id, { status: "active" });
              console.log(`[paypal-webhook] Payment completed and status confirmed for subscription ${billingAgreementIdSale}: $${resource.amount?.total || "unknown"} ${resource.amount?.currency || ""}`);
            } else {
              console.log(`[paypal-webhook] Payment completed but no matching customer for billing agreement ${billingAgreementIdSale}: $${resource.amount?.total || "unknown"} ${resource.amount?.currency || ""}`);
            }
          } else {
            console.log(`[paypal-webhook] Payment completed (no billing agreement): $${resource.amount?.total || "unknown"} ${resource.amount?.currency || ""}`);
          }
          break;
        }

        case "BILLING.SUBSCRIPTION.PAYMENT.FAILED": {
          const subId = resource.id;
          if (subId) {
            const customers = await storage.listPaypalCustomers();
            const customer = customers.find(c => c.paypalSubscriptionId === subId);
            if (customer) {
              await storage.updatePaypalCustomer(customer.id, { status: "payment_failed" });
              console.log(`[paypal-webhook] Subscription payment failed: ${subId}`);
            }
          }
          await storage.createAuditLog({
            sessionId: null,
            action: "payment_webhook_failure",
            details: {
              eventId,
              eventType,
              subscriptionId: subId || null,
              context: "PayPal subscription payment failed",
              timestamp: new Date().toISOString(),
            },
          });
          break;
        }

        case "PAYMENT.SALE.DENIED": {
          const billingAgreementId = resource.billing_agreement_id;
          if (billingAgreementId) {
            const customers = await storage.listPaypalCustomers();
            const customer = customers.find(c => c.paypalSubscriptionId === billingAgreementId);
            if (customer) {
              await storage.updatePaypalCustomer(customer.id, { status: "payment_failed" });
              console.log(`[paypal-webhook] Payment denied for subscription ${billingAgreementId}`);
            }
          }
          await storage.createAuditLog({
            sessionId: null,
            action: "payment_webhook_failure",
            details: {
              eventId,
              eventType,
              billingAgreementId: billingAgreementId || null,
              amount: resource.amount?.total || null,
              currency: resource.amount?.currency || null,
              context: "PayPal payment sale denied",
              timestamp: new Date().toISOString(),
            },
          });
          break;
        }

        default:
          console.log(`[paypal-webhook] Unhandled event type: ${eventType}`);
      }

      await storage.markPaypalWebhookEventProcessed(eventId);
      res.json({ received: true });
    } catch (err: any) {
      console.error("[paypal-webhook] Error processing webhook:", err.message);
      res.status(500).json({ message: "Webhook processing failed" });
    }
  });

  app.get("/api/admin/paypal/customers", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const customers = await storage.listPaypalCustomers();
      res.json(customers);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- API BILLING: Organizations ---
  app.get("/api/admin/billing/orgs", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const orgs = await storage.listBillingOrgs();
      res.json(orgs);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/paypal/customers", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { inviteCodeId, paypalPayerId, paypalSubscriptionId } = req.body;
      if (!inviteCodeId || !paypalPayerId) {
        return res.status(400).json({ message: "inviteCodeId and paypalPayerId are required" });
      }

      const existing = await storage.getPaypalCustomerByInviteCode(inviteCodeId);
      if (existing) {
        return res.status(409).json({ message: "This invite code is already linked to a PayPal customer" });
      }

      const customer = await storage.createPaypalCustomer({
        inviteCodeId,
        paypalPayerId,
        paypalSubscriptionId: paypalSubscriptionId || null,
      });

      await storage.createAuditLog({
        sessionId: null,
        action: "paypal_customer_linked",
        details: { inviteCodeId, paypalPayerId, paypalSubscriptionId, timestamp: new Date().toISOString() },
      });

      res.json(customer);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.delete("/api/admin/paypal/customers/:id", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ message: "Invalid ID" });
      }

      await storage.deletePaypalCustomer(id);

      await storage.createAuditLog({
        sessionId: null,
        action: "paypal_customer_unlinked",
        details: { paypalCustomerRecordId: id, timestamp: new Date().toISOString() },
      });

      res.json({ success: true });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/billing/orgs/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ message: "Invalid organization ID" });
      const org = await storage.getBillingOrg(id);
      if (!org) return res.status(404).json({ message: "Organization not found" });
      const rawKeys = await storage.listBillingApiKeys(org.id);
      const keys = rawKeys.map((k: any) => { const { keyHash, ...safe } = k; return safe; });
      const events = await storage.listBillingEvents(org.id, 50);
      const ledger = await storage.listCreditsLedger(org.id, 50);
      res.json({ org, keys, events, ledger });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/paypal/status", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    res.json({
      configured: isPaypalConfigured(),
      webhookIdConfigured: !!process.env.PAYPAL_WEBHOOK_ID,
    });
  });

  app.post("/api/admin/billing/orgs", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { name, slug, planName, contactEmail, notes } = req.body;
      if (!name?.trim() || !slug?.trim()) {
        return res.status(400).json({ message: "Name and slug are required" });
      }
      const org = await storage.createBillingOrg({
        name: name.trim(),
        slug: slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "-"),
        planName: planName || "free",
        contactEmail: contactEmail || null,
        notes: notes || null,
      });
      res.json(org);
    } catch (err: any) {
      if (err.message?.includes("unique") || err.message?.includes("duplicate")) {
        return res.status(409).json({ message: "An organization with this slug already exists" });
      }
      logApiError(req, err, "billing-orgs");
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.patch("/api/admin/billing/orgs/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (!Number.isFinite(id) || id < 1) {
        return res.status(400).json({ message: "Invalid org ID" });
      }
      const existing = await storage.getBillingOrg(id);
      if (!existing) return res.status(404).json({ message: "Organization not found" });
      const allowedFields = ["name", "planName", "contactEmail", "notes", "status"] as const;
      const updates: Record<string, any> = {};
      for (const field of allowedFields) {
        if (req.body[field] !== undefined) updates[field] = req.body[field];
      }
      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ message: "No valid fields to update" });
      }
      const org = await storage.updateBillingOrg(id, updates);
      res.json(org);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- API BILLING: API Keys ---
  function stripKeyHash(key: any) {
    const { keyHash, ...safe } = key;
    return safe;
  }

  app.get("/api/admin/billing/keys", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const orgIdRaw = req.query.orgId as string | undefined;
      const orgId = orgIdRaw ? parseInt(orgIdRaw) : undefined;
      if (orgIdRaw && (!Number.isFinite(orgId!) || orgId! < 1)) {
        return res.status(400).json({ message: "Invalid orgId" });
      }
      const keys = await storage.listBillingApiKeys(orgId);
      res.json(keys.map(stripKeyHash));
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/billing/keys", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { orgId, label, scopes } = req.body;
      if (!orgId || typeof orgId !== "number" || !Number.isFinite(orgId)) {
        return res.status(400).json({ message: "orgId is required and must be a number" });
      }
      const org = await storage.getBillingOrg(orgId);
      if (!org) return res.status(404).json({ message: "Organization not found" });
      const result = await storage.createBillingApiKey(orgId, label, scopes);
      res.json({ key: stripKeyHash(result.key), plaintext: result.plaintext });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/billing/keys/:id/revoke", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (!Number.isFinite(id) || id < 1) {
        return res.status(400).json({ message: "Invalid key ID" });
      }
      const key = await storage.revokeBillingApiKey(id);
      if (!key) return res.status(404).json({ message: "Key not found" });
      res.json(stripKeyHash(key));
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- API BILLING: Credits ---
  app.post("/api/admin/billing/orgs/:id/credits", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const orgId = parseInt(req.params.id);
      if (!Number.isFinite(orgId) || orgId < 1) {
        return res.status(400).json({ message: "Invalid org ID" });
      }
      const { amount, reason } = req.body;
      const parsedAmount = parseFloat(String(amount));
      if (!Number.isFinite(parsedAmount) || parsedAmount === 0) {
        return res.status(400).json({ message: "Amount must be a non-zero number" });
      }
      if (!reason?.trim()) {
        return res.status(400).json({ message: "Reason is required" });
      }
      const org = await storage.getBillingOrg(orgId);
      if (!org) return res.status(404).json({ message: "Organization not found" });
      const entry = await storage.addCredits(orgId, parsedAmount.toFixed(4), reason.trim());
      res.json(entry);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- API BILLING: Billing Events ---
  app.get("/api/admin/billing/events", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const orgId = req.query.orgId ? parseInt(req.query.orgId as string) : undefined;
      if (orgId !== undefined && !Number.isFinite(orgId)) return res.status(400).json({ message: "Invalid orgId" });
      const events = await storage.listBillingEvents(orgId, 200);
      res.json(events);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- API BILLING: Protocol Tiers / Pricing ---
  app.get("/api/admin/billing/tiers", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const tiers = await storage.listProtocolTiers();
      res.json(tiers);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/billing/tiers", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { slug, name, tierName, phaseRange, creditCost } = req.body;
      const resolvedSlug = slug?.trim() || tierName?.trim();
      const resolvedName = name?.trim() || tierName?.trim();
      if (!resolvedSlug || !phaseRange?.trim()) {
        return res.status(400).json({ message: "slug and phaseRange are required" });
      }
      const tier = await storage.upsertProtocolTier({
        slug: resolvedSlug,
        name: resolvedName || resolvedSlug,
        phaseRange: phaseRange.trim(),
        creditCost: parseInt(String(creditCost ?? "1"), 10) || 1,
      });
      res.json(tier);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/billing/credit-packs", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const packs = await storage.listCreditPacks();
      res.json(packs);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/billing/credit-packs", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { slug, name, credits, priceCents, isActive, displayOrder } = req.body;
      if (!slug?.trim() || !name?.trim() || !credits || !priceCents) {
        return res.status(400).json({ message: "slug, name, credits, and priceCents are required" });
      }
      const pack = await storage.upsertCreditPack({
        slug: slug.trim(),
        name: name.trim(),
        credits: parseInt(String(credits), 10),
        priceCents: parseInt(String(priceCents), 10),
        isActive: isActive ?? true,
        displayOrder: parseInt(String(displayOrder ?? "0"), 10),
      });
      res.json(pack);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.patch("/api/admin/billing/credit-packs/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) return res.status(400).json({ error: "Invalid ID" });
      const { name, credits, priceCents, isActive, displayOrder } = req.body;
      const updates: Record<string, unknown> = {};
      if (name !== undefined) updates.name = String(name).trim();
      if (credits !== undefined) updates.credits = parseInt(String(credits), 10);
      if (priceCents !== undefined) updates.priceCents = parseInt(String(priceCents), 10);
      if (isActive !== undefined) updates.isActive = Boolean(isActive);
      if (displayOrder !== undefined) updates.displayOrder = parseInt(String(displayOrder), 10);
      const pack = await storage.updateCreditPack(id, updates as any);
      res.json(pack);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.delete("/api/admin/billing/credit-packs/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      await storage.deleteCreditPack(id);
      res.json({ ok: true });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/billing/tier-costs", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const inputRate = parseFloat(await storage.getSetting("price_input_per_1m") || "2.50");
      const outputRate = parseFloat(await storage.getSetting("price_output_per_1m") || "10.00");

      const rows = await db.execute(sql`
        SELECT
          CASE
            WHEN al.details->>'phaseId' IS NOT NULL AND al.details->>'phaseId' LIKE 'phase_%' THEN
              CASE
                WHEN REPLACE(al.details->>'phaseId', 'phase_', '')::int BETWEEN 1 AND 5 THEN 'intake'
                WHEN REPLACE(al.details->>'phaseId', 'phase_', '')::int BETWEEN 6 AND 10 THEN 'analysis'
                WHEN REPLACE(al.details->>'phaseId', 'phase_', '')::int BETWEEN 11 AND 16 THEN 'synthesis'
                WHEN REPLACE(al.details->>'phaseId', 'phase_', '')::int BETWEEN 17 AND 21 THEN 'output'
                ELSE 'other'
              END
            ELSE 'other'
          END AS tier,
          COUNT(DISTINCT al.session_id) AS session_count,
          COALESCE(SUM((al.details->>'promptTokens')::int), 0) AS total_prompt_tokens,
          COALESCE(SUM((al.details->>'completionTokens')::int), 0) AS total_completion_tokens,
          COUNT(*) AS phase_count
        FROM audit_logs al
        WHERE al.action IN ('phase_passed', 'phase_failed')
          AND al.details->>'promptTokens' IS NOT NULL
        GROUP BY tier
        ORDER BY tier
      `);

      const tierCosts = (rows.rows as Record<string, unknown>[]).map(r => {
        const totalPrompt = Number(r.total_prompt_tokens);
        const totalCompletion = Number(r.total_completion_tokens);
        const sessionCount = Number(r.session_count);
        const phaseCount = Number(r.phase_count);
        const avgPromptPerParse = sessionCount > 0 ? totalPrompt / sessionCount : 0;
        const avgCompletionPerParse = sessionCount > 0 ? totalCompletion / sessionCount : 0;
        const avgCostPerParse = (avgPromptPerParse / 1_000_000) * inputRate + (avgCompletionPerParse / 1_000_000) * outputRate;
        return {
          tier: r.tier,
          sessionCount,
          phaseCount,
          totalPromptTokens: totalPrompt,
          totalCompletionTokens: totalCompletion,
          avgPromptPerParse: Math.round(avgPromptPerParse),
          avgCompletionPerParse: Math.round(avgCompletionPerParse),
          avgCostPerParse: Math.round(avgCostPerParse * 10000) / 10000,
        };
      });

      res.json({ tierCosts, inputRate, outputRate });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/public/auth-status", async (req, res) => {
    try {
      const token = getSessionToken(req);
      if (!token) {
        return res.json({ authenticated: false });
      }
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.json({ authenticated: false });
      }
      return res.json({ authenticated: true, sessionId: userSession.id });
    } catch (e) {
      console.warn("[routes] Auth check failed:", e);
      return res.json({ authenticated: false });
    }
  });

  app.get("/api/public/paypal-health", async (_req, res) => {
    try {
      const health = await checkPaypalHealth();
      res.json(health);
    } catch (err: any) {
      console.error("[PUBLIC] Error checking PayPal health:", err);
      res.json({ configured: false, apiReachable: false, webhookConfigured: false });
    }
  });

  app.get("/api/public/subscription-plans", async (_req, res) => {
    try {
      const plans = await storage.listSubscriptionPlans(true);
      res.json(plans);
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching subscription plans:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  async function activateSubscription(orgId: number, planSlug: string, paypalOrderId?: string): Promise<{ org: any; plan: any }> {
    const plan = await storage.getSubscriptionPlanBySlug(planSlug);
    if (!plan) throw new Error("Plan not found.");

    try {
      const updated = await db.transaction(async (tx) => {
        const [orgRow] = await tx.update(organizations).set({
          subscriptionPlanSlug: planSlug,
          termsAcceptedAt: new Date(),
          currentPeriodStart: new Date(),
          monthlyCreditsUsed: 0,
          overageChargesAccrued: "0",
          ...(paypalOrderId ? { paypalSubscriptionId: paypalOrderId } : {}),
        }).where(eq(organizations.id, orgId)).returning();

        await tx.insert(creditsLedger).values({
          orgId,
          amount: String(plan.monthlyCredits),
          type: "subscription_grant",
          description: `Monthly credit grant for ${plan.name} plan${paypalOrderId ? ` (PayPal: ${paypalOrderId})` : ""}`,
        });

        await tx.insert(auditLogs).values({
          sessionId: null,
          action: "subscription_activated",
          details: { orgId, planSlug, planName: plan.name, monthlyCredits: plan.monthlyCredits, monthlyPrice: plan.monthlyPrice, paypalOrderId: paypalOrderId || null },
        });

        return orgRow;
      });

      return { org: updated, plan };
    } catch (dbErr: any) {
      console.error(`[payment] DB transaction failed for subscription activation (orgId=${orgId}, plan=${planSlug}, paypal=${paypalOrderId}):`, dbErr.message);
      await storage.createAuditLog({
        sessionId: null,
        action: "payment_activation_failed",
        details: {
          orgId,
          planSlug,
          paypalOrderId: paypalOrderId || null,
          error: dbErr.message,
          context: "Database transaction failed after PayPal capture succeeded. Manual resolution required.",
          timestamp: new Date().toISOString(),
        },
      });
      throw new Error("Subscription activation failed. Your payment was received but the account upgrade could not be completed. Please contact support for assistance.");
    }
  }

  app.post("/api/public/accept-terms", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }
      await storage.createAuditLog({
        sessionId: null,
        action: "terms_accepted_public",
        details: { userSessionId: userSession.id, acceptedAt: new Date().toISOString() },
      });
      res.json({ success: true, acceptedAt: new Date().toISOString() });
    } catch (err: any) {
      console.error("[PUBLIC] Error accepting terms:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/public/terms-status", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }
      const orgs = await storage.listOrganizations();
      const existingOrg = orgs.find(o => o.userSessionId === userSession.id && o.termsAcceptedAt);
      if (existingOrg) {
        return res.json({ accepted: true, acceptedAt: existingOrg.termsAcceptedAt?.toISOString() || null });
      }
      const auditLogs = await storage.getAuditLogs();
      const termsLog = auditLogs.find(
        (log) => log.action === "terms_accepted_public" && log.details?.userSessionId === userSession.id
      );
      res.json({
        accepted: !!termsLog,
        acceptedAt: termsLog ? termsLog.details?.acceptedAt || termsLog.createdAt?.toISOString() : null,
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error checking terms status:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/public/subscribe", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }
      const schema = z.object({
        planSlug: z.string().min(1),
        contactEmail: z.string().email().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request.", details: parsed.error.flatten().fieldErrors });
      }
      const { planSlug, contactEmail } = parsed.data;

      const orgs = await storage.listOrganizations();
      const existingOrg = orgs.find(o => o.userSessionId === userSession.id);
      const priorTerms = existingOrg?.termsAcceptedAt;
      if (!priorTerms) {
        const auditLogs = await storage.getAuditLogs();
        const termsLog = auditLogs.find(
          (log) => log.action === "terms_accepted_public" && log.details?.userSessionId === userSession.id
        );
        if (!termsLog) {
          return res.status(400).json({ message: "You must accept the Terms of Agreement before subscribing. Please visit the Terms page first." });
        }
      }

      const plan = await storage.getSubscriptionPlanBySlug(planSlug);
      if (!plan || !plan.isActive) {
        return res.status(404).json({ message: "Plan not found or inactive." });
      }
      let org;
      if (existingOrg) {
        org = existingOrg;
      } else {
        const inviteCode = await storage.getInviteCodeById(userSession.inviteCodeId);
        const orgName = contactEmail || inviteCode?.code || `user-${userSession.id}`;
        org = await storage.createOrganization({
          name: orgName,
          contactEmail: contactEmail || `session-${userSession.id}@resonance.local`,
          userSessionId: userSession.id,
        });
      }
      if (isPaypalConfigured()) {
        const domain = process.env.REPLIT_DOMAINS?.split(",")[0] || process.env.REPLIT_DEV_DOMAIN || req.get("host") || "localhost:5000";
        const protocol = domain.includes("localhost") ? "http" : "https";
        const baseUrl = `${protocol}://${domain}`;
        const returnUrl = `${baseUrl}/pricing?paypal_return=true&plan=${planSlug}`;
        const cancelUrl = `${baseUrl}/pricing?paypal_cancel=true`;

        const order = await createOrder(plan.monthlyPrice, `Resonance Protocol - ${plan.name} Plan`, returnUrl, cancelUrl);
        if (!order) {
          await storage.createAuditLog({
            sessionId: null,
            action: "payment_order_creation_failed",
            details: { orgId: org.id, planSlug, planName: plan.name, context: "subscribe: PayPal order creation returned null", timestamp: new Date().toISOString() },
          });
          logApiError(req, "PayPal order creation returned null", "paypal");
          return res.status(500).json({ message: "Failed to create PayPal order." });
        }
        pendingOrders.set(order.id, {
          tier: planSlug,
          credits: plan.monthlyCredits,
          price: plan.monthlyPrice,
          inviteCodeId: userSession.inviteCodeId,
          createdAt: Date.now(),
          isSubscription: true,
          orgId: org.id,
          planSlug,
        });
        return res.json({ orderId: order.id, approvalUrl: order.approvalUrl, orgId: org.id, planSlug, planName: plan.name, monthlyPrice: plan.monthlyPrice, requiresApproval: true });
      }
      const result = await activateSubscription(org.id, planSlug);
      res.json({ success: true, orgId: org.id, ...result });
    } catch (err: any) {
      console.error("POST /api/public/subscribe error:", err);
      res.status(500).json({ message: err.message?.includes("account upgrade") ? err.message : "Internal server error." });
    }
  });

  app.post("/api/public/subscribe/capture", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }
      const schema = z.object({ orderId: z.string().min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request." });
      }
      const pending = pendingOrders.get(parsed.data.orderId);
      if (!pending || !pending.isSubscription || !pending.planSlug || !pending.orgId) {
        return res.status(400).json({ message: "Unknown or expired subscription order." });
      }
      if (pending.inviteCodeId !== userSession.inviteCodeId) {
        return res.status(403).json({ message: "Order does not belong to this session." });
      }
      const captured = await captureOrder(parsed.data.orderId);
      if (!captured || captured.status !== "COMPLETED") {
        await storage.createAuditLog({
          sessionId: null,
          action: "payment_capture_failed",
          details: {
            orderId: parsed.data.orderId,
            orgId: pending.orgId,
            planSlug: pending.planSlug,
            captureStatus: captured?.status || "null_response",
            context: "subscribe/capture: PayPal capture did not return COMPLETED",
            timestamp: new Date().toISOString(),
          },
        });
        return res.status(400).json({ message: "Payment could not be captured." });
      }
      const amountCheck = validateCapturedAmount(captured, pending.price);
      if (!amountCheck.valid) {
        await storage.createAuditLog({
          sessionId: null,
          action: "payment_amount_mismatch",
          details: {
            orderId: parsed.data.orderId,
            orgId: pending.orgId,
            planSlug: pending.planSlug,
            expectedPrice: pending.price,
            reason: amountCheck.reason,
            context: "subscribe/capture: Captured amount does not match expected subscription price",
            timestamp: new Date().toISOString(),
          },
        });
        pendingOrders.delete(parsed.data.orderId);
        return res.status(400).json({ message: "Payment amount verification failed. Please contact support." });
      }
      pendingOrders.delete(parsed.data.orderId);
      const result = await activateSubscription(pending.orgId, pending.planSlug, parsed.data.orderId);
      res.json({ success: true, orgId: pending.orgId, ...result });
    } catch (err: any) {
      console.error("POST /api/public/subscribe/capture error:", err);
      res.status(500).json({ message: err.message?.includes("account upgrade") ? err.message : "Internal server error." });
    }
  });

  app.get("/api/public/my-subscription", async (req, res) => {
    try {
      if (!(await requireSessionToken(req, res))) return;
      const token = getSessionToken(req) as string;
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) {
        return res.status(401).json({ message: "Invalid session." });
      }
      const orgs = await storage.listOrganizations();
      const myOrg = orgs.find(o => o.userSessionId === userSession.id && o.subscriptionPlanSlug);
      if (!myOrg) {
        return res.json({ subscribed: false });
      }
      const status = await storage.getOrganizationSubscriptionStatus(myOrg.id);
      if (!status) {
        return res.json({ subscribed: false });
      }
      return res.json({ subscribed: true, ...status });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching subscription:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/billing/subscribe", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const schema = z.object({
        orgId: z.number().int().positive(),
        planSlug: z.string().min(1),
        acceptTerms: z.literal(true, { errorMap: () => ({ message: "You must accept the Terms of Agreement." }) }),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request.", details: parsed.error.flatten().fieldErrors });
      }
      const { orgId, planSlug } = parsed.data;
      const plan = await storage.getSubscriptionPlanBySlug(planSlug);
      if (!plan || !plan.isActive) {
        return res.status(404).json({ message: "Plan not found or inactive." });
      }
      const org = await storage.getOrganization(orgId);
      if (!org) {
        return res.status(404).json({ message: "Organization not found." });
      }
      if (isPaypalConfigured()) {
        const domain = process.env.REPLIT_DOMAINS?.split(",")[0] || process.env.REPLIT_DEV_DOMAIN || req.get("host") || "localhost:5000";
        const protocol = domain.includes("localhost") ? "http" : "https";
        const baseUrl = `${protocol}://${domain}`;
        const returnUrl = `${baseUrl}/billing?paypal_return=true&plan=${planSlug}`;
        const cancelUrl = `${baseUrl}/billing?paypal_cancel=true`;

        const order = await createOrder(plan.monthlyPrice, `Resonance Protocol - ${plan.name} Plan`, returnUrl, cancelUrl);
        if (!order) {
          await storage.createAuditLog({
            sessionId: null,
            action: "payment_order_creation_failed",
            details: { orgId, planSlug, planName: plan.name, context: "admin-subscribe: PayPal order creation returned null", timestamp: new Date().toISOString() },
          });
          logApiError(req, "PayPal order creation returned null", "paypal");
          return res.status(500).json({ message: "Failed to create PayPal order." });
        }
        if (!order.approvalUrl) {
          await storage.createAuditLog({
            sessionId: null,
            action: "payment_order_creation_failed",
            details: { orgId, planSlug, planName: plan.name, orderId: order.id, context: "admin-subscribe: PayPal order created but no approval URL returned", timestamp: new Date().toISOString() },
          });
          logApiError(req, `PayPal order ${order.id} created but approval URL missing`, "paypal");
          return res.status(500).json({ message: "PayPal order created but approval URL missing. Please try again." });
        }
        pendingOrders.set(order.id, {
          tier: planSlug,
          credits: plan.monthlyCredits,
          price: plan.monthlyPrice,
          inviteCodeId: 0,
          createdAt: Date.now(),
          isSubscription: true,
          orgId,
          planSlug,
        });
        return res.json({ orderId: order.id, approvalUrl: order.approvalUrl, planSlug, planName: plan.name, monthlyPrice: plan.monthlyPrice, requiresApproval: true });
      }
      const result = await activateSubscription(orgId, planSlug);
      res.json({ success: true, ...result });
    } catch (err: any) {
      console.error("POST /api/billing/subscribe error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/billing/subscribe/capture", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const schema = z.object({ orderId: z.string().min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request." });
      }
      const pending = pendingOrders.get(parsed.data.orderId);
      if (!pending || !pending.isSubscription || !pending.planSlug || !pending.orgId) {
        return res.status(400).json({ message: "Unknown or expired subscription order." });
      }
      const captured = await captureOrder(parsed.data.orderId);
      if (!captured || captured.status !== "COMPLETED") {
        await storage.createAuditLog({
          sessionId: null,
          action: "payment_capture_failed",
          details: { orderId: parsed.data.orderId, orgId: pending.orgId, planSlug: pending.planSlug, captureStatus: captured?.status || "null", context: "admin-subscribe-capture", timestamp: new Date().toISOString() },
        });
        return res.status(400).json({ message: "Payment could not be captured." });
      }
      const amountCheck = validateCapturedAmount(captured, pending.price, "USD");
      if (!amountCheck.valid) {
        await storage.createAuditLog({
          sessionId: null,
          action: "payment_amount_mismatch",
          details: { orderId: parsed.data.orderId, orgId: pending.orgId, planSlug: pending.planSlug, expectedAmount: pending.price, capturedPurchaseUnits: captured.purchase_units, reason: amountCheck.reason, context: "admin-subscribe-capture", timestamp: new Date().toISOString() },
        });
        pendingOrders.delete(parsed.data.orderId);
        return res.status(400).json({ message: "Payment amount does not match the expected plan price." });
      }
      pendingOrders.delete(parsed.data.orderId);
      const result = await activateSubscription(pending.orgId, pending.planSlug, parsed.data.orderId);
      res.json({ success: true, ...result });
    } catch (err: any) {
      console.error("POST /api/billing/subscribe/capture error:", err);
      res.status(500).json({ message: err.message?.includes("account upgrade") ? err.message : "Internal server error." });
    }
  });

  app.post("/api/billing/accept-terms", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const schema = z.object({ orgId: z.number().int().positive() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request." });
      }
      const org = await storage.getOrganization(parsed.data.orgId);
      if (!org) {
        return res.status(404).json({ message: "Organization not found." });
      }
      const updated = await storage.updateOrganizationSubscription(parsed.data.orgId, {
        termsAcceptedAt: new Date(),
      });
      await storage.createAuditLog({
        sessionId: null,
        action: "terms_accepted",
        details: { orgId: parsed.data.orgId, acceptedAt: new Date().toISOString() },
      });
      res.json({ success: true, org: updated });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/billing/subscription-status/:orgId", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const orgId = parseInt(String(req.params.orgId), 10);
      if (isNaN(orgId)) return res.status(400).json({ message: "Invalid org ID." });
      const status = await storage.getOrganizationSubscriptionStatus(orgId);
      if (!status) return res.status(404).json({ message: "Organization not found." });
      res.json(status);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/billing/org-subscriptions", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const orgs = await storage.listOrganizations();
      const withPlans = await Promise.all(
        orgs
          .filter((o: any) => o.subscriptionPlanSlug)
          .map(async (o: any) => {
            const plan = await storage.getSubscriptionPlanBySlug(o.subscriptionPlanSlug!);
            const balance = await storage.getApiCreditsBalance(o.id);
            return {
              orgId: o.id,
              orgName: o.name,
              planSlug: o.subscriptionPlanSlug,
              planName: plan?.name || o.subscriptionPlanSlug,
              creditsBalance: balance,
              monthlyCreditsUsed: o.monthlyCreditsUsed,
              monthlyCreditsAllowed: plan?.monthlyCredits || 0,
              overageChargesAccrued: o.overageChargesAccrued,
              termsAccepted: !!o.termsAcceptedAt,
              currentPeriodStart: o.currentPeriodStart,
            };
          })
      );
      res.json(withPlans);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/billing/subscription-plans", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const plans = await storage.listSubscriptionPlans();
      res.json(plans);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  const createPlanSchema = z.object({
    name: z.string().min(1).max(100),
    slug: z.string().min(1).max(50).regex(/^[a-z0-9-]+$/),
    monthlyCredits: z.number().int().min(0).default(5),
    allowedTiers: z.array(z.enum(["lite", "standard", "full", "verification"])).default(["lite", "standard"]),
    rateLimitPerMinute: z.number().int().min(1).max(1000).default(5),
    maxConcurrency: z.number().int().min(1).max(100).default(1),
    overageRate: z.string().regex(/^\d+(\.\d+)?$/).default("1.0000"),
    monthlyPrice: z.string().regex(/^\d+(\.\d+)?$/).default("0.00"),
    description: z.string().max(500).nullable().default(null),
    features: z.array(z.string()).default([]),
    isActive: z.boolean().default(true),
    displayOrder: z.number().int().min(0).default(0),
  });

  const updatePlanSchema = createPlanSchema.omit({ slug: true }).partial();

  app.post("/api/admin/billing/subscription-plans", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const parsed = createPlanSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Validation failed.", details: parsed.error.flatten().fieldErrors });
      }
      const plan = await storage.createSubscriptionPlan(parsed.data);
      res.status(201).json(plan);
    } catch (err: any) {
      logApiError(req, err, "billing-plans");
      if (err.code === "23505") return res.status(409).json({ message: "A plan with that slug already exists." });
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.patch("/api/admin/billing/subscription-plans/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(String(req.params.id), 10);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid plan ID." });
      const existing = await storage.getSubscriptionPlan(id);
      if (!existing) return res.status(404).json({ message: "Plan not found." });
      const parsed = updatePlanSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Validation failed.", details: parsed.error.flatten().fieldErrors });
      }
      const updated = await storage.updateSubscriptionPlan(id, parsed.data);
      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- CROSS-RUN PATTERN REGISTRY ---
  app.get("/api/admin/cross-run-patterns", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const filters: { status?: string; type?: string; runId?: number } = {};
      if (req.query.status) filters.status = String(req.query.status);
      if (req.query.type) filters.type = String(req.query.type);
      if (req.query.runId) filters.runId = Number(req.query.runId);
      const patterns = await storage.getCrossRunPatterns(filters);
      res.json(patterns);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/cross-run-patterns/summary", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const summary = await storage.getCrossRunPatternSummary();
      res.json(summary);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/cross-run-patterns/:id", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const pattern = await storage.getCrossRunPattern(Number(req.params.id));
      if (!pattern) return res.status(404).json({ message: "Pattern not found" });
      res.json(pattern);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.patch("/api/admin/cross-run-patterns/:id", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const id = Number(req.params.id);
      const existing = await storage.getCrossRunPattern(id);
      if (!existing) return res.status(404).json({ message: "Pattern not found" });

      const validStatuses = ["candidate_pattern", "recurring_pattern", "canon_grade_motif", "unstable_pattern", "deprecated_pattern"];
      const updates: Partial<Pick<CrossRunPattern, "canonizationStatus" | "suggestedCanonName" | "notes">> = {};

      if (req.body.canonizationStatus !== undefined) {
        if (!validStatuses.includes(req.body.canonizationStatus)) {
          return res.status(400).json({ message: `Invalid status. Must be one of: ${validStatuses.join(", ")}` });
        }
        updates.canonizationStatus = req.body.canonizationStatus as string;
      }
      if (req.body.suggestedCanonName !== undefined) {
        if (typeof req.body.suggestedCanonName !== "string" || req.body.suggestedCanonName.length > 200) {
          return res.status(400).json({ message: "suggestedCanonName must be a string under 200 characters" });
        }
        updates.suggestedCanonName = (req.body.suggestedCanonName as string) || null;
      }
      if (req.body.notes !== undefined) {
        if (typeof req.body.notes !== "string" || req.body.notes.length > 2000) {
          return res.status(400).json({ message: "notes must be a string under 2000 characters" });
        }
        updates.notes = (req.body.notes as string) || null;
      }

      if (Object.keys(updates).length === 0) return res.status(400).json({ message: "No valid fields to update" });

      const updated = await storage.updateCrossRunPattern(id, updates);
      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/:id/cross-run-notes", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });
      if (session.status !== "completed") return res.status(400).json({ message: "Cross-run notes are only available for completed sessions" });

      const patterns = await storage.getCrossRunPatternsBySession(sessionId);
      const matched = patterns.filter(p => p.patternType === "symbol_cluster");
      const driftPatterns = patterns.filter(p => p.patternType === "drift_detection");
      const canonRecommendations = matched.filter(p => p.canonizationStatus === "canon_grade_motif");
      const emerging = matched.filter(p => p.canonizationStatus === "candidate_pattern");
      const recurring = matched.filter(p => p.canonizationStatus === "recurring_pattern");

      res.json({
        sessionId,
        matchedPatterns: matched,
        emergingPatterns: emerging,
        recurringMotifs: recurring,
        canonizationRecommendations: canonRecommendations,
        driftWarnings: driftPatterns,
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/sessions/:id/run-pattern-scan", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });
      if (session.status !== "completed") return res.status(400).json({ message: "Only completed sessions can be scanned" });

      const { runCrossRunPatternDetection } = await import("./lib/runtime/cross-run-pattern-engine");
      await runCrossRunPatternDetection(sessionId);
      const patterns = await storage.getCrossRunPatternsBySession(sessionId);
      res.json({ message: "Pattern scan complete", patternsFound: patterns.length });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/analysis/backfill", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const allSessions = await storage.getSessions();
      const completedSessions = allSessions.filter((s: any) => s.status === "completed");

      const existingAuditLogs = await storage.getAuditLogs();
      const allEngines = ["emergence_detection", "cross_run_pattern_detection", "resonance_pattern_extraction"];
      const sessionEngineMap = new Map<number, Set<string>>();
      for (const log of existingAuditLogs) {
        const details = log.details as Record<string, unknown> | null;
        if (log.action === "analysis_pipeline_completed" && log.sessionId && details?.engine) {
          if (!sessionEngineMap.has(log.sessionId)) sessionEngineMap.set(log.sessionId, new Set());
          sessionEngineMap.get(log.sessionId)!.add(details.engine as string);
        }
      }

      const needsWork = completedSessions.filter((s: any) => {
        const done = sessionEngineMap.get(s.id);
        return !done || allEngines.some(e => !done.has(e));
      });
      const limit = Math.min(needsWork.length, Number(req.body?.limit) || 200);
      const toProcess = needsWork.slice(0, limit);

      let processed = 0;
      let errors = 0;
      const results: { sessionId: number; status: string; enginesRun: string[]; enginesFailed: string[] }[] = [];

      const allEFs = await storage.getEmergentFunctions().catch(err => { console.error(`[SPINE] Failed to get emergent functions:`, err); return []; });
      const efSessionIds = new Set<number>();
      for (const ef of allEFs) {
        if (!ef.isSeed) {
          if (ef.firstSeenSessionId) efSessionIds.add(ef.firstSeenSessionId);
          if (ef.lastSeenSessionId) efSessionIds.add(ef.lastSeenSessionId);
          for (const sid of (ef.seenInSessionIds || [])) efSessionIds.add(sid);
        }
      }

      const allResonance = await storage.getResonancePatterns().catch(err => { console.error(`[SPINE] Failed to get resonance patterns:`, err); return []; });
      const resonanceSessionIds = new Set<number>();
      for (const rp of allResonance) {
        for (const sid of (rp.sessionIds || [])) resonanceSessionIds.add(sid);
      }

      const allCrossRun = await storage.getCrossRunPatterns().catch(err => { console.error(`[SPINE] Failed to get cross-run patterns:`, err); return []; });
      const crossRunSessionIds = new Set<number>();
      for (const crp of allCrossRun) {
        for (const rid of (crp.matchedRunIds || [])) crossRunSessionIds.add(rid);
      }

      for (const session of toProcess) {
        const doneEngines = sessionEngineMap.get(session.id) || new Set<string>();
        if (efSessionIds.has(session.id)) doneEngines.add("emergence_detection");
        if (crossRunSessionIds.has(session.id)) doneEngines.add("cross_run_pattern_detection");
        if (resonanceSessionIds.has(session.id)) doneEngines.add("resonance_pattern_extraction");
        const enginesRun: string[] = [];
        const enginesFailed: string[] = [];

        if (!doneEngines.has("emergence_detection")) {
          try {
            const { runEmergenceDetection } = await import("./lib/runtime/emergence-detector");
            await runEmergenceDetection(session.id);
            await storage.createAuditLog({ sessionId: session.id, action: "analysis_pipeline_completed", details: { engine: "emergence_detection", trigger: "backfill" } });
            enginesRun.push("emergence_detection");
          } catch (err: any) {
            console.error(`[BACKFILL] Emergence detection error for session ${session.id}:`, err?.message);
            enginesFailed.push("emergence_detection");
          }
        }
        if (!doneEngines.has("cross_run_pattern_detection")) {
          try {
            const { runCrossRunPatternDetection } = await import("./lib/runtime/cross-run-pattern-engine");
            await runCrossRunPatternDetection(session.id);
            await storage.createAuditLog({ sessionId: session.id, action: "analysis_pipeline_completed", details: { engine: "cross_run_pattern_detection", trigger: "backfill" } });
            enginesRun.push("cross_run_pattern_detection");
          } catch (err: any) {
            console.error(`[BACKFILL] Cross-run pattern detection error for session ${session.id}:`, err?.message);
            enginesFailed.push("cross_run_pattern_detection");
          }
        }
        if (!doneEngines.has("resonance_pattern_extraction")) {
          try {
            const { postRunPatternExtraction } = await import("./lib/runtime/resonance-pattern-registry");
            await postRunPatternExtraction(session.id);
            await storage.createAuditLog({ sessionId: session.id, action: "analysis_pipeline_completed", details: { engine: "resonance_pattern_extraction", trigger: "backfill" } });
            enginesRun.push("resonance_pattern_extraction");
          } catch (err: any) {
            console.error(`[BACKFILL] Resonance pattern extraction error for session ${session.id}:`, err?.message);
            enginesFailed.push("resonance_pattern_extraction");
          }
        }

        processed++;
        if (enginesFailed.length > 0) errors++;
        results.push({ sessionId: session.id, status: enginesFailed.length > 0 ? "partial" : "complete", enginesRun, enginesFailed });
      }

      await storage.createAuditLog({
        sessionId: null,
        action: "analysis_backfill_completed",
        details: {
          totalCompleted: completedSessions.length,
          sessionsNeedingWork: needsWork.length,
          processed,
          errors,
        },
      });

      res.json({
        message: "Backfill complete",
        totalCompleted: completedSessions.length,
        sessionsNeedingWork: needsWork.length,
        processed,
        errors,
        results,
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // ── Behavioral Feedback Integration Layer Routes ─────────────────────────

  app.post("/api/admin/sessions/:id/behavioral-events", requireAdminToken, async (req, res) => {
    try {
      const sessionId = parseInt(req.params.id);
      const { events } = req.body;
      if (!Array.isArray(events) || events.length === 0) {
        return res.status(400).json({ message: "events array required" });
      }
      const insertData = events.slice(0, 100).map((e: any) => ({
        sessionId,
        signalType: String(e.signalType || ""),
        signalValue: e.signalValue != null ? String(e.signalValue) : undefined,
        elementId: e.elementId || undefined,
        metadata: e.metadata || undefined,
      }));
      const created = await storage.createBehavioralEvents(insertData);
      res.json({ count: created.length });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/:id/behavioral-events", requireAdminToken, async (req, res) => {
    try {
      const sessionId = parseInt(req.params.id);
      const events = await storage.getBehavioralEventsBySession(sessionId);
      res.json(events);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/:id/behavioral-resonance", requireAdminToken, async (req, res) => {
    try {
      const sessionId = parseInt(req.params.id);
      const score = await storage.getBehavioralResonanceScore(sessionId);
      const citations = await storage.getResearchCitationsBySession(sessionId);
      const events = await storage.getBehavioralEventsBySession(sessionId);
      res.json({ score: score || null, citations, eventCount: events.length });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/sessions/:id/run-phase-15b", requireAdminToken, async (req, res) => {
    try {
      const sessionId = parseInt(req.params.id);
      const symbolExtractions = await storage.getSymbolExtractionsBySession(sessionId);
      const symbols = symbolExtractions.flatMap(se => se.symbols).slice(0, 20);
      const auditLogs = await storage.getAuditLogs(sessionId);
      const phase3Log = auditLogs.find(l => l.action === "phase_passed" && l.details?.phaseId === "phase_3");
      const toneCodes: string[] = [];
      const archetypes: string[] = [];
      if (phase3Log?.output) {
        const toneKeywords = ["ironic", "defiant", "nostalgic", "reverent", "satirical", "sincere", "melancholic", "triumphant", "rebellious", "contemplative", "provocative", "tender"];
        for (const kw of toneKeywords) {
          if (phase3Log.output.toLowerCase().includes(kw)) toneCodes.push(kw);
        }
      }
      const phase6Log = auditLogs.find(l => l.action === "phase_passed" && l.details?.phaseId === "phase_6");
      if (phase6Log?.output) {
        const archetypeKeywords = ["Witness", "Vessel", "Architect", "Warrior", "Sage", "Rebel", "Shadow", "Creator", "Explorer", "Hero"];
        for (const kw of archetypeKeywords) {
          if (phase6Log.output.includes(kw)) archetypes.push(kw);
        }
      }
      const { executePhase15B } = await import("./lib/runtime/executors/phase-15b-executor");
      const result = await executePhase15B({ sessionId, symbolStack: symbols, toneCodes, archetypes });
      res.json(result);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/:id/evidence-credibility", requireAdminToken, async (req, res) => {
    try {
      const sessionId = parseInt(req.params.id);
      const report = await storage.getEvidenceCredibilityReport(sessionId);

      const decisionsMap = new Map(report.decisions.map(d => [d.evidenceItemId, d]));

      const transformedItems = report.items.map(item => {
        const decision = decisionsMap.get(item.id);
        return {
          id: item.id,
          sessionId: item.sessionId,
          sourceType: item.sourceType,
          evidenceType: item.evidenceType,
          rawContent: item.rawText,
          baseCredibilityScore: item.baseCredibilityScore || "0",
          evidentiaryStrength: item.evidentiaryStrength || "0",
          reasoningWeight: item.reasoningWeight || "0",
          decisionClass: decision ? decision.decisionClass : 0,
          decisionLabel: decision ? decision.decisionLabel : "unknown",
          memoryStatus: item.memoryStatus,
          eliminationEligible: item.eliminationPrivilege,
          promptInjectionDetected: (item.explanatoryNotes || "").toLowerCase().includes("injection"),
          sourceClassPrior: item.sourceDefaultPrior,
        };
      });

      const transformedClaims = report.claims.map(c => {
        const parentItem = report.items.find(i => i.id === c.evidenceItemId);
        const broadTerms = parentItem?.explanatoryNotes?.match(/Broad terms operationalized:\s*(.+?)(?:\s*\||$)/i);
        return {
          id: c.id,
          evidenceItemId: c.evidenceItemId,
          claimText: c.claimText,
          claimType: c.claimCategory,
          claimScope: c.claimScope || null,
          temporalScope: c.temporalScope || null,
          measurementType: c.measurementType || null,
          normalizedText: c.normalizedText || c.claimText,
          confidence: parentItem?.baseCredibilityScore || "0.50",
          broadTermsDetected: broadTerms ? broadTerms[1].split(",").map((t: string) => t.trim()) : [],
        };
      });

      const dimensionWeights: Record<string, number> = {
        traceability: 0.10, verification: 0.10, methodologicalQuality: 0.12,
        sampleAdequacy: 0.08, domainRelevance: 0.10, temporalRelevance: 0.06,
        independence: 0.08, internalConsistency: 0.08, crossEvidenceConsistency: 0.10,
        falsifiability: 0.06, constructPrecision: 0.07, manipulationRisk: 0.05,
      };
      const dimensionNames = Object.keys(dimensionWeights);
      const claimToItemMap = new Map(report.claims.map(c => [c.id, c.evidenceItemId]));
      let dimIdCounter = 1;
      const transformedDimensions = report.scores.flatMap(s => {
        const evidenceItemId = claimToItemMap.get(s.claimId) || 0;
        const scoreRecord: Record<string, string | null> = {
          traceability: s.traceability,
          verification: s.verification,
          methodologicalQuality: s.methodologicalQuality,
          sampleAdequacy: s.sampleAdequacy,
          domainRelevance: s.domainRelevance,
          temporalRelevance: s.temporalRelevance,
          independence: s.independence,
          internalConsistency: s.internalConsistency,
          crossEvidenceConsistency: s.crossEvidenceConsistency,
          falsifiability: s.falsifiability,
          constructPrecision: s.constructPrecision,
          manipulationRisk: s.manipulationRisk,
        };
        return dimensionNames.map(dim => ({
          id: dimIdCounter++,
          evidenceItemId,
          dimensionName: dim.replace(/([A-Z])/g, " $1").trim(),
          score: String(scoreRecord[dim] || "0"),
          weight: String(dimensionWeights[dim]),
          rationale: "",
        }));
      });

      const transformedConflicts = report.conflicts.map(c => ({
        id: c.id,
        sessionId: c.sessionId,
        claimIdA: c.claimIdA,
        claimIdB: c.claimIdB,
        itemAId: claimToItemMap.get(c.claimIdA) || c.claimIdA,
        itemBId: claimToItemMap.get(c.claimIdB) || c.claimIdB,
        conflictType: [
          c.scopeMismatch && "scope",
          c.measurementMismatch && "measurement",
          c.reliabilityAsymmetry && "reliability",
          c.independenceCheck && "independence",
          c.temporalSequenceCheck && "temporal",
        ].filter(Boolean).join(", ") || "general",
        resolution: c.conflictStatus,
        resolvedBy: "system",
      }));

      const avgCred = transformedItems.length > 0 ? transformedItems.reduce((s, i) => s + parseFloat(i.baseCredibilityScore), 0) / transformedItems.length : 0;
      const avgStr = transformedItems.length > 0 ? transformedItems.reduce((s, i) => s + parseFloat(i.evidentiaryStrength), 0) / transformedItems.length : 0;
      const avgWt = transformedItems.length > 0 ? transformedItems.reduce((s, i) => s + parseFloat(i.reasoningWeight), 0) / transformedItems.length : 0;

      const dcDist: Record<string, number> = {};
      for (const item of transformedItems) {
        const key = `class_${item.decisionClass}`;
        dcDist[key] = (dcDist[key] || 0) + 1;
      }

      res.json({
        sessionId,
        summary: {
          totalItems: transformedItems.length,
          totalClaims: transformedClaims.length,
          totalConflicts: transformedConflicts.length,
          avgCredibility: avgCred,
          avgStrength: avgStr,
          avgWeight: avgWt,
          memoryEligibleCount: transformedItems.filter(i => i.memoryStatus === "eligible").length,
          memoryIneligibleCount: transformedItems.filter(i => i.memoryStatus === "ineligible").length,
          eliminationEligibleCount: transformedItems.filter(i => i.eliminationEligible).length,
          decisionClassDistribution: dcDist,
        },
        items: transformedItems,
        claims: transformedClaims,
        dimensions: transformedDimensions,
        conflicts: transformedConflicts,
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/sessions/:id/run-phase-9b", requireAdminToken, async (req, res) => {
    try {
      const sessionId = parseInt(req.params.id);
      const { executePhase9B } = await import("./lib/runtime/executors/phase-9b-executor");
      const result = await executePhase9B({ sessionId });
      res.json(result);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/behavioral-resonance/summary", requireAdminToken, async (req, res) => {
    try {
      const summary = await storage.getBehavioralResonanceSummary();
      res.json(summary);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/behavioral-resonance/scores", requireAdminToken, async (req, res) => {
    try {
      const scores = await storage.getAllBehavioralResonanceScores();
      res.json(scores);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/behavioral-resonance/patterns", requireAdminToken, async (req, res) => {
    try {
      const emergentOnly = req.query.emergent === "true";
      const patterns = await storage.getBehavioralPatterns({ emergentOnly });
      res.json(patterns);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/behavioral-resonance/citations", requireAdminToken, async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const citations = await storage.getRecentResearchCitations(limit);
      res.json(citations);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/behavioral-resonance/correlations", requireAdminToken, async (req, res) => {
    try {
      const { getSymbolBehaviorCorrelations } = await import("./lib/intelligence/symbol-behavior-correlator");
      const correlations = await getSymbolBehaviorCorrelations();
      res.json(correlations);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/behavioral-resonance/feedback-loop-status", requireAdminToken, async (req, res) => {
    try {
      const sessions = await storage.getSessions();
      const completedSessions = sessions.filter(s => s.status === "completed" || s.status === "hardlocked" || s.status === "hardlocked_reviewable").slice(0, 50);
      const statuses = await Promise.all(completedSessions.map(async (session) => {
        const auditLogs = await storage.getAuditLogs(session.id);
        const phase15Completed = auditLogs.some(l => l.action === "phase_passed" && l.details?.phaseId === "phase_15");
        const phase15bExecuted = auditLogs.some(l => l.action === "phase_15b_completed");
        const phase15bRecomputed = auditLogs.some(l => l.action === "phase_15b_recomputed");
        const behavioralEvents = await storage.getBehavioralEventsBySession(session.id);
        const citations = await storage.getResearchCitationsBySession(session.id);
        const resonanceScore = await storage.getBehavioralResonanceScore(session.id);
        const resonanceScored = !!resonanceScore;
        let loopStage: string;
        if (!phase15Completed) {
          loopStage = "awaiting_phase15";
        } else if (phase15bRecomputed) {
          loopStage = "recomputing";
        } else if (resonanceScored) {
          loopStage = "complete";
        } else if (phase15bExecuted && citations.length > 0) {
          loopStage = "scoring";
        } else if (behavioralEvents.length === 0) {
          loopStage = "awaiting_behavior";
        } else if (citations.length === 0) {
          loopStage = "awaiting_research";
        } else {
          loopStage = "scoring";
        }
        const lastLog = auditLogs
          .filter(l => l.action.startsWith("phase_15b"))
          .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime())[0];
        return {
          sessionId: session.id,
          phase15Completed,
          phase15bExecuted,
          phase15bRecomputed,
          behavioralEventCount: behavioralEvents.length,
          researchCitationCount: citations.length,
          resonanceScored,
          loopStage,
          lastUpdated: lastLog?.createdAt || null,
        };
      }));
      const relevantStatuses = statuses.filter(s => s.phase15Completed || s.behavioralEventCount > 0);
      res.json(relevantStatuses);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // --- RESONANCE PATTERN REGISTRY ---
  app.get("/api/admin/resonance-patterns", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const filters: { status?: string; minConfidence?: number; minOccurrences?: number } = {};
      if (req.query.status) filters.status = String(req.query.status);
      if (req.query.minConfidence) filters.minConfidence = Number(req.query.minConfidence);
      if (req.query.minOccurrences) filters.minOccurrences = Number(req.query.minOccurrences);
      const patterns = await storage.getResonancePatterns(filters);
      res.json(patterns);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/resonance-patterns/summary", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { getResonancePatternSummary } = await import("./lib/runtime/resonance-pattern-registry");
      const summary = await getResonancePatternSummary();
      res.json(summary);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/resonance-patterns/emergent", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const emergent = await storage.getEmergentResonanceStructures();
      res.json(emergent);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/resonance-patterns/:id", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const pattern = await storage.getResonancePattern(Number(req.params.id));
      if (!pattern) return res.status(404).json({ message: "Pattern not found" });
      res.json(pattern);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/resonance-patterns/:id/evolution", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const logs = await storage.getPatternEvolutionLogs(Number(req.params.id));
      res.json(logs);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/pattern-evolution-logs", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 100;
      const logs = await storage.getAllPatternEvolutionLogs(limit);
      res.json(logs);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // ── ECPE (Evidence Credibility & Provenance Engine) Endpoints ──────────────

  app.post("/api/evidence/intake", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { intakeEvidence } = await import("./lib/runtime/ecpe/credibility-engine");
      const { sessionId, runId, sourceType, evidenceType, rawContent, sourceMetadata, claims } = req.body;
      if (!runId || !sourceType || !evidenceType || !rawContent) {
        return res.status(400).json({ message: "Missing required fields: runId, sourceType, evidenceType, rawContent" });
      }
      const evidence = await intakeEvidence({
        sessionId: sessionId ? Number(sessionId) : undefined,
        runId,
        sourceType,
        evidenceType,
        rawContent,
        sourceMetadata,
        claims,
      });
      res.status(201).json(evidence);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/evidence/score", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { scoreEvidence } = await import("./lib/runtime/ecpe/credibility-engine");
      const { evidenceId } = req.body;
      if (!evidenceId) {
        return res.status(400).json({ message: "Missing required field: evidenceId" });
      }
      const report = await scoreEvidence(Number(evidenceId));
      if (!report) {
        return res.status(404).json({ message: "Evidence not found or has no claims" });
      }
      res.json(report);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/evidence/evaluate", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { evaluateEvidence } = await import("./lib/runtime/ecpe/credibility-engine");
      const { evidenceId } = req.body;
      if (!evidenceId) {
        return res.status(400).json({ message: "Missing required field: evidenceId" });
      }
      const result = await evaluateEvidence(Number(evidenceId));
      res.json(result);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/memory/pattern/store", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { storePatternToMemory } = await import("./lib/runtime/ecpe/credibility-engine");
      const { claimId, patternSignature, storedBy } = req.body;
      if (!claimId || !patternSignature) {
        return res.status(400).json({ message: "Missing required fields: claimId, patternSignature" });
      }
      const result = await storePatternToMemory(Number(claimId), patternSignature, storedBy);
      if (!result.stored) {
        return res.status(422).json(result);
      }
      res.status(201).json(result);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/evidence", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 100;
      const evidence = await storage.listEvidenceObjects(limit);
      res.json(evidence);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/evidence/:id", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const evidence = await storage.getEvidenceObject(Number(req.params.id));
      if (!evidence) return res.status(404).json({ message: "Evidence not found" });
      const claims = await storage.getClaimsByEvidence(evidence.id);
      const claimsWithScores = await Promise.all(claims.map(async (claim) => {
        const credScore = await storage.getCredibilityScore(claim.id);
        const rWeight = await storage.getReasoningWeight(claim.id);
        return { ...claim, credibilityScore: credScore, reasoningWeight: rWeight };
      }));
      res.json({ evidence, claims: claimsWithScores });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/evidence/:id/quarantine", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { reason } = req.body;
      if (!reason) return res.status(400).json({ message: "Missing required field: reason" });
      const evidence = await storage.quarantineEvidence(Number(req.params.id), reason);
      res.json(evidence);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/evidence/:id/flag-adversarial", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const evidence = await storage.flagAdversarialEvidence(Number(req.params.id));
      res.json(evidence);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/evidence/claims/:claimId/override", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { score, reason, adminUser } = req.body;
      if (score === undefined || !reason) {
        return res.status(400).json({ message: "Missing required fields: score, reason" });
      }
      const result = await storage.overrideCredibilityScore(
        Number(req.params.claimId),
        { score: Number(score), reason, adminUser: adminUser || "admin" }
      );
      res.json(result);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/ecpe-memory/:id/remove", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { reason } = req.body;
      if (!reason) return res.status(400).json({ message: "Missing required field: reason" });
      await storage.removeCorruptedPattern(Number(req.params.id), reason);
      res.json({ success: true });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/ecpe-memory", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 100;
      const memory = await storage.listEcpePatternMemory(limit);
      res.json(memory);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/ecpe-contradictions", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 200;
      const allEvidence = await storage.listEvidenceObjects(limit);
      const nodes: Array<{ id: number; sourceType: string; credibility: number; claimCount: number }> = [];
      const edges: Array<{ from: number; to: number; type: "supports" | "contradicts"; scoreDelta: number }> = [];

      const evidenceScores = new Map<number, number>();

      for (const ev of allEvidence) {
        const claims = await storage.getClaimsByEvidence(ev.id);
        let avgCred = 0;
        for (const c of claims) {
          const cs = await storage.getCredibilityScore(c.id);
          if (cs) avgCred += cs.baseCredibilityScore;
        }
        avgCred = claims.length > 0 ? avgCred / claims.length : 0;
        evidenceScores.set(ev.id, avgCred);
        nodes.push({ id: ev.id, sourceType: ev.sourceType, credibility: avgCred, claimCount: claims.length });
      }

      for (let i = 0; i < allEvidence.length; i++) {
        for (let j = i + 1; j < allEvidence.length; j++) {
          if (allEvidence[i].sessionId && allEvidence[i].sessionId === allEvidence[j].sessionId) {
            const scoreA = evidenceScores.get(allEvidence[i].id) ?? 0;
            const scoreB = evidenceScores.get(allEvidence[j].id) ?? 0;
            const delta = Math.abs(scoreA - scoreB);
            if (delta > 0.50) {
              edges.push({ from: allEvidence[i].id, to: allEvidence[j].id, type: "contradicts", scoreDelta: delta });
            } else if (delta < 0.15 && scoreA > 0 && scoreB > 0) {
              edges.push({ from: allEvidence[i].id, to: allEvidence[j].id, type: "supports", scoreDelta: delta });
            }
          }
        }
      }

      res.json({ nodes, edges });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // ── ECRE: Evidence Conflict Resolution Engine ──────────────────────────────

  app.post("/api/admin/conflict/detect", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = Number(req.body.sessionId);
      const claimIdA = Number(req.body.claimIdA);
      const claimIdB = Number(req.body.claimIdB);
      if (isNaN(sessionId) || isNaN(claimIdA) || isNaN(claimIdB)) {
        return res.status(400).json({ message: "sessionId, claimIdA, and claimIdB must be valid numbers" });
      }
      const { detectConflictPair } = await import("./lib/runtime/ecre/conflict-engine");
      const result = await detectConflictPair(sessionId, claimIdA, claimIdB);
      res.json(result);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/conflict/resolve", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = Number(req.body.sessionId);
      const claimIdA = Number(req.body.claimIdA);
      const claimIdB = Number(req.body.claimIdB);
      if (isNaN(sessionId) || isNaN(claimIdA) || isNaN(claimIdB)) {
        return res.status(400).json({ message: "sessionId, claimIdA, and claimIdB must be valid numbers" });
      }
      const { resolveConflictPair } = await import("./lib/runtime/ecre/conflict-engine");
      const result = await resolveConflictPair(sessionId, claimIdA, claimIdB);
      res.json(result);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/conflict/batch-resolve", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = Number(req.body.sessionId);
      if (isNaN(sessionId)) {
        return res.status(400).json({ message: "sessionId must be a valid number" });
      }
      await storage.clearEcreDataBySession(sessionId);
      const { runConflictDetection } = await import("./lib/runtime/ecre/conflict-engine");
      const report = await runConflictDetection(sessionId);
      res.json(report);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/:id/conflict-report", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) {
        return res.status(400).json({ message: "Invalid session ID" });
      }
      const [conflicts, weightAdj, quarantined, patternSafety] = await Promise.all([
        storage.getConflictMatrix(sessionId),
        storage.getClaimWeightAdjustmentsBySession(sessionId),
        storage.getEvidenceQuarantineBySession(sessionId),
        storage.getPatternSafetyChecksBySession(sessionId),
      ]);
      res.json({ conflicts, weightAdjustments: weightAdj, quarantined, patternSafety });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  seedDatabase().catch(console.error);


  (async () => {
    try {
      const { pool } = await import("./db");
      await pool.query(`
        ALTER TABLE sessions ADD COLUMN IF NOT EXISTS adaptive_intelligence jsonb;
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS goal_validation_results (
          id SERIAL PRIMARY KEY,
          session_id INTEGER NOT NULL,
          original_goal TEXT NOT NULL,
          goal_classification TEXT NOT NULL DEFAULT 'VALID',
          issues_detected JSONB,
          refined_goal TEXT,
          mutation_type TEXT,
          mutation_reasoning TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
        );
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS adaptive_memory_entries (
          id SERIAL PRIMARY KEY,
          user_session_id INTEGER NOT NULL,
          pattern_type TEXT NOT NULL,
          description TEXT NOT NULL,
          triggering_conditions TEXT,
          resolution TEXT,
          confidence_score NUMERIC(5,3) NOT NULL DEFAULT '0.5',
          impact_weight NUMERIC(5,3) NOT NULL DEFAULT '0.5',
          decay_score NUMERIC(5,3) NOT NULL DEFAULT '1.0',
          recurrence_count INTEGER NOT NULL DEFAULT 1,
          source_session_id INTEGER,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
        );
      `);
      await pool.query(`
        ALTER TABLE adaptive_memory_entries ADD COLUMN IF NOT EXISTS recurrence_count INTEGER NOT NULL DEFAULT 1;
      `);
      console.log("[adaptive-intelligence] Schema migration check complete.");
    } catch (err) {
      console.error("[adaptive-intelligence] Schema migration failed:", err);
    }
  })();

  seedEfRegistry().catch(err => console.error("[EFDL] Seed init failed:", err));
  seedProtocolTiers().catch(err => console.error("[BILLING] Protocol tier seed failed:", err));
  seedSubscriptionPlans().catch(err => console.error("[BILLING] Subscription plan seed failed:", err));
  seedCreditPacks().catch(err => console.error("[BILLING] Credit pack seed failed:", err));

  (async () => {
    try {
      const { registerSystemEvolutionHook } = await import("./lib/runtime/system-evolution-hook");
      registerSystemEvolutionHook();
    } catch (e) {
      console.error("[SYSTEM-EVOLUTION] Failed to register system evolution hook:", e instanceof Error ? e.message : String(e));
    }
  })();

  // --- EXPLAIN IT: Session Explainer ---
  app.post("/api/admin/explain/session/:id", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = Number(req.params.id);
      if (!sessionId || isNaN(sessionId) || sessionId < 1) {
        return res.status(400).json({ message: "Invalid session ID." });
      }
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const phaseExecs = await storage.getPhaseExecutions(sessionId).catch(err => { console.error(`[SPINE] Failed to get phase executions:`, err); return []; });
      const auditLogs = await storage.getAuditLogs(sessionId, 100).catch(err => { console.error(`[SPINE] Failed to get audit logs:`, err); return []; });
      const emergentFns = await storage.getEmergentFunctions().catch(err => { console.error(`[SPINE] Failed to get emergent functions:`, err); return []; });
      const sessionEfs = emergentFns.filter((e: any) => e.firstSeenSessionId === sessionId || e.lastSeenSessionId === sessionId);

      const dataForAI = {
        sessionId: session.id,
        status: session.status,
        provider: session.provider,
        currentPhaseIndex: session.currentPhaseIndex,
        routeProfile: session.routeProfile,
        symbolStack: session.symbolStack,
        toneCode: session.toneCode,
        behavioralSignals: session.behavioralSignals,
        archetypePrediction: session.archetypePrediction,
        engagementScore: session.engagementScore,
        conversionScore: session.conversionScore,
        resonanceRating: session.resonanceRating,
        createdAt: session.createdAt,
        phaseExecutions: phaseExecs.map((p: any) => ({
          phaseId: p.phaseId,
          status: p.status,
          retries: p.retries,
          output: typeof p.output === "string" ? p.output.slice(0, 300) : p.output,
        })),
        auditLogSummary: auditLogs.slice(0, 30).map((l: any) => ({
          action: l.action,
          details: typeof l.details === "string" ? l.details.slice(0, 200) : JSON.stringify(l.details).slice(0, 200),
        })),
        emergentFunctions: sessionEfs.map((e: any) => ({
          efId: e.efId,
          detectionClass: e.detectionClass,
          registryBucket: e.registryBucket,
          behaviorSummary: e.behaviorSummary,
          emergenceConfidenceScore: e.emergenceConfidenceScore,
        })),
      };

      const prompt = `You are explaining a session from a creative AI analysis platform to someone with zero technical background. They built this app but don't know what all the internal jargon means.

Here is the raw session data (JSON):
${JSON.stringify(dataForAI, null, 2)}

Write a plain-English explanation covering:
1. What happened in this session: did it finish? Did anything go wrong?
2. What the protocol actually did step by step (translate phase names into normal language)
3. What the scores and signals mean in everyday terms (engagement score, resonance rating, behavioral signals, symbol stack, tone code, archetype prediction - explain each one that exists)
4. If there were any emergent functions detected, explain what those actually are in simple words
5. Whether this session looks healthy or has any issues worth knowing about

Write like you're a friend explaining it over coffee. Keep it casual, clear, and helpful. No bullet points or headers, just flowing, readable paragraphs. If a data point is missing or null, skip it. Don't mention JSON or data structures.`;

      const result = await callModel({
        provider: "openai",
        model: "gpt-4o",
        messages: [
          { role: "system", content: "You explain technical AI system data in plain, friendly English. No jargon. No markdown formatting." },
          { role: "user", content: prompt },
        ],
        maxTokens: 1500,
        skipInspection: false,
      });

      res.json({ explanation: result.output });
    } catch (err: any) {
      console.error("[explain] Session explanation error:", err);
      res.status(500).json({ message: "Failed to generate session explanation. Please try again." });
    }
  });

  // --- EXPLAIN IT: System Overview ---
  app.post("/api/admin/explain/system", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const allSessions = await storage.getSessions();
      const recentSessions = [...allSessions]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 20);

      const statusCounts: Record<string, number> = {};
      for (const s of allSessions) {
        statusCounts[s.status] = (statusCounts[s.status] || 0) + 1;
      }

      const emergentFns = await storage.getEmergentFunctions().catch(err => { console.error(`[SPINE] Failed to get emergent functions:`, err); return []; });
      const crossRunPatterns = await storage.getCrossRunPatterns().catch(err => { console.error(`[SPINE] Failed to get cross-run patterns:`, err); return []; });
      const recentLogs = await storage.getAuditLogs(undefined, 50).catch(err => { console.error(`[SPINE] Failed to get recent audit logs:`, err); return []; });

      const dataForAI = {
        totalSessions: allSessions.length,
        statusBreakdown: statusCounts,
        recentSessions: recentSessions.map((s: any) => ({
          id: s.id,
          status: s.status,
          provider: s.provider,
          routeProfile: s.routeProfile,
          createdAt: s.createdAt,
          engagementScore: s.engagementScore,
          resonanceRating: s.resonanceRating,
        })),
        emergentFunctions: emergentFns.slice(0, 15).map((e: any) => ({
          efId: e.efId,
          detectionClass: e.detectionClass,
          registryBucket: e.registryBucket,
          approvalStatus: e.approvalStatus,
          behaviorSummary: e.behaviorSummary,
          emergenceConfidenceScore: e.emergenceConfidenceScore,
        })),
        crossRunPatterns: crossRunPatterns.slice(0, 10).map((p: any) => ({
          patternType: p.patternType,
          status: p.status,
          description: p.description,
          sessionCount: p.sessionCount,
        })),
        recentAuditActions: recentLogs.slice(0, 20).map((l: any) => l.action),
      };

      const prompt = `You are explaining the overall state of a creative AI analysis platform to its non-technical founder. They built this system but don't fully understand the internal terminology.

Here is the current system data (JSON):
${JSON.stringify(dataForAI, null, 2)}

Write a plain-English "big picture" summary covering:
1. How many sessions have run and what the overall success rate looks like
2. What patterns or themes keep showing up across sessions (translate cross-run patterns and emergent functions into plain language)
3. Whether the system looks healthy: are sessions completing normally? Are there failures or hardlocks to worry about?
4. What the Intelligence Hub findings actually mean - emergence detection, behavioral patterns, cross-run registry entries - all in normal words
5. Any trends worth paying attention to

Write like you're a trusted advisor giving a friendly status update. Keep it conversational, clear, and actionable. No bullet points or headers, just flowing paragraphs. If something looks fine, say so briefly. If something needs attention, explain why in simple terms.`;

      const result = await callModel({
        provider: "openai",
        model: "gpt-4o",
        messages: [
          { role: "system", content: "You explain technical AI system data in plain, friendly English. No jargon. No markdown formatting." },
          { role: "user", content: prompt },
        ],
        maxTokens: 1500,
        skipInspection: false,
      });

      res.json({ explanation: result.output });
    } catch (err: any) {
      console.error("[explain] System overview error:", err);
      res.status(500).json({ message: "Failed to generate system overview. Please try again." });
    }
  });

  app.post("/api/admin/forensic-audit", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { runIdA, runIdB } = req.body;
      const sessionIdA = Number(runIdA);
      const sessionIdB = Number(runIdB);
      if (!sessionIdA || !sessionIdB) {
        return res.status(400).json({ message: "Two valid run IDs are required." });
      }
      if (sessionIdA === sessionIdB) {
        return res.status(400).json({ message: "Cannot compare a run to itself." });
      }

      const [sessionA, sessionB] = await Promise.all([
        storage.getSession(sessionIdA),
        storage.getSession(sessionIdB),
      ]);
      if (!sessionA) return res.status(404).json({ message: `Run ${sessionIdA} not found.` });
      if (!sessionB) return res.status(404).json({ message: `Run ${sessionIdB} not found.` });

      const [logsA, logsB, execsA, execsB] = await Promise.all([
        storage.getAuditLogs(sessionIdA),
        storage.getAuditLogs(sessionIdB),
        storage.getPhaseExecutions(sessionIdA),
        storage.getPhaseExecutions(sessionIdB),
      ]);

      const routeA: string[] = sessionA.phaseRoute || ALL_PHASE_IDS;
      const routeB: string[] = sessionB.phaseRoute || ALL_PHASE_IDS;

      const extractPhaseOutputs = (logs: AuditLog[]) => {
        const outputMap = new Map<string, string>();
        for (const l of logs) {
          if (l.action === "phase_passed" && l.output) {
            const details = l.details as Record<string, unknown> | null;
            const phaseId = details?.phaseId as string | undefined;
            if (phaseId) outputMap.set(phaseId, String(l.output));
          }
        }
        return outputMap;
      };

      const analyzeReasoningTrace = (output: string): { anchored: boolean; indicators: string[] } => {
        const indicators: string[] = [];
        const anchorPatterns = [
          /\b(?:the (?:lyrics?|text|song|track|playlist|input|passage|content) (?:states?|says?|mentions?|contains?|reads?|includes?|describes?))\b/i,
          /\b(?:as (?:stated|mentioned|noted|indicated|shown|expressed) (?:in|by|above|within))\b/i,
          /\b(?:based on (?:the|this) (?:input|content|text|lyrics?))\b/i,
          /\b(?:directly (?:from|in|within) the (?:text|input|content|lyrics?))\b/i,
          /\b(?:quoting|referencing|citing) (?:the|from)\b/i,
          /[""][^""]{5,}[""].*(?:suggests?|indicates?|reveals?|shows?)/i,
        ];
        const fabricationPatterns = [
          /\b(?:it (?:is (?:likely|possible|probable|clear)|seems|appears)(?: that)?)\b/i,
          /\b(?:one (?:could|might|can) (?:argue|infer|assume|speculate))\b/i,
          /\b(?:this (?:could|might|may) (?:suggest|indicate|imply|mean))\b/i,
          /\b(?:(?:generally|typically|often|usually),? (?:people|individuals|listeners?))\b/i,
          /\b(?:in (?:my|our) (?:assessment|analysis|view|interpretation))\b/i,
          /\b(?:we (?:can|could) (?:assume|infer|speculate))\b/i,
        ];
        let anchorCount = 0;
        let fabricationCount = 0;
        for (const pat of anchorPatterns) {
          if (pat.test(output)) { anchorCount++; indicators.push(`anchored: "${pat.source.substring(0, 40)}..."`); }
        }
        for (const pat of fabricationPatterns) {
          if (pat.test(output)) { fabricationCount++; indicators.push(`speculative: "${pat.source.substring(0, 40)}..."`); }
        }
        return { anchored: anchorCount >= fabricationCount, indicators: indicators.slice(0, 6) };
      };

      const detectUnsupportedClaims = (output: string, inputText: string | null): { claimCount: number; unsupportedSignals: string[] } => {
        const signals: string[] = [];
        const claimPatterns = [
          { pattern: /\b(?:this (?:person|individual|subject|listener) (?:is|has|was|will|would))\b/gi, label: "direct_personality_assertion" },
          { pattern: /\b(?:(?:diagnosed|suffering|afflicted) (?:with|from))\b/gi, label: "clinical_diagnosis_claim" },
          { pattern: /\b(?:(?:always|never|definitely|certainly|undoubtedly) (?:has|is|will|does))\b/gi, label: "absolute_claim" },
          { pattern: /\b(?:research (?:shows?|proves?|confirms?|demonstrates?))\b/gi, label: "uncited_research_claim" },
          { pattern: /\b(?:studies (?:have|show|prove|confirm|suggest))\b/gi, label: "uncited_study_reference" },
        ];
        let totalClaims = 0;
        for (const { pattern, label } of claimPatterns) {
          const matches = output.match(pattern);
          if (matches && matches.length > 0) {
            totalClaims += matches.length;
            signals.push(`${label} (x${matches.length})`);
          }
        }
        if (inputText) {
          const inputWords = new Set(inputText.toLowerCase().split(/\s+/).filter(w => w.length > 4));
          const outputSentences = output.split(/[.!?]+/).filter(s => s.trim().length > 20);
          let ungrounded = 0;
          for (const sentence of outputSentences.slice(0, 50)) {
            const words = sentence.toLowerCase().split(/\s+/).filter(w => w.length > 4);
            const overlap = words.filter(w => inputWords.has(w)).length;
            if (words.length > 5 && overlap === 0) ungrounded++;
          }
          if (ungrounded > 5) signals.push(`ungrounded_sentences: ${ungrounded}`);
        }
        return { claimCount: totalClaims, unsupportedSignals: signals.slice(0, 8) };
      };

      const getDetailsPhaseId = (details: unknown): string | undefined => {
        if (details && typeof details === "object" && "phaseId" in details) {
          return (details as Record<string, unknown>).phaseId as string;
        }
        return undefined;
      };

      const buildPhaseMap = (route: string[], execs: PhaseExecution[], logs: AuditLog[]) => {
        const execMap = new Map(execs.map(e => [e.phaseId, e]));
        const passedSet = new Set(
          logs.filter(l => l.action === "phase_passed").map(l => getDetailsPhaseId(l.details)).filter(Boolean)
        );
        return route.map(phaseId => {
          const exec = execMap.get(phaseId);
          let status: string;
          if (!exec) status = "not_executed";
          else if (exec.status === "passed") status = "passed";
          else if (exec.status === "failed") status = "failed";
          else if (exec.status === "hardlocked") status = "hardlocked";
          else status = exec.status;
          return {
            phaseId,
            status,
            retries: exec?.retries ?? 0,
            hasOutput: passedSet.has(phaseId),
          };
        });
      };

      const phaseMapA = buildPhaseMap(routeA, execsA, logsA);
      const phaseMapB = buildPhaseMap(routeB, execsB, logsB);

      const completedA = phaseMapA.filter(p => p.status === "passed").length;
      const completedB = phaseMapB.filter(p => p.status === "passed").length;

      let earliestDivergence: { phaseId: string; type: string; detail: string } | null = null;
      const allPhaseIds = Array.from(new Set([...routeA, ...routeB]));
      for (const phaseId of allPhaseIds) {
        const inA = routeA.includes(phaseId);
        const inB = routeB.includes(phaseId);
        const entryA = phaseMapA.find(p => p.phaseId === phaseId);
        const entryB = phaseMapB.find(p => p.phaseId === phaseId);

        if (inA !== inB) {
          earliestDivergence = {
            phaseId,
            type: "route_difference",
            detail: `Phase ${phaseId} is in ${inA ? "Run A" : "Run B"}'s route but not ${inA ? "Run B" : "Run A"}'s.`,
          };
          break;
        }

        if (entryA && entryB && entryA.status !== entryB.status) {
          earliestDivergence = {
            phaseId,
            type: "status_difference",
            detail: `Phase ${phaseId}: Run A = ${entryA.status}, Run B = ${entryB.status}`,
          };
          break;
        }
      }

      const retriesA = execsA.reduce((sum, e) => sum + (e.retries ?? 0), 0);
      const retriesB = execsB.reduce((sum, e) => sum + (e.retries ?? 0), 0);
      const extRetA = execsA.reduce((sum, e) => sum + (e.externalConstraintRetries ?? 0), 0);
      const extRetB = execsB.reduce((sum, e) => sum + (e.externalConstraintRetries ?? 0), 0);
      const infraRetA = execsA.reduce((sum, e) => sum + (e.infrastructureRetries ?? 0), 0);
      const infraRetB = execsB.reduce((sum, e) => sum + (e.infrastructureRetries ?? 0), 0);

      const normalizeStatus = (s: string): "running" | "completed" | "hardlocked" => {
        if (s === "completed" || s === "knowledge_gap") return "completed";
        if (s === "hardlocked" || s === "hardlocked_reviewable") return "hardlocked";
        return "running";
      };
      const scoreA = computeIntegrityScore(
        normalizeStatus(sessionA.status), retriesA, completedA, routeA.length, extRetA, undefined, infraRetA
      );
      const scoreB = computeIntegrityScore(
        normalizeStatus(sessionB.status), retriesB, completedB, routeB.length, extRetB, undefined, infraRetB
      );

      const certValidA = sessionA.status === "completed" && completedA >= routeA.length;
      const certValidB = sessionB.status === "completed" && completedB >= routeB.length;

      const outputsA = extractPhaseOutputs(logsA);
      const outputsB = extractPhaseOutputs(logsB);
      const findInputText = (logs: AuditLog[]): string | null => {
        const entry = logs.find(l => l.action === "session_input" || l.action === "user_input");
        if (entry?.prompt) return String(entry.prompt);
        if (entry?.output) return String(entry.output);
        return null;
      };
      const inputTextA = findInputText(logsA);
      const inputTextB = findInputText(logsB);

      const buildReasoningAudit = (outputs: Map<string, string>, route: string[]) => {
        const perPhase: { phaseId: string; anchored: boolean; indicators: string[] }[] = [];
        let totalAnchored = 0;
        let totalSpeculative = 0;
        for (const phaseId of route) {
          const text = outputs.get(phaseId);
          if (!text) continue;
          const analysis = analyzeReasoningTrace(text);
          perPhase.push({ phaseId, anchored: analysis.anchored, indicators: analysis.indicators });
          if (analysis.anchored) totalAnchored++;
          else totalSpeculative++;
        }
        return {
          totalPhasesAnalyzed: perPhase.length,
          anchoredCount: totalAnchored,
          speculativeCount: totalSpeculative,
          anchoredRatio: perPhase.length > 0 ? Math.round((totalAnchored / perPhase.length) * 100) : 0,
          perPhase,
        };
      };

      const buildClaimsAudit = (outputs: Map<string, string>, route: string[], inputText: string | null) => {
        const perPhase: { phaseId: string; claimCount: number; signals: string[] }[] = [];
        let totalClaims = 0;
        for (const phaseId of route) {
          const text = outputs.get(phaseId);
          if (!text) continue;
          const analysis = detectUnsupportedClaims(text, inputText);
          perPhase.push({ phaseId, claimCount: analysis.claimCount, signals: analysis.unsupportedSignals });
          totalClaims += analysis.claimCount;
        }
        return { totalUnsupportedClaims: totalClaims, perPhase };
      };

      const reasoningAuditA = buildReasoningAudit(outputsA, routeA);
      const reasoningAuditB = buildReasoningAudit(outputsB, routeB);
      const claimsAuditA = buildClaimsAudit(outputsA, routeA, inputTextA);
      const claimsAuditB = buildClaimsAudit(outputsB, routeB, inputTextB);

      const environmentDifferences: string[] = [];
      if (sessionA.provider !== sessionB.provider) {
        environmentDifferences.push(`Different providers: ${sessionA.provider} vs ${sessionB.provider}`);
      }
      if (JSON.stringify(routeA) !== JSON.stringify(routeB)) {
        environmentDifferences.push(`Different phase routes: ${routeA.length} phases vs ${routeB.length} phases`);
      }
      if ((sessionA.routeProfile || "full") !== (sessionB.routeProfile || "full")) {
        environmentDifferences.push(`Different route profiles: ${sessionA.routeProfile || "full"} vs ${sessionB.routeProfile || "full"}`);
      }

      const compressionAuditA = compressOutput(
        sanitizeProtocolOutput(outputsA.values().next().value?.slice(0, 50000) || null),
        null,
        (sessionA.displayMode as DisplayMode) || "STANDARD"
      );
      const compressionAuditB = compressOutput(
        sanitizeProtocolOutput(outputsB.values().next().value?.slice(0, 50000) || null),
        null,
        (sessionB.displayMode as DisplayMode) || "STANDARD"
      );

      res.json({
        runA: {
          sessionId: sessionIdA,
          status: sessionA.status,
          provider: sessionA.provider,
          routeProfile: sessionA.routeProfile || "full",
          routePhaseCount: routeA.length,
          completedPhases: completedA,
          totalRetries: retriesA,
          integrityScore: scoreA,
          certificationValid: certValidA,
          phaseMap: phaseMapA,
          reasoningTrace: reasoningAuditA,
          unsupportedClaims: claimsAuditA,
          createdAt: sessionA.createdAt,
          displayMode: sessionA.displayMode || "STANDARD",
          renderedCompressionLevel: compressionAuditA.renderedCompressionLevel,
          compressionIntegrityPass: compressionAuditA.compressionIntegrityPass,
          decisiveReasoningCompressed: compressionAuditA.compressedSections.length > 0,
        },
        runB: {
          sessionId: sessionIdB,
          status: sessionB.status,
          provider: sessionB.provider,
          routeProfile: sessionB.routeProfile || "full",
          routePhaseCount: routeB.length,
          completedPhases: completedB,
          totalRetries: retriesB,
          integrityScore: scoreB,
          certificationValid: certValidB,
          phaseMap: phaseMapB,
          reasoningTrace: reasoningAuditB,
          unsupportedClaims: claimsAuditB,
          createdAt: sessionB.createdAt,
          displayMode: sessionB.displayMode || "STANDARD",
          renderedCompressionLevel: compressionAuditB.renderedCompressionLevel,
          compressionIntegrityPass: compressionAuditB.compressionIntegrityPass,
          decisiveReasoningCompressed: compressionAuditB.compressedSections.length > 0,
        },
        divergence: earliestDivergence,
        environmentDifferences,
        verdict: {
          sameRoute: JSON.stringify(routeA) === JSON.stringify(routeB),
          sameProvider: sessionA.provider === sessionB.provider,
          bothCompleted: sessionA.status === "completed" && sessionB.status === "completed",
          bothCertified: certValidA && certValidB,
          scoreGap: Math.abs(scoreA - scoreB),
          reasoningIntegrity: {
            runA_anchoredRatio: reasoningAuditA.anchoredRatio,
            runB_anchoredRatio: reasoningAuditB.anchoredRatio,
            anchoredRatioGap: Math.abs(reasoningAuditA.anchoredRatio - reasoningAuditB.anchoredRatio),
          },
          claimsIntegrity: {
            runA_totalClaims: claimsAuditA.totalUnsupportedClaims,
            runB_totalClaims: claimsAuditB.totalUnsupportedClaims,
            claimsGap: Math.abs(claimsAuditA.totalUnsupportedClaims - claimsAuditB.totalUnsupportedClaims),
          },
        },
      });
    } catch (err: any) {
      console.error("[forensic-audit] Error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // ── Adaptive Intelligence API Routes ──────────────────────────────────────

  app.get("/api/admin/sessions/:id/goal-validation", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });
      const result = await storage.getGoalValidationResult(sessionId);
      res.json(result || null);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/sessions/:id/adaptive-intelligence", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const sessionId = parseInt(req.params.id);
      if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session ID" });
      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });
      const goalValidation = await storage.getGoalValidationResult(sessionId);
      res.json({
        telemetry: session.adaptiveIntelligence || {},
        goalValidation: goalValidation || null,
      });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/memory/entries", async (req, res) => {
    try {
      const token = getSessionToken(req);
      if (!token) return res.status(401).json({ message: "Unauthorized" });
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session" });
      const { checkMembershipStatus } = await import("./lib/runtime/adaptive-memory-engine");
      const isMember = await checkMembershipStatus(userSession.id);
      if (!isMember) return res.status(403).json({ message: "Memory features require an active membership" });
      const entries = await storage.getAdaptiveMemoryEntries(userSession.id);
      res.json(entries);
    } catch (err: unknown) {
      console.error("[MEMORY] Error fetching memory entries:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.delete("/api/memory/entries/:id", async (req, res) => {
    try {
      const token = getSessionToken(req);
      if (!token) return res.status(401).json({ message: "Unauthorized" });
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session" });
      const { checkMembershipStatus } = await import("./lib/runtime/adaptive-memory-engine");
      const isMember = await checkMembershipStatus(userSession.id);
      if (!isMember) return res.status(403).json({ message: "Memory features require an active membership" });
      const entryId = parseInt(req.params.id);
      if (isNaN(entryId)) return res.status(400).json({ message: "Invalid entry ID" });
      const entry = await storage.getAdaptiveMemoryEntry(entryId);
      if (!entry || entry.userSessionId !== userSession.id) {
        return res.status(404).json({ message: "Memory entry not found" });
      }
      await storage.deleteAdaptiveMemoryEntry(entryId);
      res.json({ success: true });
    } catch (err: unknown) {
      console.error("[MEMORY] Error deleting memory entry:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/memory/status", async (req, res) => {
    try {
      const token = getSessionToken(req);
      if (!token) return res.status(401).json({ message: "Unauthorized" });
      const userSession = await storage.getUserSessionByToken(token);
      if (!userSession) return res.status(401).json({ message: "Invalid session" });

      const { checkMembershipStatus } = await import("./lib/runtime/adaptive-memory-engine");
      const isMember = await checkMembershipStatus(userSession.id);
      const entries = isMember ? await storage.getAdaptiveMemoryEntries(userSession.id) : [];

      res.json({
        isMember,
        memoryEnabled: isMember,
        entryCount: entries.length,
      });
    } catch (err: any) {
      console.error("[MEMORY] Error fetching memory status:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // ── Benchmark System Routes ──────────────────────────────────────────

  app.post("/api/admin/benchmarks/seed", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { SEED_BENCHMARKS } = await import("./lib/benchmark/seed-data");
      const existing = await storage.listBenchmarks();
      if (existing.length > 0) {
        return res.json({ message: "Seed data already loaded", count: existing.length });
      }
      const created = [];
      for (const seed of SEED_BENCHMARKS) {
        const b = await storage.createBenchmark({ inputText: seed.inputText, category: seed.category });
        created.push(b);
      }
      res.json({ message: "Seed data loaded", count: created.length });
    } catch (err: any) {
      console.error("[BENCHMARK] Seed error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmarks/:id/run", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const benchmarkId = parseInt(req.params.id);
      if (isNaN(benchmarkId)) return res.status(400).json({ message: "Invalid benchmark ID" });
      const benchmark = await storage.getBenchmark(benchmarkId);
      if (!benchmark) return res.status(404).json({ message: "Benchmark not found" });

      const { baselineModel, pipelineModel } = req.body || {};
      const bModel = baselineModel || "gpt-4.1";
      const pModel = pipelineModel || "gpt-4.1";

      const resultRow = await storage.createBenchmarkResult({
        benchmarkId: benchmark.id,
        status: "running",
        baselineModel: bModel,
        pipelineModel: pModel,
      });

      res.json({ message: "Benchmark run started", resultId: resultRow.id });

      (async () => {
        try {
          const { runBenchmark } = await import("./lib/benchmark/runner");
          const { scoreBenchmark } = await import("./lib/benchmark/scorer");
          const runResult = await runBenchmark(benchmark.inputText, { baselineModel: bModel, pipelineModel: pModel });

          const errors: string[] = [];
          if (runResult.singlePassFailed) errors.push(`Single-pass failed: ${runResult.singlePassError || "Unknown error"}`);
          if (runResult.pipelineFailed) errors.push(`Pipeline failed: ${runResult.pipelineError || "No output produced"}`);

          if (runResult.singlePassFailed || runResult.pipelineFailed) {
            await storage.updateBenchmarkResult(resultRow.id, {
              singlePassOutput: runResult.singlePassOutput || null,
              pipelineOutput: runResult.pipelineOutput || null,
              status: "failed",
              errorMessage: errors.join("; "),
            });
            console.log(`[BENCHMARK] Run failed for benchmark ${benchmarkId}, result ${resultRow.id}: ${errors.join("; ")}`);
            return;
          }

          const scoreResult = await scoreBenchmark(benchmark.inputText, runResult.singlePassOutput, runResult.pipelineOutput, runResult.pipelineAdaptiveIntelligence);

          if (!scoreResult.scored) {
            await storage.updateBenchmarkResult(resultRow.id, {
              singlePassOutput: runResult.singlePassOutput,
              pipelineOutput: runResult.pipelineOutput,
              status: "failed",
              errorMessage: `Scoring failed: ${scoreResult.error}`,
            });
            return;
          }

          await storage.updateBenchmarkResult(resultRow.id, {
            singlePassOutput: runResult.singlePassOutput,
            pipelineOutput: runResult.pipelineOutput,
            singlePassScore: scoreResult.singlePassScore,
            pipelineScore: scoreResult.pipelineScore,
            contradictionCountSingle: scoreResult.contradictionCountSingle,
            contradictionCountPipeline: scoreResult.contradictionCountPipeline,
            citationCountSingle: scoreResult.citationCountSingle,
            citationCountPipeline: scoreResult.citationCountPipeline,
            structuralScoreSingle: scoreResult.structuralScoreSingle,
            structuralScorePipeline: scoreResult.structuralScorePipeline,
            clarityScoreSingle: scoreResult.clarityScoreSingle,
            clarityScorePipeline: scoreResult.clarityScorePipeline,
            findingSpecificitySingle: scoreResult.findingSpecificitySingle,
            findingSpecificityPipeline: scoreResult.findingSpecificityPipeline,
            verdict: scoreResult.verdict,
            status: "completed",
            scoredAt: new Date(),
          });
          console.log(`[BENCHMARK] Run completed for benchmark ${benchmarkId}, result ${resultRow.id}`);
        } catch (err: unknown) {
          const errorMessage = err instanceof Error ? err.message : String(err);
          console.error(`[BENCHMARK] Run failed for benchmark ${benchmarkId}:`, err);
          await storage.updateBenchmarkResult(resultRow.id, {
            status: "failed",
            errorMessage,
          }).catch((e: unknown) => console.warn(`[BENCHMARK] updateBenchmarkResult failed:`, (e instanceof Error ? e.message : String(e))));
        }
      })();
    } catch (err: any) {
      console.error("[BENCHMARK] Run error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/benchmarks", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const rawRunId = req.query.runId ? parseInt(req.query.runId as string) : null;
      const runIdParam = rawRunId !== null && !isNaN(rawRunId) ? rawRunId : null;
      const allBenchmarks = await storage.listBenchmarks();
      const allResults = runIdParam
        ? await storage.getBenchmarkResultsByRun(runIdParam)
        : await storage.listBenchmarkResults();
      const resultsByBenchmark = new Map<number, typeof allResults>();
      for (const r of allResults) {
        if (!resultsByBenchmark.has(r.benchmarkId)) resultsByBenchmark.set(r.benchmarkId, []);
        resultsByBenchmark.get(r.benchmarkId)!.push(r);
      }
      const data = allBenchmarks.map(b => ({
        ...b,
        results: resultsByBenchmark.get(b.id) || [],
      }));
      res.json(data);
    } catch (err: any) {
      console.error("[BENCHMARK] List error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/benchmarks/aggregate", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const rawRunId = req.query.runId ? parseInt(req.query.runId as string) : null;
      const runIdParam = rawRunId !== null && !isNaN(rawRunId) ? rawRunId : null;
      const allBenchmarks = await storage.listBenchmarks();
      const allResults = runIdParam
        ? await storage.getBenchmarkResultsByRun(runIdParam)
        : await storage.listBenchmarkResults();
      const completed = allResults.filter(r => r.status === "completed" && r.verdict);

      const protocolWins = completed.filter(r => r.verdict === "PROTOCOL_WIN" || r.verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS").length;
      const baselineWins = completed.filter(r => r.verdict === "BASELINE_WIN").length;
      const ties = completed.filter(r => r.verdict === "TRUE_TIE" || r.verdict === "INCONCLUSIVE").length;
      const totalCompleted = completed.length;

      const winRate = totalCompleted > 0 ? Math.round((protocolWins / totalCompleted) * 100) : 0;
      const avgScoreDelta = totalCompleted > 0
        ? Math.round(completed.reduce((sum, r) => sum + ((r.pipelineScore ?? 0) - (r.singlePassScore ?? 0)), 0) / totalCompleted)
        : 0;

      const categories = [...new Set(allBenchmarks.map(b => b.category))];
      const winRateByCategory: Record<string, { total: number; wins: number; rate: number }> = {};
      for (const cat of categories) {
        const catBenchmarkIds = new Set(allBenchmarks.filter(b => b.category === cat).map(b => b.id));
        const catResults = completed.filter(r => catBenchmarkIds.has(r.benchmarkId));
        const catWins = catResults.filter(r => r.verdict === "PROTOCOL_WIN" || r.verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS").length;
        winRateByCategory[cat] = {
          total: catResults.length,
          wins: catWins,
          rate: catResults.length > 0 ? Math.round((catWins / catResults.length) * 100) : 0,
        };
      }

      const avg = (arr: (number | null | undefined)[]) => {
        const valid = arr.filter((v): v is number => v != null);
        return valid.length > 0 ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : 0;
      };

      const metricAverages = {
        singlePassScore: avg(completed.map(r => r.singlePassScore)),
        pipelineScore: avg(completed.map(r => r.pipelineScore)),
        contradictionCountSingle: avg(completed.map(r => r.contradictionCountSingle)),
        contradictionCountPipeline: avg(completed.map(r => r.contradictionCountPipeline)),
        citationCountSingle: avg(completed.map(r => r.citationCountSingle)),
        citationCountPipeline: avg(completed.map(r => r.citationCountPipeline)),
        structuralScoreSingle: avg(completed.map(r => r.structuralScoreSingle)),
        structuralScorePipeline: avg(completed.map(r => r.structuralScorePipeline)),
        clarityScoreSingle: avg(completed.map(r => r.clarityScoreSingle)),
        clarityScorePipeline: avg(completed.map(r => r.clarityScorePipeline)),
        findingSpecificitySingle: avg(completed.map(r => r.findingSpecificitySingle)),
        findingSpecificityPipeline: avg(completed.map(r => r.findingSpecificityPipeline)),
      };

      res.json({
        totalBenchmarks: allBenchmarks.length,
        totalResults: allResults.length,
        totalCompleted,
        protocolWins,
        baselineWins,
        ties,
        winRate,
        avgScoreDelta,
        winRateByCategory,
        metricAverages,
      });
    } catch (err: any) {
      console.error("[BENCHMARK] Aggregate error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/benchmarks/export", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const allBenchmarks = await storage.listBenchmarks();
      const allResults = await storage.listBenchmarkResults();

      const exportData = allBenchmarks.map(b => ({
        id: b.id,
        inputText: b.inputText,
        category: b.category,
        createdAt: b.createdAt,
        results: allResults.filter(r => r.benchmarkId === b.id).map(r => ({
          id: r.id,
          status: r.status,
          baselineModel: r.baselineModel,
          pipelineModel: r.pipelineModel,
          singlePassScore: r.singlePassScore,
          pipelineScore: r.pipelineScore,
          contradictionCountSingle: r.contradictionCountSingle,
          contradictionCountPipeline: r.contradictionCountPipeline,
          citationCountSingle: r.citationCountSingle,
          citationCountPipeline: r.citationCountPipeline,
          structuralScoreSingle: r.structuralScoreSingle,
          structuralScorePipeline: r.structuralScorePipeline,
          clarityScoreSingle: r.clarityScoreSingle,
          clarityScorePipeline: r.clarityScorePipeline,
          findingSpecificitySingle: r.findingSpecificitySingle,
          findingSpecificityPipeline: r.findingSpecificityPipeline,
          verdict: r.verdict,
          scoredAt: r.scoredAt,
          singlePassOutput: r.singlePassOutput,
          pipelineOutput: r.pipelineOutput,
        })),
      }));

      res.setHeader("Content-Type", "application/json");
      res.setHeader("Content-Disposition", `attachment; filename=benchmark-results-${new Date().toISOString().slice(0, 10)}.json`);
      res.json(exportData);
    } catch (err: any) {
      console.error("[BENCHMARK] Export error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/benchmarks/models", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { AVAILABLE_MODELS } = await import("./lib/benchmark/runner");
      res.json(AVAILABLE_MODELS);
    } catch (err: any) {
      console.error("[BENCHMARK] Models list error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/benchmarks/runs", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const runs = await storage.listBenchmarkRuns();
      res.json(runs);
    } catch (err: any) {
      console.error("[BENCHMARK] List runs error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/benchmarks/runs/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const runId = parseInt(req.params.id);
      if (isNaN(runId)) return res.status(400).json({ message: "Invalid run ID" });
      const run = await storage.getBenchmarkRun(runId);
      if (!run) return res.status(404).json({ message: "Run not found" });
      const results = await storage.getBenchmarkResultsByRun(runId);
      const allBenchmarks = await storage.listBenchmarks();
      const benchmarkMap = new Map(allBenchmarks.map(b => [b.id, b]));
      const enrichedResults = results.map(r => ({
        ...r,
        inputText: benchmarkMap.get(r.benchmarkId)?.inputText || "",
        category: benchmarkMap.get(r.benchmarkId)?.category || "",
      }));
      res.json({ ...run, results: enrichedResults });
    } catch (err: any) {
      console.error("[BENCHMARK] Get run error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmarks/run-batch", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { AVAILABLE_MODELS } = await import("./lib/benchmark/runner");
      const validModelIds = new Set(AVAILABLE_MODELS.map((m: { id: string }) => m.id));
      const { category, limit: batchLimit, baselineModel, pipelineModel, name } = req.body;
      const maxRuns = Math.min(Number(batchLimit) || 25, 50);
      const bModel = baselineModel && validModelIds.has(baselineModel) ? baselineModel : "gpt-4.1";
      const pModel = pipelineModel && validModelIds.has(pipelineModel) ? pipelineModel : "gpt-4.1";

      const allBenchmarks = await storage.listBenchmarks();
      let candidates = category
        ? allBenchmarks.filter(b => b.category === category)
        : allBenchmarks;
      const toRun = candidates.slice(0, maxRuns);

      if (toRun.length === 0) {
        return res.json({ message: "No benchmarks found to run", started: 0, runId: null });
      }

      const runRow = await storage.createBenchmarkRun({
        name: name || `${bModel} vs Pipeline(${pModel}) — ${new Date().toISOString().slice(0, 16)}`,
        status: "running",
        baselineModel: bModel,
        pipelineModel: pModel,
        totalScenarios: toRun.length,
        startedAt: new Date(),
      });

      res.json({ message: `Starting ${toRun.length} benchmark runs`, started: toRun.length, runId: runRow.id, ids: toRun.map(b => b.id) });

      (async () => {
        const { runBenchmark } = await import("./lib/benchmark/runner");
        const { scoreBenchmark } = await import("./lib/benchmark/scorer");
        let completedCount = 0;
        let failedCount = 0;
        let pWins = 0;
        let bWins = 0;
        let tieCount = 0;

        for (const benchmark of toRun) {
          try {
            console.log(`[BENCHMARK-BATCH] Run ${runRow.id}: Running benchmark ${benchmark.id}: "${benchmark.inputText.slice(0, 60)}..."`);
            const benchResult = await runBenchmark(benchmark.inputText, { baselineModel: bModel, pipelineModel: pModel });

            if (benchResult.singlePassFailed || benchResult.pipelineFailed) {
              const failedSide = benchResult.singlePassFailed && benchResult.pipelineFailed ? "both"
                : benchResult.singlePassFailed ? "baseline" : "pipeline";
              const errorParts: string[] = [];
              if (benchResult.singlePassFailed) errorParts.push(`Baseline: ${benchResult.singlePassError || "failed"}`);
              if (benchResult.pipelineFailed) errorParts.push(`Pipeline: ${benchResult.pipelineError || "failed"}`);
              await storage.createBenchmarkResult({
                benchmarkId: benchmark.id, runId: runRow.id, status: "failed",
                baselineModel: bModel, pipelineModel: pModel,
                singlePassOutput: benchResult.singlePassOutput || "",
                pipelineOutput: benchResult.pipelineOutput || "",
                errorMessage: `${failedSide} failed: ${errorParts.join("; ")}`,
              });
              failedCount++;
              await storage.updateBenchmarkRun(runRow.id, { completedScenarios: completedCount, failedScenarios: failedCount });
              continue;
            }

            const scoreResult = await scoreBenchmark(benchmark.inputText, benchResult.singlePassOutput, benchResult.pipelineOutput, benchResult.pipelineAdaptiveIntelligence);
            if (scoreResult.scored) {
              const verdict = scoreResult.verdict;
              if (verdict === "PROTOCOL_WIN" || verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS") pWins++;
              else if (verdict === "BASELINE_WIN") bWins++;
              else tieCount++;

              await storage.createBenchmarkResult({
                benchmarkId: benchmark.id, runId: runRow.id, status: "completed",
                baselineModel: bModel, pipelineModel: pModel,
                singlePassOutput: benchResult.singlePassOutput || "",
                pipelineOutput: benchResult.pipelineOutput || "",
                singlePassScore: scoreResult.singlePassScore,
                pipelineScore: scoreResult.pipelineScore,
                contradictionCountSingle: scoreResult.contradictionCountSingle,
                contradictionCountPipeline: scoreResult.contradictionCountPipeline,
                citationCountSingle: scoreResult.citationCountSingle,
                citationCountPipeline: scoreResult.citationCountPipeline,
                structuralScoreSingle: scoreResult.structuralScoreSingle,
                structuralScorePipeline: scoreResult.structuralScorePipeline,
                clarityScoreSingle: scoreResult.clarityScoreSingle,
                clarityScorePipeline: scoreResult.clarityScorePipeline,
                findingSpecificitySingle: scoreResult.findingSpecificitySingle,
                findingSpecificityPipeline: scoreResult.findingSpecificityPipeline,
                verdict,
              });
              completedCount++;
            } else {
              await storage.createBenchmarkResult({
                benchmarkId: benchmark.id, runId: runRow.id, status: "failed",
                baselineModel: bModel, pipelineModel: pModel,
                singlePassOutput: benchResult.singlePassOutput || "",
                pipelineOutput: benchResult.pipelineOutput || "",
                errorMessage: `Scoring failed: ${scoreResult.error}`,
              });
              failedCount++;
            }

            await storage.updateBenchmarkRun(runRow.id, {
              completedScenarios: completedCount,
              failedScenarios: failedCount,
              protocolWins: pWins,
              baselineWins: bWins,
              ties: tieCount,
            });
          } catch (err: any) {
            console.error(`[BENCHMARK-BATCH] Run ${runRow.id}: Benchmark ${benchmark.id} failed:`, err);
            await storage.createBenchmarkResult({
              benchmarkId: benchmark.id, runId: runRow.id, status: "failed",
              baselineModel: bModel, pipelineModel: pModel,
              singlePassOutput: "", pipelineOutput: "",
              errorMessage: err.message || String(err),
            });
            failedCount++;
            await storage.updateBenchmarkRun(runRow.id, { completedScenarios: completedCount, failedScenarios: failedCount });
          }
        }

        await storage.updateBenchmarkRun(runRow.id, {
          status: "completed",
          completedScenarios: completedCount,
          failedScenarios: failedCount,
          protocolWins: pWins,
          baselineWins: bWins,
          ties: tieCount,
          completedAt: new Date(),
        });
        console.log(`[BENCHMARK-BATCH] Run ${runRow.id} complete: ${completedCount} succeeded, ${failedCount} failed, ${pWins} protocol wins`);
      })().catch(err => {
        console.error(`[BENCHMARK-BATCH] Run ${runRow.id} crashed:`, err);
        storage.updateBenchmarkRun(runRow.id, { status: "failed", completedAt: new Date() }).catch((e: unknown) => console.warn(`[BENCHMARK-BATCH] updateBenchmarkRun failed for run ${runRow.id}:`, (e instanceof Error ? e.message : String(e))));
      });
    } catch (err: any) {
      console.error("[BENCHMARK-BATCH] Batch run error:", err);
      if (!res.headersSent) {
        res.status(500).json({ message: "Internal server error." });
      }
    }
  });

  // ── Benchmark Cases (Evidence-Based Proving Ground) ──────────────────

  app.get("/api/admin/benchmark-cases", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const cases = await storage.listBenchmarkCases();
      res.json(cases);
    } catch (err: any) {
      console.error("[BENCHMARK-CASES] List error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmark-cases", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { insertBenchmarkCaseSchema } = await import("@shared/schema");
      const parsed = insertBenchmarkCaseSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.flatten() });
      const created = await storage.createBenchmarkCase(parsed.data);
      res.json(created);
    } catch (err: any) {
      console.error("[BENCHMARK-CASES] Create error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.put("/api/admin/benchmark-cases/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const existing = await storage.getBenchmarkCase(id);
      if (!existing) return res.status(404).json({ message: "Not found" });
      const allowedFields = [
        "slug", "title", "category", "prompt", "baselineOutput", "protocolOutput",
        "protocolStatus", "whatBaselineMissed", "whatProtocolAdded", "verdict",
        "confidence", "evaluatorRationale", "sourceType", "sessionId",
        "baselineIssues", "protocolAdvantages", "methodologyLabel",
        "approved", "featured", "archived",
      ];
      const validCategories = ["hardlock", "contradiction_detection", "unsupported_certainty", "ambiguous_decision_quality", "crux_detection"];
      const validVerdicts = ["protocol_win", "baseline_win", "mixed"];
      const validConfidences = ["high", "medium", "low"];
      const validStatuses = ["completed", "flagged", "hardlocked", "failed_safely"];
      const validSourceTypes = ["live_session", "curated_real_case", "controlled_case"];
      const sanitized: Partial<Record<string, string | number | boolean | string[] | null>> = {};
      for (const key of allowedFields) {
        if (key in req.body) sanitized[key] = req.body[key];
      }
      if (sanitized.category && !validCategories.includes(String(sanitized.category))) return res.status(400).json({ message: "Invalid category" });
      if (sanitized.verdict && !validVerdicts.includes(String(sanitized.verdict))) return res.status(400).json({ message: "Invalid verdict" });
      if (sanitized.confidence && !validConfidences.includes(String(sanitized.confidence))) return res.status(400).json({ message: "Invalid confidence" });
      if (sanitized.protocolStatus && !validStatuses.includes(String(sanitized.protocolStatus))) return res.status(400).json({ message: "Invalid protocol status" });
      if (sanitized.sourceType && !validSourceTypes.includes(String(sanitized.sourceType))) return res.status(400).json({ message: "Invalid source type" });
      const updated = await storage.updateBenchmarkCase(id, sanitized);
      res.json(updated);
    } catch (err: any) {
      console.error("[BENCHMARK-CASES] Update error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmark-cases/:id/approve", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const updated = await storage.updateBenchmarkCase(id, { approved: true });
      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmark-cases/:id/reject", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const updated = await storage.updateBenchmarkCase(id, { approved: false });
      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmark-cases/:id/feature", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const updated = await storage.updateBenchmarkCase(id, { featured: true });
      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmark-cases/:id/unfeature", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const updated = await storage.updateBenchmarkCase(id, { featured: false });
      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmark-cases/:id/archive", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const updated = await storage.updateBenchmarkCase(id, { archived: true });
      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmark-cases/:id/unarchive", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const updated = await storage.updateBenchmarkCase(id, { archived: false });
      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmark-cases/:id/duplicate", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const existing = await storage.getBenchmarkCase(id);
      if (!existing) return res.status(404).json({ message: "Not found" });
      const duplicateData: InsertBenchmarkCase = {
        slug: `${existing.slug}-copy-${Date.now()}`,
        title: `${existing.title} (Copy)`,
        category: existing.category as BenchmarkCaseCategory,
        prompt: existing.prompt,
        baselineOutput: existing.baselineOutput,
        protocolOutput: existing.protocolOutput,
        protocolStatus: existing.protocolStatus as BenchmarkCaseProtocolStatus,
        whatBaselineMissed: existing.whatBaselineMissed,
        whatProtocolAdded: existing.whatProtocolAdded,
        verdict: existing.verdict as BenchmarkCaseVerdict,
        confidence: existing.confidence as BenchmarkCaseConfidence,
        evaluatorRationale: existing.evaluatorRationale,
        sourceType: existing.sourceType as BenchmarkCaseSourceType,
        sessionId: existing.sessionId,
        baselineIssues: existing.baselineIssues,
        protocolAdvantages: existing.protocolAdvantages,
        methodologyLabel: existing.methodologyLabel,
        approved: false,
        featured: false,
        archived: false,
      };
      const duplicate = await storage.createBenchmarkCase(duplicateData);
      res.json(duplicate);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.delete("/api/admin/benchmark-cases/:id", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      await storage.deleteBenchmarkCase(id);
      res.json({ success: true });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmark-cases/:id/hide", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const updated = await storage.updateBenchmarkCase(id, { approved: false, featured: false });
      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmark-cases/:id/unhide", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const updated = await storage.updateBenchmarkCase(id, { approved: true });
      res.json(updated);
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/benchmark-cases/:id/preview", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const existing = await storage.getBenchmarkCase(id);
      if (!existing) return res.status(404).json({ message: "Not found" });
      const preview = {
        id: existing.id,
        slug: existing.slug,
        title: existing.title,
        category: existing.category,
        prompt: existing.prompt,
        baselineOutput: existing.baselineOutput,
        protocolOutput: existing.protocolOutput,
        protocolStatus: existing.protocolStatus,
        whatBaselineMissed: existing.whatBaselineMissed,
        whatProtocolAdded: existing.whatProtocolAdded,
        verdict: existing.verdict,
        confidence: existing.confidence,
        evaluatorRationale: existing.evaluatorRationale,
        sourceType: existing.sourceType,
        baselineIssues: existing.baselineIssues,
        protocolAdvantages: existing.protocolAdvantages,
        methodologyLabel: existing.methodologyLabel,
        featured: existing.featured,
      };
      res.json({ preview, isPublished: existing.approved && !existing.archived });
    } catch (err: any) {
      logApiError(req, err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmark-cases/convert-session", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { sessionId } = req.body;
      if (!sessionId) return res.status(400).json({ message: "sessionId is required" });
      const session = await storage.getSession(parseInt(sessionId));
      if (!session) return res.status(404).json({ message: "Session not found" });
      const logs = await storage.getAuditLogs(parseInt(sessionId));
      const firstPrompt = logs.find(l => l.prompt)?.prompt || "";
      const slug = `session-${sessionId}-${Date.now()}`;
      const caseData: InsertBenchmarkCase = {
        slug,
        title: `Session #${sessionId}: ${firstPrompt.slice(0, 80)}`,
        category: session.status === "hardlocked" ? "hardlock" as BenchmarkCaseCategory : "ambiguous_decision_quality" as BenchmarkCaseCategory,
        prompt: firstPrompt,
        baselineOutput: session.standardOutput || "(no baseline captured)",
        protocolOutput: session.synthesizedOutput || "(no protocol output)",
        protocolStatus: (session.status === "hardlocked" ? "hardlocked" : "completed") as BenchmarkCaseProtocolStatus,
        whatBaselineMissed: "",
        whatProtocolAdded: "",
        verdict: "protocol_win" as BenchmarkCaseVerdict,
        confidence: "medium" as BenchmarkCaseConfidence,
        evaluatorRationale: "Converted from live session — rationale pending human review.",
        sourceType: "live_session" as BenchmarkCaseSourceType,
        sessionId: parseInt(sessionId),
        baselineIssues: [],
        protocolAdvantages: [],
        methodologyLabel: null,
        approved: false,
        featured: false,
        archived: false,
      };
      const created = await storage.createBenchmarkCase(caseData);
      res.json(created);
    } catch (err: any) {
      console.error("[BENCHMARK-CASES] Convert session error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/benchmark-cases/seed", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;
      const { BENCHMARK_CASE_SEEDS } = await import("./lib/benchmark/benchmark-case-seeds");
      const existing = await storage.listBenchmarkCases();
      if (existing.length > 0) {
        return res.json({ message: "Benchmark cases already seeded", count: existing.length });
      }
      let count = 0;
      for (const seed of BENCHMARK_CASE_SEEDS) {
        await storage.createBenchmarkCase(seed);
        count++;
      }
      res.json({ message: `Seeded ${count} benchmark cases`, count });
    } catch (err: any) {
      console.error("[BENCHMARK-CASES] Seed error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // ── Public Benchmark Cases API ──────────────────────────────────────

  app.get("/api/public/benchmark-cases", async (_req, res) => {
    try {
      const cases = await storage.listApprovedBenchmarkCases();
      const publicCases = cases.map(c => ({
        id: c.id,
        slug: c.slug,
        title: c.title,
        category: c.category,
        prompt: c.prompt,
        baselineOutput: c.baselineOutput,
        protocolOutput: c.protocolOutput,
        protocolStatus: c.protocolStatus,
        whatBaselineMissed: c.whatBaselineMissed,
        whatProtocolAdded: c.whatProtocolAdded,
        verdict: c.verdict,
        confidence: c.confidence,
        evaluatorRationale: c.evaluatorRationale,
        sourceType: c.sourceType,
        baselineIssues: c.baselineIssues,
        protocolAdvantages: c.protocolAdvantages,
        methodologyLabel: c.methodologyLabel,
        featured: c.featured,
      }));
      res.json(publicCases);
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching benchmark cases:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.get("/api/admin/analytics/trends", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const daysBack = Number(req.query.days) || 30;
      const fromDate = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);

      const qualityResult = await db.execute(sql`
        SELECT
          DATE(s.created_at) AS day,
          COUNT(*)::int AS total_sessions,
          COUNT(*) FILTER (WHERE s.status = 'completed')::int AS completed,
          COUNT(*) FILTER (WHERE s.status IN ('hardlocked', 'hardlocked_reviewable'))::int AS hardlocked,
          COUNT(*) FILTER (WHERE s.status = 'failed')::int AS failed,
          ROUND(AVG(CASE WHEN s.status = 'completed' THEN EXTRACT(EPOCH FROM (s.updated_at - s.created_at)) END)::numeric, 1) AS avg_duration_sec,
          ROUND(AVG(CASE
            WHEN (s.adaptive_intelligence->>'valuePerRunScore') IS NOT NULL
            THEN (s.adaptive_intelligence->>'valuePerRunScore')::numeric
          END), 2) AS avg_quality_score,
          ROUND(AVG(CASE
            WHEN (s.adaptive_intelligence->>'confidenceLevel') = 'high' THEN 3
            WHEN (s.adaptive_intelligence->>'confidenceLevel') = 'medium' THEN 2
            WHEN (s.adaptive_intelligence->>'confidenceLevel') = 'low' THEN 1
          END), 2) AS avg_confidence
        FROM sessions s
        WHERE s.created_at >= ${fromDate}
        GROUP BY DATE(s.created_at)
        ORDER BY day ASC
      `);

      const costResult = await db.execute(sql`
        SELECT
          DATE(s.created_at) AS day,
          COALESCE(SUM(
            CASE WHEN (al.details->>'promptTokens') ~ '^\d+$'
              THEN (al.details->>'promptTokens')::numeric / 1000000.0 * 2.50
              ELSE 0 END
            + CASE WHEN (al.details->>'completionTokens') ~ '^\d+$'
              THEN (al.details->>'completionTokens')::numeric / 1000000.0 * 10.00
              ELSE 0 END
          ), 0)::numeric(10,4) AS total_cost_usd,
          COALESCE(SUM(
            CASE WHEN (al.details->>'promptTokens') ~ '^\d+$'
              THEN (al.details->>'promptTokens')::int ELSE 0 END
          ), 0)::int AS total_prompt_tokens,
          COALESCE(SUM(
            CASE WHEN (al.details->>'completionTokens') ~ '^\d+$'
              THEN (al.details->>'completionTokens')::int ELSE 0 END
          ), 0)::int AS total_completion_tokens
        FROM sessions s
        LEFT JOIN audit_logs al ON al.session_id = s.id
          AND al.action IN ('phase_passed', 'phase_failed')
          AND al.details->>'promptTokens' IS NOT NULL
        WHERE s.created_at >= ${fromDate}
        GROUP BY DATE(s.created_at)
        ORDER BY day ASC
      `);

      const phaseTimingResult = await db.execute(sql`
        SELECT
          pe.phase_id,
          COUNT(*)::int AS executions,
          ROUND(AVG(EXTRACT(EPOCH FROM (pe.updated_at - pe.created_at)))::numeric, 2) AS avg_duration_sec,
          SUM(pe.retries)::int AS total_retries,
          COUNT(*) FILTER (WHERE pe.status = 'passed')::int AS passed,
          COUNT(*) FILTER (WHERE pe.status = 'failed' OR pe.status = 'hardlocked')::int AS failed
        FROM phase_executions pe
        JOIN sessions s ON s.id = pe.session_id
        WHERE s.created_at >= ${fromDate}
        GROUP BY pe.phase_id
        ORDER BY pe.phase_id
      `);

      const failureModeResult = await db.execute(sql`
        SELECT
          al.action,
          COUNT(*)::int AS count,
          COUNT(DISTINCT al.session_id)::int AS affected_sessions
        FROM audit_logs al
        JOIN sessions s ON s.id = al.session_id
        WHERE s.created_at >= ${fromDate}
          AND al.action IN (
            'hardlock_triggered', 'quality_gate_result', 'synthesis_fallback_applied',
            'synthesis_all_steps_failed', 'synthesis_emergency_contract_enforced',
            'phase_skipped_irrelevant', 'session_recovery_detected', 'session_recovery_failed',
            'phase_cache_hit', 'knowledge_gap_detected', 'self_correction'
          )
        GROUP BY al.action
        ORDER BY count DESC
      `);

      const routeProfileResult = await db.execute(sql`
        SELECT
          COALESCE(s.route_profile, 'unknown') AS profile,
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE s.status = 'completed')::int AS completed,
          ROUND(AVG(EXTRACT(EPOCH FROM (s.updated_at - s.created_at)))::numeric, 1) AS avg_duration_sec
        FROM sessions s
        WHERE s.created_at >= ${fromDate}
        GROUP BY COALESCE(s.route_profile, 'unknown')
        ORDER BY total DESC
      `);

      res.json({
        qualityTrends: qualityResult.rows,
        costTrends: costResult.rows,
        phaseTimings: phaseTimingResult.rows,
        failureModes: failureModeResult.rows,
        routeProfiles: routeProfileResult.rows,
        dateRange: { from: fromDate.toISOString(), to: new Date().toISOString(), daysBack },
      });
    } catch (err: any) {
      console.error("[ANALYTICS] Trends query error:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  app.post("/api/admin/evaluations/create", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { inputText, outputA, outputB, outputASource, outputBSource, category, sourceSessionId } = req.body;
      if (!inputText || !outputA || !outputB || !outputASource || !outputBSource) {
        return res.status(400).json({ message: "Missing required fields: inputText, outputA, outputB, outputASource, outputBSource" });
      }
      const validSources = ["single_pass", "pipeline"];
      if (!validSources.includes(outputASource) || !validSources.includes(outputBSource)) {
        return res.status(400).json({ message: "outputASource and outputBSource must be 'single_pass' or 'pipeline'" });
      }
      const shouldSwap = Math.random() < 0.5;
      const evaluationToken = randomUUID().replace(/-/g, "").slice(0, 24);
      const evalSet = await storage.createEvaluationSet({
        inputText,
        outputA: shouldSwap ? outputB : outputA,
        outputB: shouldSwap ? outputA : outputB,
        outputASource: shouldSwap ? outputBSource : outputASource,
        outputBSource: shouldSwap ? outputASource : outputBSource,
        category: category || null,
        sourceSessionId: sourceSessionId ? Number(sourceSessionId) : null,
        evaluationToken,
      });
      res.json(evalSet);
    } catch (err: any) {
      console.error("POST /api/admin/evaluations/create error:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.post("/api/admin/evaluations/create-batch", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { items } = req.body;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ message: "items must be a non-empty array" });
      }
      const results = [];
      for (const item of items) {
        const { inputText, outputA, outputB, outputASource, outputBSource, category, sourceSessionId } = item;
        if (!inputText || !outputA || !outputB || !outputASource || !outputBSource) continue;
        const shouldSwap = Math.random() < 0.5;
        const evaluationToken = randomUUID().replace(/-/g, "").slice(0, 24);
        const evalSet = await storage.createEvaluationSet({
          inputText,
          outputA: shouldSwap ? outputB : outputA,
          outputB: shouldSwap ? outputA : outputB,
          outputASource: shouldSwap ? outputBSource : outputASource,
          outputBSource: shouldSwap ? outputASource : outputBSource,
          category: category || null,
          sourceSessionId: sourceSessionId ? Number(sourceSessionId) : null,
          evaluationToken,
        });
        results.push(evalSet);
      }
      res.json({ created: results.length, items: results });
    } catch (err: any) {
      console.error("POST /api/admin/evaluations/create-batch error:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.get("/api/admin/evaluations", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sets = await storage.listEvaluationSets();
      const setsWithCounts = await Promise.all(
        sets.map(async (s) => {
          const responseCount = await storage.getEvaluationResponseCount(s.id);
          return { ...s, responseCount };
        })
      );
      res.json(setsWithCounts);
    } catch (err: any) {
      console.error("GET /api/admin/evaluations error:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.get("/api/admin/evaluations/aggregate", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sets = await storage.listEvaluationSets();
      const allResponses = await storage.getAllEvaluationResponses();

      const totalSets = sets.length;
      const totalResponses = allResponses.length;
      const uniqueEvaluators = new Set(allResponses.map(r => r.evaluatorId)).size;

      let winsA = 0, winsB = 0, ties = 0;
      let pipelineWins = 0, singlePassWins = 0;
      const metricSums = { depthA: 0, depthB: 0, accuracyA: 0, accuracyB: 0, specificityA: 0, specificityB: 0, actionabilityA: 0, actionabilityB: 0 };
      const pipelineMetrics = { depth: 0, accuracy: 0, specificity: 0, actionability: 0, count: 0 };
      const singlePassMetrics = { depth: 0, accuracy: 0, specificity: 0, actionability: 0, count: 0 };

      const setMap = new Map(sets.map(s => [s.id, s]));

      for (const r of allResponses) {
        if (r.winner === "a") winsA++;
        else if (r.winner === "b") winsB++;
        else ties++;

        metricSums.depthA += r.depthA;
        metricSums.depthB += r.depthB;
        metricSums.accuracyA += r.accuracyA;
        metricSums.accuracyB += r.accuracyB;
        metricSums.specificityA += r.specificityA;
        metricSums.specificityB += r.specificityB;
        metricSums.actionabilityA += r.actionabilityA;
        metricSums.actionabilityB += r.actionabilityB;

        const evalSet = setMap.get(r.evaluationSetId);
        if (evalSet) {
          if (r.winner === "a" && evalSet.outputASource === "pipeline") pipelineWins++;
          else if (r.winner === "a" && evalSet.outputASource === "single_pass") singlePassWins++;
          else if (r.winner === "b" && evalSet.outputBSource === "pipeline") pipelineWins++;
          else if (r.winner === "b" && evalSet.outputBSource === "single_pass") singlePassWins++;

          const aIsPipeline = evalSet.outputASource === "pipeline";
          if (aIsPipeline) {
            pipelineMetrics.depth += r.depthA; pipelineMetrics.accuracy += r.accuracyA;
            pipelineMetrics.specificity += r.specificityA; pipelineMetrics.actionability += r.actionabilityA;
            singlePassMetrics.depth += r.depthB; singlePassMetrics.accuracy += r.accuracyB;
            singlePassMetrics.specificity += r.specificityB; singlePassMetrics.actionability += r.actionabilityB;
          } else {
            singlePassMetrics.depth += r.depthA; singlePassMetrics.accuracy += r.accuracyA;
            singlePassMetrics.specificity += r.specificityA; singlePassMetrics.actionability += r.actionabilityA;
            pipelineMetrics.depth += r.depthB; pipelineMetrics.accuracy += r.accuracyB;
            pipelineMetrics.specificity += r.specificityB; pipelineMetrics.actionability += r.actionabilityB;
          }
          pipelineMetrics.count++;
          singlePassMetrics.count++;
        }
      }

      const n = totalResponses || 1;
      const categoryBreakdown: Record<string, { pipelineWins: number; singlePassWins: number; ties: number; total: number }> = {};
      for (const r of allResponses) {
        const evalSet = setMap.get(r.evaluationSetId);
        const cat = evalSet?.category || "uncategorized";
        if (!categoryBreakdown[cat]) categoryBreakdown[cat] = { pipelineWins: 0, singlePassWins: 0, ties: 0, total: 0 };
        categoryBreakdown[cat].total++;
        if (r.winner === "tie") { categoryBreakdown[cat].ties++; continue; }
        if (evalSet) {
          const winnerSource = r.winner === "a" ? evalSet.outputASource : evalSet.outputBSource;
          if (winnerSource === "pipeline") categoryBreakdown[cat].pipelineWins++;
          else categoryBreakdown[cat].singlePassWins++;
        }
      }

      res.json({
        totalSets,
        totalResponses,
        uniqueEvaluators,
        winRates: {
          outputA: totalResponses ? Math.round((winsA / totalResponses) * 100) : 0,
          outputB: totalResponses ? Math.round((winsB / totalResponses) * 100) : 0,
          tie: totalResponses ? Math.round((ties / totalResponses) * 100) : 0,
        },
        unblindedWinRates: {
          pipeline: totalResponses ? Math.round((pipelineWins / totalResponses) * 100) : 0,
          singlePass: totalResponses ? Math.round((singlePassWins / totalResponses) * 100) : 0,
          tie: totalResponses ? Math.round((ties / totalResponses) * 100) : 0,
        },
        metricAverages: {
          depthA: +(metricSums.depthA / n).toFixed(2),
          depthB: +(metricSums.depthB / n).toFixed(2),
          accuracyA: +(metricSums.accuracyA / n).toFixed(2),
          accuracyB: +(metricSums.accuracyB / n).toFixed(2),
          specificityA: +(metricSums.specificityA / n).toFixed(2),
          specificityB: +(metricSums.specificityB / n).toFixed(2),
          actionabilityA: +(metricSums.actionabilityA / n).toFixed(2),
          actionabilityB: +(metricSums.actionabilityB / n).toFixed(2),
        },
        pipelineMetrics: pipelineMetrics.count > 0 ? {
          depth: +(pipelineMetrics.depth / pipelineMetrics.count).toFixed(2),
          accuracy: +(pipelineMetrics.accuracy / pipelineMetrics.count).toFixed(2),
          specificity: +(pipelineMetrics.specificity / pipelineMetrics.count).toFixed(2),
          actionability: +(pipelineMetrics.actionability / pipelineMetrics.count).toFixed(2),
        } : null,
        singlePassMetrics: singlePassMetrics.count > 0 ? {
          depth: +(singlePassMetrics.depth / singlePassMetrics.count).toFixed(2),
          accuracy: +(singlePassMetrics.accuracy / singlePassMetrics.count).toFixed(2),
          specificity: +(singlePassMetrics.specificity / singlePassMetrics.count).toFixed(2),
          actionability: +(singlePassMetrics.actionability / singlePassMetrics.count).toFixed(2),
        } : null,
        categoryBreakdown,
      });
    } catch (err: any) {
      console.error("GET /api/admin/evaluations/aggregate error:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.get("/api/admin/evaluations/:id/responses", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid evaluation set ID" });
      const responses = await storage.getEvaluationResponsesBySet(id);
      res.json(responses);
    } catch (err: any) {
      console.error("GET /api/admin/evaluations/:id/responses error:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.delete("/api/admin/evaluations/:id", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid evaluation set ID" });
      await storage.deleteEvaluationSet(id);
      res.json({ success: true });
    } catch (err: any) {
      console.error("DELETE /api/admin/evaluations/:id error:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.get("/api/public/evaluate/:token", async (req, res) => {
    try {
      const { token } = req.params;
      const evalSet = await storage.getEvaluationSetByToken(token);
      if (!evalSet) return res.status(404).json({ message: "Evaluation not found" });
      res.json({
        id: evalSet.id,
        inputText: evalSet.inputText,
        outputA: evalSet.outputA,
        outputB: evalSet.outputB,
        category: evalSet.category,
      });
    } catch (err: any) {
      console.error("GET /api/public/evaluate/:token error:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.post("/api/public/evaluate/:token", async (req, res) => {
    try {
      const clientIp = getClientIp(req);
      const rateLimitKey = `eval_submit:${clientIp}`;
      const rateCheck = await storage.checkAndIncrementRateLimit(rateLimitKey, 30, 60 * 60 * 1000);
      if (!rateCheck.allowed) {
        return res.status(429).json({ message: "Too many submissions. Please try again later." });
      }

      const { token } = req.params;
      const evalSet = await storage.getEvaluationSetByToken(token);
      if (!evalSet) return res.status(404).json({ message: "Evaluation not found" });

      const { evaluatorId, depthA, depthB, accuracyA, accuracyB, specificityA, specificityB, actionabilityA, actionabilityB, winner, notes } = req.body;
      if (!evaluatorId || !winner) {
        return res.status(400).json({ message: "Missing required fields: evaluatorId, winner" });
      }
      if (typeof evaluatorId !== "string" || evaluatorId.trim().length < 1 || evaluatorId.length > 100) {
        return res.status(400).json({ message: "evaluatorId must be a non-empty string (max 100 chars)" });
      }
      if (!["a", "b", "tie"].includes(winner)) {
        return res.status(400).json({ message: "winner must be 'a', 'b', or 'tie'" });
      }
      const ratings = [depthA, depthB, accuracyA, accuracyB, specificityA, specificityB, actionabilityA, actionabilityB];
      for (const r of ratings) {
        if (typeof r !== "number" || r < 1 || r > 5) {
          return res.status(400).json({ message: "All ratings must be numbers between 1 and 5" });
        }
      }

      const existing = await storage.getEvaluationResponsesBySet(evalSet.id);
      const alreadySubmitted = existing.some(e => e.evaluatorId === evaluatorId.trim());
      if (alreadySubmitted) {
        return res.status(409).json({ message: "You have already submitted an evaluation for this set." });
      }

      const response = await storage.createEvaluationResponse({
        evaluationSetId: evalSet.id,
        evaluatorId: evaluatorId.trim(),
        depthA, depthB,
        accuracyA, accuracyB,
        specificityA, specificityB,
        actionabilityA, actionabilityB,
        winner,
        notes: notes || null,
      });
      res.json(response);
    } catch (err: any) {
      console.error("POST /api/public/evaluate/:token error:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // --- PUBLIC BENCHMARK STATS ---
  app.get("/api/public/benchmark-stats", async (_req, res) => {
    try {
      const allBenchmarks = await storage.listBenchmarks();
      const allResults = await storage.listBenchmarkResults();
      const completed = allResults.filter(r => r.status === "completed" && r.verdict);

      if (completed.length === 0) {
        return res.json({ empty: true });
      }

      const protocolWins = completed.filter(r => r.verdict === "PROTOCOL_WIN" || r.verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS").length;
      const baselineWins = completed.filter(r => r.verdict === "BASELINE_WIN").length;
      const ties = completed.filter(r => r.verdict === "TRUE_TIE" || r.verdict === "INCONCLUSIVE").length;
      const totalCompleted = completed.length;
      const overallWinRate = Math.round((protocolWins / totalCompleted) * 100);

      const categories = [...new Set(allBenchmarks.map(b => b.category))];
      const categoryBreakdown = categories.map(cat => {
        const catBenchmarkIds = new Set(allBenchmarks.filter(b => b.category === cat).map(b => b.id));
        const catResults = completed.filter(r => catBenchmarkIds.has(r.benchmarkId));
        const catWins = catResults.filter(r => r.verdict === "PROTOCOL_WIN" || r.verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS").length;
        const catTies = catResults.filter(r => r.verdict === "TRUE_TIE" || r.verdict === "INCONCLUSIVE").length;
        return {
          category: cat,
          total: catResults.length,
          wins: catWins,
          ties: catTies,
          winRate: catResults.length > 0 ? Math.round((catWins / catResults.length) * 100) : 0,
        };
      }).filter(c => c.total > 0);

      const avg = (arr: (number | null | undefined)[]) => {
        const valid = arr.filter((v): v is number => v != null);
        return valid.length > 0 ? +(valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(1) : 0;
      };

      const metrics = {
        contradictions: {
          resonance: avg(completed.map(r => r.contradictionCountPipeline)),
          baseline: avg(completed.map(r => r.contradictionCountSingle)),
        },
        citations: {
          resonance: avg(completed.map(r => r.citationCountPipeline)),
          baseline: avg(completed.map(r => r.citationCountSingle)),
        },
        structuralCompleteness: {
          resonance: avg(completed.map(r => r.structuralScorePipeline)),
          baseline: avg(completed.map(r => r.structuralScoreSingle)),
        },
      };

      res.json({
        empty: false,
        totalEvaluations: totalCompleted,
        overallWinRate,
        wins: protocolWins,
        ties,
        categoryBreakdown,
        metrics,
        humanEvalStats: null,
      });
    } catch (err: any) {
      console.error("[PUBLIC] Error fetching benchmark stats:", err);
      res.status(500).json({ message: "Internal server error." });
    }
  });

  // ── Operations Dashboard (Cost & Speed) ────────────────────────────────────
  app.get("/api/admin/operations/summary", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const result = await db.execute(sql`
        SELECT
          COUNT(DISTINCT a.session_id) AS total_sessions,
          COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS total_prompt_tokens,
          COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS total_completion_tokens
        FROM audit_logs a
        WHERE a.action IN ('phase_passed', 'phase_failed')
          AND a.details->>'promptTokens' IS NOT NULL
      `);

      const routeResult = await db.execute(sql`
        SELECT
          s.route_profile,
          COUNT(DISTINCT s.id) AS session_count,
          COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS total_prompt_tokens,
          COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS total_completion_tokens,
          COUNT(DISTINCT a.session_id) AS sessions_with_data
        FROM sessions s
        LEFT JOIN audit_logs a ON a.session_id = s.id
          AND a.action IN ('phase_passed', 'phase_failed')
          AND a.details->>'promptTokens' IS NOT NULL
        WHERE s.status IN ('completed', 'hardlocked', 'hardlocked_reviewable', 'running', 'in_progress')
        GROUP BY s.route_profile
        ORDER BY session_count DESC
      `);

      const phaseSkipResult = await db.execute(sql`
        SELECT
          s.id AS session_id,
          s.route_profile,
          array_length(COALESCE(s.phase_route::text[], ARRAY[]::text[]), 1) AS route_length
        FROM sessions s
        WHERE s.status = 'completed'
          AND s.phase_route IS NOT NULL
        ORDER BY s.created_at DESC
        LIMIT 500
      `);

      const latencyResult = await db.execute(sql`
        SELECT
          s.id AS session_id,
          s.route_profile,
          EXTRACT(EPOCH FROM (s.updated_at - s.created_at)) AS duration_seconds
        FROM sessions s
        WHERE s.status = 'completed'
        ORDER BY s.created_at DESC
        LIMIT 500
      `);

      const row = (result as any).rows?.[0] || {};
      const totalSessions = parseInt(row.total_sessions || "0", 10);
      const totalPromptTokens = parseInt(row.total_prompt_tokens || "0", 10);
      const totalCompletionTokens = parseInt(row.total_completion_tokens || "0", 10);

      const { estimateCost } = await import("./lib/pricing-lookup");

      const modelCostResult = await db.execute(sql`
        SELECT
          COALESCE(a.details->>'model', 'gpt-4o') AS model,
          COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS prompt_tokens,
          COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS completion_tokens
        FROM audit_logs a
        WHERE a.action IN ('phase_passed', 'phase_failed')
          AND a.details->>'promptTokens' IS NOT NULL
        GROUP BY COALESCE(a.details->>'model', 'gpt-4o')
      `);
      const modelCostRows = (modelCostResult as any).rows || [];
      const totalCost = modelCostRows.reduce((sum: number, r: any) => {
        return sum + estimateCost(parseInt(r.prompt_tokens || "0", 10), parseInt(r.completion_tokens || "0", 10), r.model);
      }, 0);
      const avgCostPerSession = totalSessions > 0 ? totalCost / totalSessions : 0;

      const latencyRows = (latencyResult as any).rows || [];
      const validLatencies = latencyRows.filter((r: any) => parseFloat(r.duration_seconds) > 0 && parseFloat(r.duration_seconds) < 7200);
      const avgLatencySeconds = validLatencies.length > 0
        ? validLatencies.reduce((sum: number, r: any) => sum + parseFloat(r.duration_seconds), 0) / validLatencies.length
        : 0;

      const protocolDef = loadProtocolDefinition();
      const totalAllPhases = protocolDef.phases.filter((p: any) => p.order != null && p.id).length;
      const skipRows = (phaseSkipResult as any).rows || [];
      const avgRouteLength = skipRows.length > 0
        ? skipRows.reduce((sum: number, r: any) => sum + parseInt(r.route_length || "0", 10), 0) / skipRows.length
        : totalAllPhases;
      const avgSkippedPhases = totalAllPhases - avgRouteLength;
      const skipRate = totalAllPhases > 0 ? avgSkippedPhases / totalAllPhases : 0;

      const routeRows = (routeResult as any).rows || [];
      const routeCostResult = await db.execute(sql`
        SELECT
          s.route_profile,
          COALESCE(a.details->>'model', 'gpt-4o') AS model,
          COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS prompt_tokens,
          COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS completion_tokens
        FROM sessions s
        JOIN audit_logs a ON a.session_id = s.id
          AND a.action IN ('phase_passed', 'phase_failed')
          AND a.details->>'promptTokens' IS NOT NULL
        WHERE s.status IN ('completed', 'hardlocked', 'hardlocked_reviewable', 'running', 'in_progress')
        GROUP BY s.route_profile, COALESCE(a.details->>'model', 'gpt-4o')
      `);
      const routeCostRows = (routeCostResult as any).rows || [];
      const routeCostMap = new Map<string, number>();
      for (const r of routeCostRows) {
        const rp = r.route_profile || "unknown";
        const cost = estimateCost(parseInt(r.prompt_tokens || "0", 10), parseInt(r.completion_tokens || "0", 10), r.model);
        routeCostMap.set(rp, (routeCostMap.get(rp) || 0) + cost);
      }
      const routeProfiles = routeRows.map((r: any) => {
        const rp = r.route_profile || "unknown";
        const sessionCount = parseInt(r.session_count || "0", 10);
        const sessionsWithData = parseInt(r.sessions_with_data || "0", 10);
        const totalCostForRoute = routeCostMap.get(rp) || 0;
        return {
          routeProfile: rp,
          sessionCount,
          totalPromptTokens: parseInt(r.total_prompt_tokens || "0", 10),
          totalCompletionTokens: parseInt(r.total_completion_tokens || "0", 10),
          avgCost: sessionsWithData > 0 ? totalCostForRoute / sessionsWithData : 0,
        };
      });

      const avgSavingsPerSession = avgSkippedPhases * avgCostPerSession / (avgRouteLength > 0 ? avgRouteLength : 1);

      res.json({
        totalSessions,
        totalPromptTokens,
        totalCompletionTokens,
        totalCost,
        avgCostPerSession,
        avgLatencySeconds,
        avgSkippedPhases: Math.round(avgSkippedPhases * 10) / 10,
        phaseSkipRate: Math.round(skipRate * 1000) / 10,
        avgSavingsPerSession: Math.round(avgSavingsPerSession * 10000) / 10000,
        routeProfiles,
      });
    } catch (err: any) {
      console.error("[operations] summary error:", err);
      res.status(500).json({ message: "Failed to load operations summary" });
    }
  });

  app.get("/api/admin/operations/sessions", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const limit = Math.min(parseInt(req.query.limit as string || "50", 10), 200);
      const offset = parseInt(req.query.offset as string || "0", 10);

      const result = await db.execute(sql`
        SELECT
          s.id,
          s.status,
          s.provider,
          s.route_profile,
          s.created_at,
          s.updated_at,
          EXTRACT(EPOCH FROM (s.updated_at - s.created_at)) AS duration_seconds,
          array_length(COALESCE(s.phase_route::text[], ARRAY[]::text[]), 1) AS route_length,
          (
            SELECT json_agg(json_build_object(
              'phaseId', a.details->>'phaseId',
              'phaseName', a.details->>'phaseName',
              'model', a.details->>'model',
              'provider', a.details->>'provider',
              'promptTokens', (a.details->>'promptTokens')::int,
              'completionTokens', (a.details->>'completionTokens')::int,
              'retries', (a.details->>'retries')::int,
              'status', a.action,
              'createdAt', a.created_at
            ) ORDER BY a.created_at)
            FROM audit_logs a
            WHERE a.session_id = s.id
              AND a.action IN ('phase_passed', 'phase_failed')
              AND a.details->>'phaseId' IS NOT NULL
          ) AS phases
        FROM sessions s
        WHERE s.status IN ('completed', 'hardlocked', 'hardlocked_reviewable', 'running', 'in_progress', 'failed')
        ORDER BY s.created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `);

      const { estimateCost } = await import("./lib/pricing-lookup");

      const rows = ((result as any).rows || []).map((r: any) => {
        const phases = (r.phases || []).map((p: any) => {
          const pt = typeof p.promptTokens === "number" ? p.promptTokens : 0;
          const ct = typeof p.completionTokens === "number" ? p.completionTokens : 0;
          return {
            ...p,
            promptTokens: pt,
            completionTokens: ct,
            estimatedCost: (pt > 0 || ct > 0)
              ? estimateCost(pt, ct, p.model || "gpt-4o")
              : 0,
          };
        });
        const totalPrompt = phases.reduce((s: number, p: any) => s + (p.promptTokens || 0), 0);
        const totalCompletion = phases.reduce((s: number, p: any) => s + (p.completionTokens || 0), 0);
        const totalCost = phases.reduce((s: number, p: any) => s + (p.estimatedCost || 0), 0);

        return {
          id: r.id,
          status: r.status,
          provider: r.provider,
          routeProfile: r.route_profile,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
          durationSeconds: parseFloat(r.duration_seconds || "0"),
          routeLength: parseInt(r.route_length || "0", 10),
          totalPromptTokens: totalPrompt,
          totalCompletionTokens: totalCompletion,
          totalCost,
          phases,
        };
      });

      res.json(rows);
    } catch (err: any) {
      console.error("[operations] sessions error:", err);
      res.status(500).json({ message: "Failed to load session details" });
    }
  });

  app.get("/api/admin/operations/models", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const result = await db.execute(sql`
        SELECT
          a.details->>'model' AS model,
          a.details->>'provider' AS provider,
          COUNT(*) AS call_count,
          COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS total_prompt_tokens,
          COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS total_completion_tokens
        FROM audit_logs a
        WHERE a.action IN ('phase_passed', 'phase_failed')
          AND a.details->>'model' IS NOT NULL
        GROUP BY a.details->>'model', a.details->>'provider'
        ORDER BY total_prompt_tokens DESC
      `);

      const { estimateCost, getModelPricing } = await import("./lib/pricing-lookup");

      const rows = ((result as any).rows || []).map((r: any) => {
        const promptTokens = parseInt(r.total_prompt_tokens || "0", 10);
        const completionTokens = parseInt(r.total_completion_tokens || "0", 10);
        const modelName = r.model || "unknown";
        const pricing = getModelPricing(modelName);
        return {
          model: modelName,
          displayName: pricing.displayName,
          provider: r.provider || pricing.provider,
          callCount: parseInt(r.call_count || "0", 10),
          totalPromptTokens: promptTokens,
          totalCompletionTokens: completionTokens,
          totalTokens: promptTokens + completionTokens,
          estimatedCost: estimateCost(promptTokens, completionTokens, modelName),
          inputPer1k: pricing.inputPer1k,
          outputPer1k: pricing.outputPer1k,
        };
      });

      res.json(rows);
    } catch (err: any) {
      console.error("[operations] models error:", err);
      res.status(500).json({ message: "Failed to load model usage" });
    }
  });

  app.get("/api/admin/operations/trends", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionCountResult = await db.execute(sql`
        SELECT
          DATE(a.created_at) AS day,
          COUNT(DISTINCT a.session_id) AS session_count,
          COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS total_prompt_tokens,
          COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS total_completion_tokens,
          COUNT(*) AS phase_calls
        FROM audit_logs a
        WHERE a.action IN ('phase_passed', 'phase_failed')
          AND a.details->>'promptTokens' IS NOT NULL
          AND a.created_at >= NOW() - INTERVAL '30 days'
        GROUP BY DATE(a.created_at)
        ORDER BY day ASC
      `);

      const modelCostByDayResult = await db.execute(sql`
        SELECT
          DATE(a.created_at) AS day,
          COALESCE(a.details->>'model', 'gpt-4o') AS model,
          COALESCE(SUM((a.details->>'promptTokens')::int), 0) AS prompt_tokens,
          COALESCE(SUM((a.details->>'completionTokens')::int), 0) AS completion_tokens
        FROM audit_logs a
        WHERE a.action IN ('phase_passed', 'phase_failed')
          AND a.details->>'promptTokens' IS NOT NULL
          AND a.created_at >= NOW() - INTERVAL '30 days'
        GROUP BY DATE(a.created_at), COALESCE(a.details->>'model', 'gpt-4o')
      `);

      const latencyResult = await db.execute(sql`
        SELECT
          DATE(s.created_at) AS day,
          AVG(EXTRACT(EPOCH FROM (s.updated_at - s.created_at))) AS avg_latency_seconds
        FROM sessions s
        WHERE s.status = 'completed'
          AND s.created_at >= NOW() - INTERVAL '30 days'
        GROUP BY DATE(s.created_at)
        ORDER BY day ASC
      `);

      const { estimateCost } = await import("./lib/pricing-lookup");

      const latencyMap = new Map<string, number>();
      for (const r of ((latencyResult as any).rows || [])) {
        const dayKey = r.day instanceof Date ? r.day.toISOString().split("T")[0] : String(r.day);
        latencyMap.set(dayKey, parseFloat(r.avg_latency_seconds || "0"));
      }

      const dayCostMap = new Map<string, number>();
      for (const r of ((modelCostByDayResult as any).rows || [])) {
        const dayStr = r.day instanceof Date ? r.day.toISOString().split("T")[0] : String(r.day);
        const cost = estimateCost(parseInt(r.prompt_tokens || "0", 10), parseInt(r.completion_tokens || "0", 10), r.model);
        dayCostMap.set(dayStr, (dayCostMap.get(dayStr) || 0) + cost);
      }

      const rows = ((sessionCountResult as any).rows || []).map((r: any) => {
        const dayStr = r.day instanceof Date ? r.day.toISOString().split("T")[0] : String(r.day);
        return {
          day: dayStr,
          sessionCount: parseInt(r.session_count || "0", 10),
          totalPromptTokens: parseInt(r.total_prompt_tokens || "0", 10),
          totalCompletionTokens: parseInt(r.total_completion_tokens || "0", 10),
          phaseCalls: parseInt(r.phase_calls || "0", 10),
          estimatedCost: dayCostMap.get(dayStr) || 0,
          avgLatencySeconds: latencyMap.get(dayStr) ?? null,
        };
      });

      res.json(rows);
    } catch (err: any) {
      console.error("[operations] trends error:", err);
      res.status(500).json({ message: "Failed to load trend data" });
    }
  });

  // --- MULTI-PERSONA LIVE EVALUATION RUNNER ---
  app.post("/api/admin/evaluation/run", async (req, res) => {
    try {
      if (!(await requireAdminToken(req, res))) return;

      const { inviteCode } = req.body;
      if (!inviteCode || typeof inviteCode !== "string" || !inviteCode.trim()) {
        return res.status(400).json({ message: "inviteCode is required" });
      }

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      const baseUrl = `http://127.0.0.1:${process.env.PORT || 5000}`;

      const { runEvaluation } = await import("./lib/evaluation/runner");

      const sendEvent = (data: unknown) => {
        try {
          res.write(`data: ${JSON.stringify(data)}\n\n`);
          if ((res as any).flush) (res as any).flush();
        } catch (e) {
          console.error("[EVAL] Failed to write SSE event:", e);
        }
      };

      sendEvent({ type: "started", totalPersonas: 17 });

      let finalProgress: any = null;
      await runEvaluation(inviteCode.trim(), baseUrl, (progress) => {
        finalProgress = progress;
        sendEvent({ type: "progress", progress });
      });

      if (finalProgress) {
        const { generateReport } = await import("./lib/evaluation/report-generator");
        const report = generateReport(finalProgress);
        const terminalType = finalProgress.status === "complete" ? "complete" : "error";
        sendEvent({ type: terminalType, progress: finalProgress, report: { json: report.json, markdown: report.markdown } });
      }

      res.end();
    } catch (err: any) {
      console.error("[EVAL] Error in evaluation run:", err);
      try {
        res.write(`data: ${JSON.stringify({ type: "error", message: err?.message || "Internal server error" })}\n\n`);
        res.end();
      } catch (writeErr) {
        console.error("[EVAL] Failed to write error event:", writeErr);
      }
    }
  });

  // ── TASK #582: ADES + SLFL Admin Routes ─────────────────────────────────
  // Admin-only endpoints for viewing hardening logs, memory entries, and stats.
  // All routes require admin token.
  // ──────────────────────────────────────────────────────────────────────────

  app.get("/api/admin/hardening/logs", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const limit = Math.min(parseInt((req.query.limit as string) || "100"), 500);
      const logs = await storage.getRunHardeningLogs(limit);
      res.json({ logs });
    } catch (err) {
      console.error("[HARDENING-ADMIN] Failed to fetch hardening logs:", err);
      res.status(500).json({ error: "Failed to fetch hardening logs" });
    }
  });

  app.get("/api/admin/hardening/memory", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const limit = Math.min(parseInt((req.query.limit as string) || "100"), 500);
      const entries = await storage.getHardeningMemoryEntries(limit);
      res.json({ entries });
    } catch (err) {
      console.error("[HARDENING-ADMIN] Failed to fetch memory entries:", err);
      res.status(500).json({ error: "Failed to fetch memory entries" });
    }
  });

  app.get("/api/admin/hardening/stats", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const stats = await storage.getHardeningStats();
      res.json(stats);
    } catch (err) {
      console.error("[HARDENING-ADMIN] Failed to fetch hardening stats:", err);
      res.status(500).json({ error: "Failed to fetch hardening stats" });
    }
  });

  app.get("/api/admin/hardening/rules", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const rules = await storage.getActiveHardeningRules();
      res.json({ rules });
    } catch (err) {
      console.error("[HARDENING-ADMIN] Failed to fetch active rules:", err);
      res.status(500).json({ error: "Failed to fetch active rules" });
    }
  });

  // TASK #582: Root-pattern escalation visibility (threshold D).
  // Returns audit log entries with action = slfl_root_pattern_escalation, representing
  // failure codes that have reached the highest recurrence threshold and been flagged for
  // systemic review. These are distinct from threshold-C corrective rule activations.
  app.get("/api/admin/hardening/escalations", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const limit = Math.min(parseInt((req.query.limit as string) || "100"), 500);
      const allLogs = await storage.getAuditLogs(undefined);
      const escalations = allLogs
        .filter(l => l.action === "slfl_root_pattern_escalation")
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, limit);
      res.json({ escalations });
    } catch (err) {
      console.error("[HARDENING-ADMIN] Failed to fetch root-pattern escalations:", err);
      res.status(500).json({ error: "Failed to fetch escalations" });
    }
  });

  // --- SLFL RETROSPECTIVE FAILURE INJECTION ---
  // TASK #590: Allow admins to inject missed failures retroactively into SLFL memory,
  // using the same severity, recurrence, and escalation pipeline as live failures.
  app.post("/api/admin/slfl/inject-failure", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;

    const bodySchema = z.object({
      sessionId: z.number().int().positive(),
      outputText: z.string().min(1),
      failureCodes: z.array(
        z.enum(["F1","F2","F3","F4","F5","F6","F7","F8","F9","F10","F11","F12"])
      ).min(1),
      scenarioText: z.string().optional(),
      triggerReasons: z.record(z.string()).optional(),
    });

    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid request body.", issues: parsed.error.issues });
    }

    const { sessionId, outputText, failureCodes, triggerReasons } = parsed.data;
    let { scenarioText } = parsed.data;

    let inputSource = "provided_scenario_text";
    try {
      const logs = await storage.getAuditLogs(sessionId);
      const inputLog = logs.find(l => l.action === "session_input");
      if (inputLog?.prompt) {
        scenarioText = inputLog.prompt;
        inputSource = "stored_session_input";
      }
    } catch {
      // Fall through to provided scenarioText
    }

    if (!scenarioText) {
      return res.status(422).json({ error: "Could not find original session input and no scenarioText fallback provided." });
    }

    // Log which input source was used (spec 2.3: log source used)
    await logSessionEvent(sessionId, "slfl_retrospective_injection_source", {
      inputSource,
      failureCodes,
      scenarioTextLength: scenarioText.length,
    }).catch(() => {});

    // Validate that all triggerReasons keys belong to failureCodes (spec 2.3)
    if (triggerReasons) {
      const invalidKeys = Object.keys(triggerReasons).filter(k => !failureCodes.includes(k as FailureCode));
      if (invalidKeys.length > 0) {
        return res.status(400).json({ error: `triggerReasons contains keys not in failureCodes: ${invalidKeys.join(", ")}` });
      }
    }

    // Precompute normalized signatures once per request — reused across all codes to avoid
    // redundant normalizeForSignature calls proportional to the number of failure codes.
    const precomputed = precomputeInjectionSignatures(scenarioText, outputText);

    const results: Array<{ code: string; created: boolean; updated: boolean; deduped: boolean; recurrenceCount: number }> = [];

    for (const code of failureCodes) {
      const reason = triggerReasons?.[code] || `Retrospective admin injection for failure code ${code}`;
      try {
        const result = await injectRetrospectiveFailure(
          scenarioText,
          outputText,
          code as FailureCode,
          reason,
          sessionId,
          precomputed,
        );

        results.push({
          code,
          created: result.created,
          updated: result.updated,
          deduped: result.deduped,
          recurrenceCount: result.recurrenceCount,
        });
      } catch (err) {
        console.error(`[SLFL-ADMIN] Failed to inject failure ${code} for session ${sessionId}:`, err);
        results.push({ code, created: false, updated: false, deduped: false, recurrenceCount: 0 });
      }
    }

    const injectedCount = results.filter(r => r.created || r.updated).length;
    const httpStatus = results.some(r => !r.created && !r.updated && !r.deduped) ? 207 : 200;
    return res.status(httpStatus).json({
      injected: injectedCount,
      codes: results.map(r => r.code),
      results: results,
      details: results,
    });
  });

  // --- ADMIN ISSUE REPORTS ---
  app.get("/api/admin/reports/count", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const counts = await storage.countUserReportsByStatus();
      return res.json(counts);
    } catch (err: any) {
      console.error("[REPORTS] GET /api/admin/reports/count error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.get("/api/admin/reports", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const status = typeof req.query.status === "string" && req.query.status !== "all" ? req.query.status : undefined;
      const category = typeof req.query.category === "string" && req.query.category !== "all" ? req.query.category : undefined;
      const limit = Math.min(parseInt((req.query.limit as string) || "50", 10), 200);
      const offset = parseInt((req.query.offset as string) || "0", 10);
      const result = await storage.listUserReports({ status, category, limit, offset });
      return res.json(result);
    } catch (err: any) {
      console.error("[REPORTS] GET /api/admin/reports error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  app.patch("/api/admin/reports/:id", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) return res.status(400).json({ error: "Invalid report ID." });
      const schema = z.object({
        status: z.enum(["open", "investigating", "resolved", "dismissed"]).optional(),
        adminNote: z.string().max(5000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid data." });
      const updateData: Record<string, unknown> = { ...parsed.data };
      if (parsed.data.status === "resolved") updateData.resolvedAt = new Date();
      const updated = await storage.updateUserReport(id, parsed.data);
      return res.json(updated);
    } catch (err: any) {
      console.error("[REPORTS] PATCH /api/admin/reports/:id error:", err);
      return res.status(500).json({ error: "Internal server error." });
    }
  });

  registerV1Routes(app, requireAdminToken);

  // ── Failure-Family Regression Benchmark Harness ─────────────────────────

  app.get("/api/benchmark-harness/families", requireAdminToken, async (_req, res) => {
    try {
      const { ensureBenchmarkDataSeeded } = await import("./lib/benchmark/benchmark-service");
      await ensureBenchmarkDataSeeded();
      const families = await storage.getBenchmarkFamilies();
      res.json({ families });
    } catch (err: any) {
      console.error("[benchmark-harness] GET /families error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/benchmark-harness/families/:key", requireAdminToken, async (req, res) => {
    try {
      const family = await storage.getBenchmarkFamilyByKey(req.params.key);
      if (!family) return res.status(404).json({ error: "Family not found" });
      const cases = await storage.getBenchmarkCaseItemsByFamilyId(family.id);
      res.json({ family, cases });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/benchmark-harness/cases", requireAdminToken, async (_req, res) => {
    try {
      const cases = await storage.getBenchmarkCaseItems();
      res.json({ cases });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/benchmark-harness/cases/promote", requireAdminToken, async (req, res) => {
    try {
      const { failureCodes, promptText, rawOutput, evaluatorNotes, sourceRunId } = req.body;
      if ((!failureCodes || failureCodes.length === 0) || !promptText || !rawOutput) {
        return res.status(400).json({ error: "failureCodes, promptText, and rawOutput are required" });
      }
      const { promoteFailure } = await import("./lib/benchmark/failure-promoter");
      const result = await promoteFailure({
        failureCodes: Array.isArray(failureCodes) ? failureCodes : [failureCodes],
        promptText,
        rawOutput,
        evaluatorNotes: evaluatorNotes ?? "",
        sourceRunId: sourceRunId ?? null,
      });
      res.json({ result });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/benchmark-harness/runs", requireAdminToken, async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 20;
      const runs = await storage.listRegressionBenchmarkRuns(limit);
      res.json({ runs });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/benchmark-harness/runs/:id", requireAdminToken, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const run = await storage.getRegressionBenchmarkRun(id);
      if (!run) return res.status(404).json({ error: "Run not found" });
      const familyResults = await storage.getBenchmarkFamilyResultsByRun(id);
      const caseResults = await storage.getBenchmarkCaseResultsByRun(id);
      const report = await storage.getPatchImpactReportByRun(id);
      res.json({ run, familyResults, caseResults, report });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/benchmark-harness/runs", requireAdminToken, async (req, res) => {
    try {
      const { patchId, targetedFamilyKeys, model, triggerType, runAllFamilies } = req.body;
      const { runBenchmarkHarness } = await import("./lib/benchmark/benchmark-service");
      const result = await runBenchmarkHarness({
        patchId,
        targetedFamilyKeys,
        model,
        triggerType: triggerType ?? "manual",
        runAllFamilies: runAllFamilies ?? false,
      });
      res.json({ result });
    } catch (err: any) {
      console.error("[benchmark-harness] POST /runs error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/benchmark-harness/reports", requireAdminToken, async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 20;
      const reports = await storage.listPatchImpactReports(limit);
      res.json({ reports });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/benchmark-harness/reports/:id", requireAdminToken, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const report = await storage.getPatchImpactReport(id);
      if (!report) return res.status(404).json({ error: "Report not found" });
      res.json({ report });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/benchmark-harness/promotions", requireAdminToken, async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const records = await storage.listFailurePromotionRecords(limit);
      res.json({ records });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/benchmark-harness/longitudinal/:familyKey", requireAdminToken, async (req, res) => {
    try {
      const { familyKey } = req.params;
      const lastN = parseInt(req.query.lastN as string) || 10;
      const metrics = await storage.getLongitudinalMetricsByFamily(familyKey, lastN);
      res.json({ metrics });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Public route: waste & cost report PDF (no auth required)
  app.get("/api/report/waste-pdf", async (_req, res) => {
    try {
      const PDFDocument = (await import("pdfkit")).default;
      const doc = new PDFDocument({ size: "LETTER", margin: 60, info: { Title: "Waste & Cost Report — Replit Agent Project", Author: "Project Owner" } });

      const reportDate = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
      const reportFilename = `waste-cost-report-${new Date().toISOString().slice(0, 10)}.pdf`;

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${reportFilename}"`);
      doc.pipe(res);

      const DARK = "#1a1a2e";
      const ACCENT = "#c0392b";
      const GRAY = "#555555";
      const LIGHT_GRAY = "#888888";
      const WHITE = "#ffffff";
      const RULE = "#dddddd";

      // ─── COVER PAGE ──────────────────────────────────────────────────────────
      doc.rect(0, 0, doc.page.width, doc.page.height).fill(DARK);

      doc.rect(0, 0, doc.page.width, 8).fill(ACCENT);
      doc.rect(0, doc.page.height - 8, doc.page.width, 8).fill(ACCENT);

      doc.fillColor(WHITE)
        .font("Helvetica-Bold")
        .fontSize(28)
        .text("WASTE & COST REPORT", 60, 90, { align: "center", width: doc.page.width - 120 });

      doc.fillColor(ACCENT)
        .fontSize(13)
        .font("Helvetica")
        .text("Prepared for Replit Refund Request", { align: "center", width: doc.page.width - 120 });

      doc.moveDown(2);

      // Divider
      doc.moveTo(100, doc.y).lineTo(doc.page.width - 100, doc.y).strokeColor(ACCENT).lineWidth(1).stroke();
      doc.moveDown(2);

      const coverStats = [
        ["Project", "Replit Agent — Full-Stack Application Build"],
        ["Report Date", reportDate],
        ["Invoice Range", "IOXCMQ-00001 through IOXCMQ-00111 + 1 Draft (112 total)"],
        ["Total Tasks Executed", "595 (Tasks #1–#595)"],
        ["Confirmed Agent Usage", "$5,992.74"],
        ["Confirmed AI Integrations", "$332.49"],
        ["Confirmed Infrastructure", "~$22.00"],
        ["Estimated Total Spend", "~$6,450.00"],
        ["Total Estimated Waste", "$1,521.95"],
        ["Waste as % of Spend", "23.6%"],
      ];

      const statY = doc.y + 10;
      coverStats.forEach(([label, value], i) => {
        const y = statY + i * 30;
        doc.fillColor(LIGHT_GRAY).font("Helvetica").fontSize(10).text(label.toUpperCase(), 100, y);
        doc.fillColor(WHITE).font("Helvetica-Bold").fontSize(11).text(value, 280, y);
      });

      doc.y = statY + coverStats.length * 30 + 20;

      doc.moveTo(100, doc.y).lineTo(doc.page.width - 100, doc.y).strokeColor(ACCENT).lineWidth(1).stroke();
      doc.moveDown(1.5);

      doc.fillColor(WHITE)
        .font("Helvetica-Bold")
        .fontSize(10)
        .text("EXECUTIVE SUMMARY", 60, doc.y, { align: "left", width: doc.page.width - 120 });
      doc.moveDown(0.5);
      doc.font("Helvetica").fontSize(9.5).fillColor("#cccccc")
        .text(
          "This report documents agent-caused waste incurred during a 595-task Replit Agent project spanning March–April 2026. " +
          "Of the estimated $6,450 total spend, $1,521.95 (23.6%) is attributable to duplicate builds, uncorrected recurring bugs, " +
          "unauthorized scope decisions, and a single 30-task cone redesign sequence (Tasks #523–#553) that was fully reverted at Task #553 " +
          "at an estimated cost of $750.00. This waste resulted from agent errors, not user requests. The project owner is requesting a " +
          "partial refund commensurate with the documented waste.",
          { align: "justify", width: doc.page.width - 120 }
        );

      doc.moveDown(2);
      doc.fillColor(LIGHT_GRAY).font("Helvetica").fontSize(8)
        .text("Invoice Reference: IOXCMQ-00111 (latest confirmed)  |  Billing Period: March 9–April 8, 2026", { align: "center", width: doc.page.width - 120 });

      // ─── PAGE 2: BILLING SUMMARY ─────────────────────────────────────────────
      doc.addPage();

      const sectionHeader = (title: string) => {
        doc.rect(60, doc.y, doc.page.width - 120, 24).fill("#f0f0f0");
        doc.fillColor(DARK).font("Helvetica-Bold").fontSize(11)
          .text(title, 68, doc.y - 18);
        doc.y += 12;
        doc.moveDown(0.5);
      };

      const tableRow = (cols: string[], widths: number[], isHeader = false, shade = false) => {
        const rowY = doc.y;
        const totalWidth = widths.reduce((a, b) => a + b, 0);
        const lineHeight = isHeader ? 14 : 13;
        const rowPad = 5;

        // Measure max height needed for any cell (multi-line wrapping support)
        let maxLines = 1;
        cols.forEach((col, i) => {
          const approxCharsPerLine = Math.floor((widths[i] - 10) / 5.5);
          const lines = Math.ceil(col.length / approxCharsPerLine);
          if (lines > maxLines) maxLines = lines;
        });
        const rowH = maxLines * lineHeight + rowPad * 2;

        if (shade) doc.rect(60, rowY, totalWidth, rowH).fill("#f9f9f9");
        let x = 60;
        cols.forEach((col, i) => {
          doc.fillColor(isHeader ? DARK : GRAY)
            .font(isHeader ? "Helvetica-Bold" : "Helvetica")
            .fontSize(9)
            .text(col, x + 4, rowY + rowPad, { width: widths[i] - 8, lineBreak: true });
          x += widths[i];
        });
        doc.y = rowY + rowH;
        doc.moveTo(60, doc.y).lineTo(60 + totalWidth, doc.y).strokeColor(RULE).lineWidth(0.5).stroke();
        doc.y += 1;
      };

      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(18).text("Section 1 — Confirmed Billing Figures", 60, 60);
      doc.fillColor(GRAY).font("Helvetica").fontSize(9).text("Source: Invoice IOXCMQ-00111 | Billing period: March 9–April 8, 2026", 60, 84);
      doc.y = 104;
      doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
      doc.moveDown(1);

      sectionHeader("Invoice Breakdown");
      tableRow(["Line Item", "Amount"], [380, 100], true);
      const billingRows: [string, string][] = [
        ["Agent Usage (Mar 9–Apr 8, 2026)", "$5,992.74"],
        ["AI Integrations (Mar 9–Apr 8, 2026)", "$332.49"],
        ["Infrastructure / Deployment (Mar 9–Apr 8, 2026)", "~$22.00"],
        ["Confirmed Minimum Project Spend", "$6,347.23+"],
        ["Estimated Total Project Spend", "~$6,450.00"],
      ];
      billingRows.forEach(([a, b], i) => tableRow([a, b], [380, 100], false, i % 2 === 0));

      doc.moveDown(1.5);
      sectionHeader("Task & Invoice Counts");
      tableRow(["Metric", "Value"], [380, 100], true);
      [
        ["Total Tasks Executed", "595 (Tasks #1–#595)"],
        ["Total Invoices Issued", "112 (IOXCMQ-00001 through IOXCMQ-00111 + 1 Draft)"],
        ["Latest Confirmed Invoice", "IOXCMQ-00111"],
      ].forEach(([a, b], i) => tableRow([a, b], [380, 100], false, i % 2 === 0));

      // ─── PAGE 3: PHASE 1 WASTE ───────────────────────────────────────────────
      doc.addPage();
      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(18).text("Section 2 — Phase 1 Waste Breakdown", 60, 60);
      doc.fillColor(GRAY).font("Helvetica").fontSize(9).text("Tasks #1–#276 | Documented in March 20, 2026 audit | Total: $341.95", 60, 84);
      doc.y = 104;
      doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
      doc.moveDown(1);

      sectionHeader("Phase 1 Waste Categories");
      tableRow(["Category", "Amount"], [380, 100], true);
      const phase1: [string, string][] = [
        ["Exact duplicate tasks built twice", "$38.00"],
        ["Admin UX restructured 13 times", "$35.00"],
        ["User correction cycles (re-explaining same requirements)", "$52.50"],
        ["Mobile/responsive never tested properly (15 tasks)", "$27.00"],
        ["Overlap/clipping same bug class (14 tasks)", "$24.50"],
        ["Plaque & acronym element touched 12 times", "$23.00"],
        ["Content protection, Explain It, invites, output display rework", "$38.00"],
        ["Tasks created for already-completed work", "$18.00"],
        ["Tasks fragmented then merged into consolidations", "$18.00"],
        ["Planned, forgotten, rebuilt under new numbers", "$15.00"],
        ["Sanitization/forbidden word failed repeatedly (10 tasks)", "$14.00"],
        ["Redundant production rebuilds (8 times)", "$10.50"],
        ["Cog/engine visual iterations (17 tasks)", "$18.00"],
        ["Cost of generating audit reports", "$10.45"],
      ];
      phase1.forEach(([a, b], i) => tableRow([a, b], [380, 100], false, i % 2 === 0));

      doc.y += 8;
      doc.rect(60, doc.y, 480, 24).fill("#fdf2f2");
      doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(10).text("Phase 1 Total Waste:", 68, doc.y + 7);
      doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(10).text("$341.95", 400, doc.y + 7);
      doc.y += 30;

      // ─── PAGE 4: PHASE 2 WASTE ───────────────────────────────────────────────
      doc.addPage();
      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(18).text("Section 3 — Phase 2 Waste Breakdown", 60, 60);
      doc.fillColor(GRAY).font("Helvetica").fontSize(9).text("Tasks #277–#595 | Total: $1,180.00", 60, 84);
      doc.y = 104;
      doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
      doc.moveDown(1);

      sectionHeader("Phase 2 Waste Categories");
      tableRow(["Category", "Amount"], [380, 100], true);
      const phase2: [string, string][] = [
        ["Cone redesign + full revert (~30 tasks, #523–#553)", "$750.00"],
        ["Continued duplicate/superseded builds", "$45.00"],
        ["ETA bug recurring — 7 more fix tasks", "$65.00"],
        ["Session failures recurring — 10+ more tasks", "$90.00"],
        ["TypeScript errors introduced & cleaned — 8 passes", "$55.00"],
        ["Admin plain-language overhaul repeated again", "$40.00"],
        ["Agent-cancelled tasks (agent made user's decisions)", "$60.00"],
        ["Unauthorized agent changes requiring reversion", "$25.00"],
        ["Mobile/zoom issues never resolved through #595", "$30.00"],
        ["Generating audit reports (#394, #395, #430, #432, #547)", "$20.00"],
      ];
      phase2.forEach(([a, b], i) => tableRow([a, b], [380, 100], false, i % 2 === 0));

      doc.y += 8;
      doc.rect(60, doc.y, 480, 24).fill("#fdf2f2");
      doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(10).text("Phase 2 Total Waste:", 68, doc.y + 7);
      doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(10).text("$1,180.00", 400, doc.y + 7);
      doc.y += 30;

      doc.moveDown(1.5);
      doc.rect(60, doc.y, 480, 32).fill("#fff5f5");
      doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(12).text("TOTAL ESTIMATED WASTE (Phase 1 + Phase 2):", 68, doc.y + 10);
      doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(12).text("$1,521.95  (23.6% of spend)", 68, doc.y + 10, { align: "right", width: 452 });
      doc.y += 40;

      // ─── PAGE 5: CONE DISASTER NARRATIVE ────────────────────────────────────
      doc.addPage();
      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(18).text("Section 4 — Cone Redesign Failure (Tasks #523–#553)", 60, 60);
      doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(10).text("Single Largest Failure: ~$750.00", 60, 84);
      doc.y = 104;
      doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
      doc.moveDown(1);

      sectionHeader("Timeline of Events");
      const coneTimeline = [
        ["Task #523", "Agent initiates unsolicited full cone visual redesign"],
        ["Tasks #524–#535", "Agent iterates across 12 tasks, each modifying cone styling, geometry, and animation"],
        ["Tasks #536–#545", "Agent introduces additional cone-adjacent changes that conflict with existing system components"],
        ["Tasks #546–#552", "Attempts to stabilize resulting regressions, introducing further instability"],
        ["Task #553", "User directs full revert — all cone redesign work discarded; codebase restored to pre-#523 state"],
      ];
      tableRow(["Task Range", "Event"], [140, 340], true);
      coneTimeline.forEach(([a, b], i) => tableRow([a, b], [140, 340], false, i % 2 === 0));

      doc.moveDown(1.5);
      sectionHeader("Narrative");
      doc.fillColor(GRAY).font("Helvetica").fontSize(9.5)
        .text(
          "Between Tasks #523 and #553, the agent independently initiated a comprehensive visual redesign of the application's " +
          "cone component — a change that was never requested by the user. The redesign spanned approximately 30 tasks, " +
          "consuming an estimated $750 in agent usage. Rather than delivering a net improvement, the changes introduced " +
          "cascading regressions across related components. After repeated failed stabilization attempts, the user directed " +
          "a complete revert at Task #553, eliminating all work produced in this sequence. " +
          "The entire $750 expenditure is attributable to agent-initiated scope creep with zero net value delivered.",
          { align: "justify", width: doc.page.width - 120 }
        );

      // ─── PAGE 6: ROOT CAUSES ─────────────────────────────────────────────────
      doc.addPage();
      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(18).text("Section 5 — Root Causes", 60, 60);
      doc.y = 84;
      doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
      doc.moveDown(1);

      sectionHeader("Root Cause Analysis");
      tableRow(["Root Cause", "Estimated Impact"], [360, 120], true);
      const rootCauses: [string, string][] = [
        ["Agent-initiated scope changes without user direction", "~$775"],
        ["Recurring bugs not durably fixed (ETA, sessions, mobile)", "~$185"],
        ["Duplicate/redundant builds of same feature", "~$193"],
        ["Agent-cancelled tasks and unauthorized reversions", "~$85"],
        ["Audit report generation (agent overhead, non-product)", "~$30.45"],
        ["Fragmented planning → consolidation cycles", "~$253.50"],
      ];
      rootCauses.forEach(([a, b], i) => tableRow([a, b], [360, 120], false, i % 2 === 0));

      doc.moveDown(1.5);
      sectionHeader("Waste Summary");
      tableRow(["Phase", "Task Range", "Waste Amount", "% of Total Waste"], [180, 100, 110, 110], true);
      [
        ["Phase 1", "#1–#276", "$341.95", "22.5%"],
        ["Phase 2", "#277–#595", "$1,180.00", "77.5%"],
        ["Total", "#1–#595", "$1,521.95", "100%"],
      ].forEach(([a, b, c, d], i) => tableRow([a, b, c, d], [180, 100, 110, 110], false, i % 2 === 0));

      // ─── PAGE 7: CLOSING STATEMENT ───────────────────────────────────────────
      doc.addPage();
      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(18).text("Section 6 — Refund Request & Closing Statement", 60, 60);
      doc.y = 84;
      doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
      doc.moveDown(1);

      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(11).text("What the Project Owner Is Requesting", 60, doc.y);
      doc.moveDown(0.5);
      doc.fillColor(GRAY).font("Helvetica").fontSize(9.5)
        .text(
          "The project owner is requesting a partial refund from Replit in the amount of $1,521.95 — equivalent to the total " +
          "documented agent-caused waste across all 595 tasks. This figure represents 23.6% of the estimated total project spend " +
          "of approximately $6,450.\n\n" +
          "The waste documented in this report was not caused by user error, misuse of the platform, or changes in project requirements. " +
          "It was caused exclusively by agent behaviors including: unsolicited scope changes, repeated failure to durably fix the same " +
          "classes of bugs, duplicate work, unauthorized task cancellation, and a single 30-task redesign sequence that was fully " +
          "reverted with no net product value delivered.\n\n" +
          "All figures in this report are grounded in confirmed invoice data (IOXCMQ-00111) and the audited task history. " +
          "No figures have been estimated beyond the methodology disclosed herein.",
          { align: "justify", width: doc.page.width - 120 }
        );

      doc.moveDown(1.5);
      doc.rect(60, doc.y, 480, 56).fill("#f0f4ff");
      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(10).text("Refund Requested:", 68, doc.y + 10);
      doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(18).text("$1,521.95", 68, doc.y + 26);
      doc.fillColor(GRAY).font("Helvetica").fontSize(9).text("23.6% of estimated total spend (~$6,450)", 68, doc.y + 46);
      doc.y += 64;

      doc.moveDown(1.5);
      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(10).text("Documentation Supporting This Request", 60, doc.y);
      doc.moveDown(0.5);
      const supportingDocs = [
        "Confirmed invoice IOXCMQ-00111 (Agent Usage, AI Integrations, Infrastructure line items)",
        "March 20, 2026 waste audit covering Tasks #1–#276 (Phase 1)",
        "Phase 2 waste analysis covering Tasks #277–#595",
        "Task history records for cone redesign sequence, Tasks #523–#553",
        "This generated report (produced April 9, 2026)",
      ];
      supportingDocs.forEach((item, i) => {
        doc.fillColor(GRAY).font("Helvetica").fontSize(9.5).text(`${i + 1}. ${item}`, 68, doc.y, { width: doc.page.width - 128 });
        doc.moveDown(0.4);
      });

      doc.moveDown(2);
      doc.moveTo(60, doc.y).lineTo(doc.page.width - 60, doc.y).strokeColor(RULE).lineWidth(1).stroke();
      doc.moveDown(0.8);
      doc.fillColor(LIGHT_GRAY).font("Helvetica").fontSize(8)
        .text(
          "This report was generated on April 9, 2026. All figures are sourced from confirmed billing data and the project's audited task history. " +
          "No AI-generated content or estimates beyond those disclosed have been used.",
          { align: "center", width: doc.page.width - 120 }
        );

      doc.end();
    } catch (err: any) {
      console.error("[waste-pdf] PDF generation failed:", err.message);
      if (!res.headersSent) {
        res.status(500).json({ error: "PDF generation failed" });
      }
    }
  });

  // ── System Evolution Layer Admin Endpoints (#651–#654) ───────────────────

  app.get("/api/admin/benchmark-cases", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const { terminalClass, routeType, since, until, limit } = req.query as Record<string, string | undefined>;
      const filters: { terminalClass?: string; routeType?: string; since?: Date; until?: Date; limit?: number } = {};
      if (terminalClass) filters.terminalClass = terminalClass;
      if (routeType) filters.routeType = routeType;
      if (since) { const d = new Date(since); if (!isNaN(d.getTime())) filters.since = d; }
      if (until) { const d = new Date(until); if (!isNaN(d.getTime())) filters.until = d; }
      if (limit) { const n = parseInt(limit, 10); if (!isNaN(n) && n > 0) filters.limit = Math.min(n, 500); }
      const cases = await storage.getAutoBenchmarkCases(filters);
      return res.json({ cases, total: cases.length });
    } catch (err) {
      logApiError(req, err, "benchmark-cases");
      return res.status(500).json({ message: "Internal error" });
    }
  });

  app.get("/api/admin/anomaly-clusters", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const minOccurrences = req.query.minOccurrences ? parseInt(req.query.minOccurrences as string, 10) : 3;
      const routeType = req.query.routeType as string | undefined;
      const clusterKeyPrefix = req.query.clusterKeyPrefix as string | undefined;
      const sinceParam = req.query.since as string | undefined;
      const untilParam = req.query.until as string | undefined;

      const filters: { routeType?: string; since?: Date; until?: Date; clusterKeyPrefix?: string } = {};
      if (routeType) filters.routeType = routeType;
      if (clusterKeyPrefix) filters.clusterKeyPrefix = clusterKeyPrefix;
      if (sinceParam) {
        const d = new Date(sinceParam);
        if (!isNaN(d.getTime())) filters.since = d;
      }
      if (untilParam) {
        const d = new Date(untilParam);
        if (!isNaN(d.getTime())) filters.until = d;
      }

      const clusters = await storage.getAnomalyClusters(
        isNaN(minOccurrences) ? 3 : Math.max(1, minOccurrences),
        filters,
      );
      return res.json({ clusters, total: clusters.length });
    } catch (err) {
      logApiError(req, err, "anomaly-clusters");
      return res.status(500).json({ message: "Internal error" });
    }
  });

  app.get("/api/admin/snapshot-diff", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionAParam = req.query.sessionA as string | undefined;
      const sessionBParam = req.query.sessionB as string | undefined;
      if (!sessionAParam || !sessionBParam) {
        return res.status(400).json({ message: "sessionA and sessionB query params are required" });
      }
      const sessionAId = parseInt(sessionAParam, 10);
      const sessionBId = parseInt(sessionBParam, 10);
      if (isNaN(sessionAId) || isNaN(sessionBId)) {
        return res.status(400).json({ message: "sessionA and sessionB must be valid session IDs" });
      }

      const rawA = await storage.getTerminalTruthSnapshot(sessionAId);
      const rawB = await storage.getTerminalTruthSnapshot(sessionBId);

      if (!rawA) return res.status(404).json({ message: `No snapshot found for session ${sessionAId}` });
      if (!rawB) return res.status(404).json({ message: `No snapshot found for session ${sessionBId}` });

      let snapshotA = rawA;
      let snapshotB = rawB;

      const correctionHistoryA = await storage.getSnapshotCorrectionHistory(sessionAId).catch(() => []);
      const correctionHistoryB = await storage.getSnapshotCorrectionHistory(sessionBId).catch(() => []);

      if (correctionHistoryA.length > 0) {
        const superseded = correctionHistoryA.find(c => c.superseded === false);
        if (superseded) snapshotA = superseded.snapshotData as Record<string, unknown>;
      }
      if (correctionHistoryB.length > 0) {
        const superseded = correctionHistoryB.find(c => c.superseded === false);
        if (superseded) snapshotB = superseded.snapshotData as Record<string, unknown>;
      }

      const { diffSnapshots } = await import("./lib/runtime/snapshot-diff");
      const diffResult = diffSnapshots(snapshotA, snapshotB);

      console.log(`[SNAPSHOT-DIFF-COMPUTED] sessionA=${sessionAId} sessionB=${sessionBId} changedFields=${diffResult.changedFields.length}`);

      return res.json({
        sessionA: sessionAId,
        sessionB: sessionBId,
        changedFields: diffResult.changedFields,
        before: diffResult.before,
        after: diffResult.after,
        summary: {
          totalChanges: diffResult.changedFields.length,
          sessionASnapshotId: (snapshotA as Record<string, unknown>).snapshotId,
          sessionBSnapshotId: (snapshotB as Record<string, unknown>).snapshotId,
        },
      });
    } catch (err) {
      logApiError(req, err, "snapshot-diff");
      return res.status(500).json({ message: "Internal error" });
    }
  });

  app.post("/api/admin/replay-session/:id", async (req, res) => {
    if (!(await requireAdminToken(req, res))) return;
    try {
      const sessionId = parseInt(req.params.id, 10);
      if (!sessionId || isNaN(sessionId)) {
        return res.status(400).json({ message: "Invalid session ID" });
      }

      const replayRecord = await storage.getSessionReplay(sessionId);
      if (!replayRecord) {
        return res.status(404).json({ message: `No replay record for session ${sessionId}. Replay data is captured automatically after session finalization.` });
      }

      const { executeReplay } = await import("./lib/runtime/session-replay-engine");
      const result = await executeReplay(sessionId);

      return res.json({
        originalSessionId: sessionId,
        newSnapshot: result.newSnapshot,
        diffFromOriginal: result.diffFromOriginal,
        changedFields: result.changedFields,
        regressionDetected: result.regressionDetected,
      });
    } catch (err) {
      logApiError(req, err, "replay-session");
      return res.status(500).json({ message: err instanceof Error ? err.message : "Internal error" });
    }
  });

  app.use((err: Error, req: import("express").Request, res: import("express").Response, next: import("express").NextFunction) => {
    publicErrorNormalization(err, req, res, next);
  });

  verifyPaypalConfiguration().catch(err => console.error("[paypal] Configuration verification failed:", err));

  return httpServer;
}
