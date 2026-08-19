#!/usr/bin/env tsx
import { readObserverState, writeObserverState } from "./durable-canary-observer-state";
/**
 * Fresh authenticated current-HEAD runtime canary.
 *
 * The canary is deliberately stricter than an ordinary smoke request. It proves
 * that the deployed server is running the requested commit, creates a real
 * durable session through /api/public/run, waits for a sealed publication, and
 * links the returned bytes to phase timing, model-attribution, audit, and output
 * provenance records. A 401/403, missing session, empty answer, unsealed answer,
 * missing attribution, or missing timing evidence is a hard failure.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import {
  ensureUniqueDirectory,
  getGitProvenance,
  requireCleanGit,
  requireEnv,
  sha256Text,
  utcStamp,
  writeJsonAtomic,
} from "./common";
import {
  cookieHeaderFromSetCookies,
  fetchJson,
  mergeCookieHeaders,
  readCookie,
} from "./http";
import type { SessionLivenessSnapshot } from "../../shared/session-liveness";
import { SessionPollResponseSchema } from "../../shared/session-poll-schema";
import {
  assertCollectiveCanaryComplete,
  parseCollectiveCanaryAccounting,
  type CollectiveCanaryAccounting,
} from "./collective-plan-accounting";
import {
  createFinalizationLivelockState,
  deriveFinalizationExecutionOwnership,
  observeFinalizationLivelock,
  type FinalizationLivelockState,
} from "./finalization-livelock-detector";
import {
  assessCanaryCompletionBudget,
  DEFAULT_CURRENT_HEAD_CANARY_PROMPT,
  type CanaryCompletionBudgetAssessment,
} from "./canary-completion-budget";

interface LoginResponse {
  requires2FA?: boolean;
  role?: string;
}

interface PhaseModelsResponse {
  models?: unknown;
  providers?: unknown;
  hasFallback?: unknown;
  liveness?: {
    action?: unknown;
    at?: unknown;
    ageMs?: unknown;
  } | null;
  phaseRoute?: unknown;
  collectivePlanExecution?: {
    status?: unknown;
    completedPhaseIds?: unknown;
    failedPhaseIds?: unknown;
    missingPhaseIds?: unknown;
  } | null;
  terminalization?: {
    sessionStatus?: unknown;
    publicationState?: unknown;
    outputStatus?: unknown;
    currentPhaseIndex?: unknown;
    synthesisStatus?: unknown;
    humanEvaluationRequired?: unknown;
    noUsableAnswerCode?: unknown;
    terminalStateLocked?: unknown;
    finalizationClaimedBy?: unknown;
  } | null;
}

interface AuditTraceResponse {
  persistedAuditLogs?: unknown;
  publicationState?: unknown;
  outputStatus?: unknown;
  status?: unknown;
  phaseRoute?: unknown;
  lockedRouteFamily?: unknown;
  collectivePhasePlan?: unknown;
  collectivePlanExecution?: unknown;
  phaseAccounting?: unknown;
}

interface OutputProvenanceResponse {
  publication_id?: unknown;
  output_finalization_ledger?: unknown;
}

interface RunResponse {
  sessionId?: number;
  requestId?: string;
}

interface PublicationPayload {
  content?: string | null;
  publicationId?: string | number | null;
}

interface PollResponse {
  endpointState?: "pending" | "published" | "terminal_failed" | "terminal_withheld" | "terminal_integrity_error";
  publicationState?: string | null;
  status?: string | null;
  publicResponse?: { answer?: string | null } | null;
  publication?: PublicationPayload | null;
}

export function readCanonicalPublicAnswer(poll: PollResponse | null): string {
  if (!poll?.publicResponse) return "";
  const presentation = (poll.publicResponse as { presentation?: { resolvedPublicAnswer?: unknown } | null }).presentation;
  if (typeof presentation?.resolvedPublicAnswer === "string") return presentation.resolvedPublicAnswer;
  return typeof poll.publicResponse.answer === "string" ? poll.publicResponse.answer : "";
}

interface HealthResponse {
  status?: string;
  deployedCommit?: string;
}

interface FullExportResponse {
  auditLogs?: unknown[];
  audit_logs?: unknown[];
  phaseExecutions?: unknown[];
  phase_executions?: unknown[];
  [key: string]: unknown;
}

interface TimingRecord {
  llm_duration_ms?: unknown;
  validation_duration_ms?: unknown;
  queue_wait_ms?: unknown;
  retry_backoff_ms?: unknown;
  total_phase_duration_ms?: unknown;
  [key: string]: unknown;
}

const TERMINAL_PUBLICATION_STATES = new Set(["certified", "advisory", "withheld", "failed"]);
const TERMINAL_ENDPOINT_STATES = new Set(["published", "terminal_failed", "terminal_withheld", "terminal_integrity_error"]);
const DELIVERABLE_PUBLICATION_STATES = new Set(["certified", "advisory"]);
const REQUIRED_TIMING_FIELDS = [
  "llm_duration_ms",
  "validation_duration_ms",
  "queue_wait_ms",
  "retry_backoff_ms",
  "total_phase_duration_ms",
] as const;

const baseUrl = (process.env.RESONANCE_BASE_URL ?? "http://127.0.0.1:5000").replace(/\/$/, "");
const inviteCode = requireEnv("RESONANCE_CANARY_INVITE_CODE");
const email = requireEnv("RESONANCE_ADMIN_EMAIL");
const password = requireEnv("RESONANCE_ADMIN_PASSWORD");
const totpCode = process.env.RESONANCE_ADMIN_TOTP_CODE?.trim() || undefined;
const provider = process.env.RESONANCE_CANARY_PROVIDER?.trim() || "openai";
const model = process.env.RESONANCE_CANARY_MODEL?.trim() || undefined;
// Keep the release canary a deterministic end-to-end smoke probe. Broad route
// coverage belongs in the separately authorized readiness pilot; operators may
// still opt into another canary prompt explicitly.
const canaryPrompt = process.env.RESONANCE_CANARY_PROMPT ?? DEFAULT_CURRENT_HEAD_CANARY_PROMPT;
const canaryPromptSha256 = sha256Text(canaryPrompt);
// Heartbeats diagnose stalls but may themselves be emitted by a wedged loop.
// Therefore every canary also has an absolute, operator-configurable ceiling.
const stallTimeoutMs = Number(process.env.RESONANCE_CANARY_STALL_TIMEOUT_MS ?? 180_000);
const absoluteWallTimeoutMs = Number(process.env.RESONANCE_CANARY_TIMEOUT_MS ?? 75 * 60_000);
const livenessPollMs = Number(process.env.RESONANCE_CANARY_LIVENESS_POLL_MS ?? 10_000);
const pollMs = Number(process.env.RESONANCE_CANARY_POLL_MS ?? 2_000);
const bootTimeoutMs = Number(process.env.RESONANCE_CANARY_BOOT_TIMEOUT_MS ?? 120_000);
const finalizationLivelockTimeoutMs = Number(process.env.RESONANCE_CANARY_FINALIZATION_LIVELOCK_MS ?? 90_000);
const finalizationLivelockMinimumObservations = Number(process.env.RESONANCE_CANARY_FINALIZATION_LIVELOCK_POLLS ?? 6);
const finalizationReserveMs = Number(process.env.RESONANCE_CANARY_FINALIZATION_RESERVE_MS ?? 5 * 60_000);
if (!Number.isFinite(stallTimeoutMs) || stallTimeoutMs <= 0) throw new Error("RESONANCE_CANARY_STALL_TIMEOUT_MS must be > 0");
if (!Number.isFinite(absoluteWallTimeoutMs) || absoluteWallTimeoutMs <= 0) throw new Error("RESONANCE_CANARY_TIMEOUT_MS must be > 0");
if (!Number.isFinite(livenessPollMs) || livenessPollMs <= 0) throw new Error("RESONANCE_CANARY_LIVENESS_POLL_MS must be > 0");
if (!Number.isFinite(pollMs) || pollMs <= 0) throw new Error("RESONANCE_CANARY_POLL_MS must be > 0");
if (!Number.isFinite(bootTimeoutMs) || bootTimeoutMs <= 0) throw new Error("RESONANCE_CANARY_BOOT_TIMEOUT_MS must be > 0");
if (!Number.isFinite(finalizationLivelockTimeoutMs) || finalizationLivelockTimeoutMs <= 0) throw new Error("RESONANCE_CANARY_FINALIZATION_LIVELOCK_MS must be > 0");
if (!Number.isFinite(finalizationLivelockMinimumObservations) || finalizationLivelockMinimumObservations < 2) throw new Error("RESONANCE_CANARY_FINALIZATION_LIVELOCK_POLLS must be >= 2");
if (!Number.isFinite(finalizationReserveMs) || finalizationReserveMs < 0) throw new Error("RESONANCE_CANARY_FINALIZATION_RESERVE_MS must be >= 0");

// When invoked from the readiness orchestrator (RESONANCE_ALLOW_DIRTY=1), skip
// the clean-tree check — the orchestrator already validated the tree at startup.
// When invoked standalone, the check still fires.
const _allowDirtyCanary = process.env.RESONANCE_ALLOW_DIRTY === "1";
const provenance = _allowDirtyCanary ? getGitProvenance() : requireCleanGit(getGitProvenance());
const runId = `canary-${utcStamp()}-${provenance.shortHead}`;
const outputRoot = ensureUniqueDirectory(path.resolve(
  process.env.RESONANCE_READINESS_OUTPUT_ROOT ?? "artifacts/readiness",
  runId,
));
const startedAt = new Date();
const httpLedger: Array<Record<string, unknown>> = [];
const pollTimeline: Array<Record<string, unknown>> = [];
let sessionId: number | null = null;
let requestId: string | null = null;
let finalPoll: PollResponse | null = null;
let failure: string | null = null;
let reusedInterruptedSession = false;
let lastObserverLivenessAt: string | null = null;
let csrfToken: string | null = null;
let userCookieHeader: string | null = null;
let deadlineFeasibility: CanaryCompletionBudgetAssessment | null = null;
let cleanupAttempted = false;
let cleanupSucceeded = false;
let cleanupFailure: string | null = null;
let phasePassedCount = 0;
let collectiveAccounting: CollectiveCanaryAccounting | null = null;
let phaseExecutorPassedCount = 0;
let attributedPhaseCount = 0;
let timingRecordCount = 0;
let linkedEvidence = {
  auditTrace: false,
  outputProvenance: false,
  fullExport: false,
  ownerPhaseModels: false,
  phaseTimings: false,
  modelAttribution: false,
  canonicalPublication: false,
};

function recordHttp(name: string, response: { status: number; headers: Record<string, string>; text: string }): void {
  httpLedger.push({
    name,
    at: new Date().toISOString(),
    status: response.status,
    request_id: response.headers["x-request-id"] ?? null,
    response_sha256: sha256Text(response.text),
  });
}

function writeResponse(name: string, text: string): void {
  fs.writeFileSync(path.join(outputRoot, name), text || "{}", "utf8");
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}


function timingFrom(record: Record<string, unknown>): TimingRecord | null {
  const candidates = [record.phaseTimings, record.phase_timings, record.timings, record.details];
  for (const candidate of candidates) {
    const candidateRecord = asRecord(candidate);
    if (!candidateRecord) continue;
    if (REQUIRED_TIMING_FIELDS.some((field) => field in candidateRecord)) return candidateRecord;
    const nested = asRecord(candidateRecord.phaseTimings) ?? asRecord(candidateRecord.phase_timings);
    if (nested && REQUIRED_TIMING_FIELDS.some((field) => field in nested)) return nested;
  }
  return REQUIRED_TIMING_FIELDS.some((field) => field in record) ? record : null;
}


async function waitForReadyHealth(): Promise<Awaited<ReturnType<typeof fetchJson<HealthResponse>>>> {
  const deadline = Date.now() + bootTimeoutMs;
  let lastFailure = "runtime did not accept a connection";
  while (Date.now() < deadline) {
    try {
      const response = await fetchJson<HealthResponse>(`${baseUrl}/api/health`, {
        headers: { "x-readiness-run-id": runId },
      }, 10_000);
      if (response.ok && response.json?.status === "ready") return response;
      lastFailure = `HTTP ${response.status}, status=${response.json?.status ?? "unknown"}`;
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, 2_000)));
  }
  throw new Error(`Runtime did not become ready within ${bootTimeoutMs}ms: ${lastFailure}`);
}

function parseSessionLiveness(value: unknown): SessionLivenessSnapshot | null {
  const record = asRecord(value);
  if (!record) return null;
  if (typeof record.action !== "string" || typeof record.at !== "string") return null;
  const ageMs = Number(record.ageMs);
  if (!Number.isFinite(ageMs) || ageMs < 0) return null;
  return { action: record.action, at: record.at, ageMs };
}

function assertTimingRecord(timing: TimingRecord): void {
  for (const field of REQUIRED_TIMING_FIELDS) {
    const value = timing[field];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new Error(`Phase timing field ${field} is missing, null, or invalid`);
    }
  }
  const subtotal =
    Number(timing.llm_duration_ms) +
    Number(timing.validation_duration_ms) +
    Number(timing.queue_wait_ms) +
    Number(timing.retry_backoff_ms);
  if (subtotal > Number(timing.total_phase_duration_ms) + 25) {
    throw new Error(
      `Phase timing arithmetic is inconsistent: components=${subtotal}, total=${String(timing.total_phase_duration_ms)}`,
    );
  }
}

try {
  const health = await waitForReadyHealth();
  recordHttp("health", health);
  writeResponse("01_health.json", health.text);
  if (!health.ok || health.json?.status !== "ready") {
    throw new Error(`Runtime health failed with HTTP ${health.status}`);
  }
  if (health.json.deployedCommit !== provenance.head) {
    throw new Error(
      `Runtime commit mismatch: deployed=${health.json.deployedCommit ?? "unknown"} local=${provenance.head}`,
    );
  }

  const csrfCookieHeader = cookieHeaderFromSetCookies(health.setCookies);
  csrfToken = readCookie(csrfCookieHeader, "resonance_csrf");
  if (!csrfToken) throw new Error("Health bootstrap returned no resonance_csrf cookie");

  // Exercise the same invite-code authenticated public path used by a normal
  // RESONANCE session and the benchmark collector.  Admin authentication is
  // deliberately kept in a separate cookie jar and is used only for linked
  // observability after the owner-scoped path has already succeeded.
  const redeem = await fetchJson(`${baseUrl}/api/public/invite/redeem`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": csrfToken,
      cookie: csrfCookieHeader ?? "",
      "x-readiness-run-id": runId,
    },
    body: JSON.stringify({ code: inviteCode, termsAccepted: true }),
  });
  recordHttp("invite_redeem", redeem);
  writeResponse("02_invite_redeem_response.json", redeem.text);
  if (!redeem.ok) throw new Error(`Invite authentication failed with HTTP ${redeem.status}`);
  userCookieHeader = mergeCookieHeaders(
    csrfCookieHeader,
    cookieHeaderFromSetCookies(redeem.setCookies),
  );
  if (!userCookieHeader) {
    throw new Error("Invite authentication succeeded without any usable session cookie header");
  }
  if (!readCookie(userCookieHeader, "resonance_session")) {
    throw new Error("Invite authentication succeeded without a resonance_session cookie");
  }

  const login = await fetchJson<LoginResponse>(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": csrfToken,
      cookie: csrfCookieHeader ?? "",
      "x-readiness-run-id": runId,
    },
    body: JSON.stringify({ email, password, ...(totpCode ? { totpCode } : {}) }),
  });
  recordHttp("admin_login", login);
  writeResponse("03_admin_login_response.json", login.text);
  if (!login.ok) throw new Error(`Admin authentication failed with HTTP ${login.status}`);
  if (login.json?.requires2FA === true) {
    throw new Error("Admin account requires TOTP; set RESONANCE_ADMIN_TOTP_CODE");
  }
  if (login.json?.role !== "admin") {
    throw new Error(`Canary observability account is not an admin account (role=${login.json?.role ?? "unknown"})`);
  }
  const adminCookieHeader = mergeCookieHeaders(
    csrfCookieHeader,
    cookieHeaderFromSetCookies(login.setCookies),
  );
  if (!adminCookieHeader) {
    throw new Error("Admin authentication succeeded without any usable authentication cookie header");
  }
  if (!readCookie(adminCookieHeader, "resonance_auth")) {
    throw new Error("Admin authentication succeeded without a resonance_auth cookie");
  }

  const recoveredSessionId = await recoverCurrentHeadCanarySession(
    provenance.head,
    provenance.sourceFingerprint,
    canaryPromptSha256,
    baseUrl,
  );
  if (recoveredSessionId !== null) {
    sessionId = recoveredSessionId;
    reusedInterruptedSession = true;
    const recovered = {
      sessionId,
      recovered: true,
      reason: "durable_observer_reconnected_to_existing_nonterminal_session",
      head: provenance.head,
      sourceFingerprint: provenance.sourceFingerprint,
      promptSha256: canaryPromptSha256,
    };
    writeResponse("04_run_response.json", JSON.stringify(recovered, null, 2));
    httpLedger.push({
      name: "public_run_recovered",
      at: new Date().toISOString(),
      status: 200,
      request_id: null,
      response_sha256: sha256Text(JSON.stringify(recovered)),
    });
  } else {
    const idempotencyKey = `readiness:${provenance.head}:${provenance.sourceFingerprint}:${canaryPromptSha256}`;
    const run = await fetchJson<RunResponse>(`${baseUrl}/api/public/run`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-csrf-token": csrfToken,
        cookie: userCookieHeader,
        "idempotency-key": idempotencyKey,
        "x-readiness-run-id": runId,
        "x-readiness-git-head": provenance.head,
        "x-readiness-source-fingerprint": provenance.sourceFingerprint,
      },
      body: JSON.stringify({ input: canaryPrompt, provider, ...(model ? { model } : {}) }),
    }, 60_000);
    recordHttp("public_run", run);
    writeResponse("04_run_response.json", run.text);
    requestId = run.headers["x-request-id"] ?? run.json?.requestId ?? null;
    if (!run.ok) throw new Error(`Public run failed with HTTP ${run.status}`);
    sessionId = Number(run.json?.sessionId);
    if (!Number.isFinite(sessionId) || sessionId <= 0) throw new Error("Public run returned no valid sessionId");
    await persistCurrentHeadCanarySession(provenance.head, sessionId, {
      sourceFingerprint: provenance.sourceFingerprint,
      promptSha256: canaryPromptSha256,
      baseUrl,
      runId,
      requestId,
    });
  }

  const pollingStartedAtMs = Date.now();
  let pollIndex = 0;
  let livenessPollIndex = 0;
  let nextLivenessPollAtMs = 0;
  let lastFreshLivenessObservedAtMs = pollingStartedAtMs;
  let lastLiveness: SessionLivenessSnapshot | null = null;
  let lastLivenessHttpFailure: string | null = null;
  let finalizationLivelockState: FinalizationLivelockState = createFinalizationLivelockState();

  while (true) {
    const wallElapsedMs = Date.now() - pollingStartedAtMs;
    if (wallElapsedMs >= absoluteWallTimeoutMs) {
      throw new Error(`CANARY_ABSOLUTE_WALL_TIMEOUT session=${sessionId} elapsed_ms=${wallElapsedMs} ceiling_ms=${absoluteWallTimeoutMs}`);
    }
    pollIndex += 1;
    const poll = await fetchJson<PollResponse>(
      `${baseUrl}/api/sessions/${sessionId}/public-response`,
      { headers: { cookie: userCookieHeader, "x-readiness-run-id": runId } },
      30_000,
    );
    recordHttp(`poll_${pollIndex}`, poll);
    writeResponse(`poll_${String(pollIndex).padStart(4, "0")}.json`, poll.text);
    if (poll.status === 401 || poll.status === 403) {
      throw new Error(`Authenticated poll was rejected with HTTP ${poll.status}`);
    }
    if (!poll.ok) {
      throw new Error(`PUBLIC_RESPONSE_POLL_FAILED session=${sessionId} http=${poll.status}`);
    }
    if (poll.ok && poll.json) {
      const pollContract = SessionPollResponseSchema.safeParse(poll.json);
      if (!pollContract.success) {
        throw new Error(
          `PUBLIC_RESPONSE_CONTRACT_INVALID session=${sessionId} ` +
          `${pollContract.error.issues.map((issue) => `${issue.path.join(".")}:${issue.message}`).join("; ")}`,
        );
      }
      const endpointState = poll.json.endpointState ?? null;
      const state = poll.json.publicationState ?? null;
      const answer = readCanonicalPublicAnswer(poll.json);
      const publicationContent = typeof poll.json.publication?.content === "string"
        ? poll.json.publication.content
        : "";
      pollTimeline.push({
        at: new Date().toISOString(),
        status: poll.json.status ?? null,
        endpoint_state: endpointState,
        publication_state: state,
        answer_length: answer.length,
        publication_length: publicationContent.length,
        liveness_action: lastLiveness?.action ?? null,
        liveness_age_ms: lastLiveness?.ageMs ?? null,
      });
      if (!TERMINAL_PUBLICATION_STATES.has(state ?? "") && (answer.length > 0 || publicationContent.length > 0)) {
        throw new Error(`Canonical answer bytes were exposed before sealed publication (state=${state ?? "null"})`);
      }
      finalPoll = poll.json;
      if (endpointState === "terminal_integrity_error") {
        throw new Error(`PUBLIC_RESPONSE_TERMINAL_INTEGRITY_ERROR session=${sessionId} publication_state=${state ?? "null"}`);
      }
      if (TERMINAL_ENDPOINT_STATES.has(endpointState ?? "")) break;
    }

    const nowMs = Date.now();
    if (nowMs >= nextLivenessPollAtMs) {
      livenessPollIndex += 1;
      nextLivenessPollAtMs = nowMs + livenessPollMs;
      try {
        const livenessResponse = await fetchJson<PhaseModelsResponse>(
          `${baseUrl}/api/sessions/${sessionId}/phase-models`,
          { headers: { cookie: userCookieHeader, "x-readiness-run-id": runId } },
          15_000,
        );
        recordHttp(`liveness_${livenessPollIndex}`, livenessResponse);
        writeResponse(`liveness_${String(livenessPollIndex).padStart(4, "0")}.json`, livenessResponse.text);
        if (livenessResponse.status === 401 || livenessResponse.status === 403) {
          throw new Error(`Owner liveness poll was rejected with HTTP ${livenessResponse.status}`);
        }
        if (!livenessResponse.ok || !livenessResponse.json) {
          lastLivenessHttpFailure = `HTTP ${livenessResponse.status}`;
        } else {
          lastLivenessHttpFailure = null;
          lastLiveness = parseSessionLiveness(livenessResponse.json.liveness);
          const _terminalization = livenessResponse.json.terminalization ?? null;
          const _collective = livenessResponse.json.collectivePlanExecution ?? null;
          const _completedIds = Array.isArray(_collective?.completedPhaseIds) ? _collective!.completedPhaseIds as unknown[] : null;
          const _failedIds = Array.isArray(_collective?.failedPhaseIds) ? _collective!.failedPhaseIds as unknown[] : null;
          const _missingIds = Array.isArray(_collective?.missingPhaseIds) ? _collective!.missingPhaseIds as unknown[] : null;
          const _phaseRoute = Array.isArray(livenessResponse.json.phaseRoute)
            ? livenessResponse.json.phaseRoute as unknown[]
            : null;
          const _currentPhaseIndex = typeof _terminalization?.currentPhaseIndex === "number" && Number.isInteger(_terminalization.currentPhaseIndex)
            ? _terminalization.currentPhaseIndex
            : null;
          const _finalizationClaimedBy = typeof _terminalization?.finalizationClaimedBy === "string"
            ? _terminalization.finalizationClaimedBy
            : null;
          const _executionOwnershipState = deriveFinalizationExecutionOwnership({
            livenessAction: lastLiveness?.action ?? null,
            livenessAgeMs: lastLiveness?.ageMs ?? null,
            freshnessThresholdMs: stallTimeoutMs,
            finalizationClaimedBy: _finalizationClaimedBy,
            collectivePlanExecutionStatus: typeof _collective?.status === "string" ? _collective.status : null,
            currentPhaseIndex: _currentPhaseIndex,
            plannedPhaseCount: _phaseRoute?.length ?? null,
          });
          const _livelockResult = observeFinalizationLivelock(
            finalizationLivelockState,
            {
              status: typeof _terminalization?.sessionStatus === "string" ? _terminalization.sessionStatus : null,
              publicationState: typeof _terminalization?.publicationState === "string" ? _terminalization.publicationState : null,
              synthesisStatus: typeof _terminalization?.synthesisStatus === "string" ? _terminalization.synthesisStatus : null,
              humanEvaluationRequired: _terminalization?.humanEvaluationRequired === true,
              noUsableAnswerCode: typeof _terminalization?.noUsableAnswerCode === "string" ? _terminalization.noUsableAnswerCode : null,
              collectivePlanExecutionStatus: typeof _collective?.status === "string" ? _collective.status : null,
              completedCount: _completedIds?.length ?? null,
              failedCount: _failedIds?.length ?? null,
              missingCount: _missingIds?.length ?? null,
              terminalStateLocked: _terminalization?.terminalStateLocked === true,
              finalizationClaimedBy: _finalizationClaimedBy,
              executionOwnershipState: _executionOwnershipState,
            },
            Date.now(),
            finalizationLivelockTimeoutMs,
            finalizationLivelockMinimumObservations,
          );
          finalizationLivelockState = _livelockResult;
          if (_livelockResult.liveLock) {
            throw new Error(
              `FINALIZATION_LIVELOCK session=${sessionId} unchanged_for_ms=${_livelockResult.unchangedForMs} ` +
              `observations=${_livelockResult.observationCount} fingerprint=${_livelockResult.fingerprint}`,
            );
          }
          if (lastLiveness && lastLiveness.ageMs <= stallTimeoutMs) {
            deadlineFeasibility = assessCanaryCompletionBudget({
              elapsedMs: Date.now() - pollingStartedAtMs,
              absoluteWallTimeoutMs,
              plannedPhaseCount: _phaseRoute?.length ?? 0,
              completedPhaseCount: _completedIds?.length ?? 0,
              livenessFresh: true,
              finalizationReserveMs,
            });
            if (!deadlineFeasibility.feasible) {
              throw new Error(
                `CANARY_COMPLETION_BUDGET_EXHAUSTED session=${sessionId} ` +
                `completed=${deadlineFeasibility.completedPhaseCount}/${deadlineFeasibility.plannedPhaseCount} ` +
                `elapsed_ms=${deadlineFeasibility.elapsedMs} ` +
                `projected_remaining_ms=${deadlineFeasibility.projectedRemainingMs} ` +
                `remaining_wall_ms=${deadlineFeasibility.remainingWallMs} ` +
                `absolute_ceiling_ms=${absoluteWallTimeoutMs}`,
              );
            }
            lastFreshLivenessObservedAtMs = Date.now();
            lastObserverLivenessAt = lastLiveness.at;
            await updateCurrentHeadCanaryObserver({
              head: provenance.head,
              sessionId,
              sourceFingerprint: provenance.sourceFingerprint,
              promptSha256: canaryPromptSha256,
              baseUrl,
              runId,
              requestId,
              lastObservedLivenessAt: lastObserverLivenessAt,
              terminal: false,
              lastFailure: null,
            });
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.startsWith("FINALIZATION_LIVELOCK ")) {
          throw error;
        }
        if (message.startsWith("CANARY_COMPLETION_BUDGET_EXHAUSTED ")) {
          throw error;
        }
        lastLivenessHttpFailure = message;
      }

      const sessionAgeMs = Date.now() - pollingStartedAtMs;
      const staleByServerClock = lastLiveness !== null && lastLiveness.ageMs > stallTimeoutMs;
      const noHeartbeatPastGrace = lastLiveness === null && sessionAgeMs > stallTimeoutMs;
      const livenessEndpointDark =
        lastLivenessHttpFailure !== null &&
        Date.now() - lastFreshLivenessObservedAtMs > stallTimeoutMs;

      if (staleByServerClock || noHeartbeatPastGrace || livenessEndpointDark) {
        throw new Error(
          `Canary session ${sessionId} lost durable liveness: ` +
          `last_action=${lastLiveness?.action ?? "none"} ` +
          `last_age_ms=${lastLiveness?.ageMs ?? "null"} ` +
          `stall_threshold_ms=${stallTimeoutMs} ` +
          `liveness_http=${lastLivenessHttpFailure ?? "ok"}. ` +
          `Durable-liveness freshness and the absolute canary wall-clock ceiling are independent failure criteria.`,
        );
      }
    }

    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  if (!finalPoll || !TERMINAL_ENDPOINT_STATES.has(finalPoll.endpointState ?? "")) {
    throw new Error("Canary ended without a sealed terminal publication");
  }
  await updateCurrentHeadCanaryObserver({
    head: provenance.head,
    sessionId,
    sourceFingerprint: provenance.sourceFingerprint,
    promptSha256: canaryPromptSha256,
    baseUrl,
    runId,
    requestId,
    lastObservedLivenessAt: lastObserverLivenessAt,
    terminal: true,
    lastFailure: null,
  });

  const publicationState = finalPoll.publicationState ?? "";
  if (finalPoll.endpointState !== "published" || !DELIVERABLE_PUBLICATION_STATES.has(publicationState)) {
    throw new Error(
      `Canary ended in non-deliverable endpointState=${finalPoll.endpointState ?? "missing"} ` +
      `publicationState=${publicationState || "null"}`,
    );
  }
  const answer = readCanonicalPublicAnswer(finalPoll);
  const publicationContent = typeof finalPoll.publication?.content === "string"
    ? finalPoll.publication.content
    : "";
  if (!answer.trim()) throw new Error("Canary produced an empty public answer");
  if (!publicationContent.trim()) throw new Error("Canary reached a deliverable state without a publication record");
  if (answer !== publicationContent) throw new Error("Public answer bytes do not match frozen publication bytes");

  const [audit, outputProvenance, phaseModels, fullExport] = await Promise.all([
    fetchJson<AuditTraceResponse>(`${baseUrl}/api/admin/sessions/${sessionId}/audit-trace`, {
      headers: { cookie: adminCookieHeader, "x-readiness-run-id": runId },
    }),
    fetchJson<OutputProvenanceResponse>(`${baseUrl}/api/sessions/${sessionId}/output-provenance`, {
      headers: { cookie: userCookieHeader, "x-readiness-run-id": runId },
    }),
    fetchJson<PhaseModelsResponse>(`${baseUrl}/api/sessions/${sessionId}/phase-models`, {
      headers: { cookie: userCookieHeader, "x-readiness-run-id": runId },
    }),
    fetchJson<FullExportResponse>(`${baseUrl}/api/admin/sessions/${sessionId}/full-export`, {
      headers: { cookie: adminCookieHeader, "x-readiness-run-id": runId },
    }, 60_000),
  ]);
  recordHttp("audit_trace", audit);
  recordHttp("owner_output_provenance", outputProvenance);
  recordHttp("owner_phase_models", phaseModels);
  recordHttp("full_export", fullExport);
  writeResponse("05_audit_trace.json", audit.text);
  writeResponse("06_owner_output_provenance.json", outputProvenance.text);
  writeResponse("07_owner_phase_models.json", phaseModels.text);
  writeResponse("08_full_export.json", fullExport.text);
  // audit-trace, output-provenance, and phase-models are all required — they are the
  // authoritative sources for phase attribution, ledger verification, and model coverage.
  // full-export is best-effort: sessions with status=completed_with_errors (DEGRADED_DECISION)
  // have a sealed publication ledger but the full-export endpoint historically only accepted
  // status=completed.  A 400 from full-export must not zero out the three successful
  // observability endpoints.  We record its outcome independently and only fail if the
  // three required endpoints are unavailable.
  if (!audit.ok || !audit.json || !outputProvenance.ok || !phaseModels.ok) {
    throw new Error(
      `Required linked observability failed: audit=${audit.status} provenance=${outputProvenance.status} ` +
      `phaseModels=${phaseModels.status} (export=${fullExport.status} — best-effort, not required)`,
    );
  }

  const persistedAuditLogs = Array.isArray(audit.json?.persistedAuditLogs)
    ? audit.json.persistedAuditLogs
    : [];
  const phasePassedRecords = persistedAuditLogs
    .map(asRecord)
    .filter((record): record is Record<string, unknown> => record?.action === "phase_passed");
  phasePassedCount = phasePassedRecords.length;
  if (phasePassedCount === 0) throw new Error("Audit trace contains no phase_passed record");

  // Collective readiness is based on distinct canonical logical completion,
  // never the raw count of phase_passed receipts (semantic reruns add receipts).
  collectiveAccounting = parseCollectiveCanaryAccounting(audit.json);
  assertCollectiveCanaryComplete(collectiveAccounting);

  // A few auxiliary subsystems emit phase_passed-shaped rows without going
  // through the canonical PhaseExecutor.  Timing/model attribution is required
  // only for real executor rows, identified by their stable failureLocation
  // stamp (or, for older rows, by the presence of phaseTimings).
  const phaseExecutorRecords = phasePassedRecords.filter((record) => {
    const details = asRecord(record.details);
    if (!details) return false;
    const failureLocation = asRecord(details.failureLocation);
    return failureLocation?.module === "PhaseExecutor" || asRecord(details.phaseTimings) !== null;
  });
  phaseExecutorPassedCount = phaseExecutorRecords.length;
  if (phaseExecutorPassedCount === 0) {
    throw new Error("Linked observability contains no canonical PhaseExecutor phase_passed record");
  }

  const timingRecords = phaseExecutorRecords
    .map(timingFrom)
    .filter((value): value is TimingRecord => value !== null);
  timingRecordCount = timingRecords.length;
  if (timingRecordCount !== phaseExecutorPassedCount) {
    throw new Error(
      `Canonical phase timing coverage incomplete: executor_rows=${phaseExecutorPassedCount}, timing_rows=${timingRecordCount}`,
    );
  }
  for (const timing of timingRecords) assertTimingRecord(timing);

  attributedPhaseCount = phaseExecutorRecords.filter((record) => {
    const details = asRecord(record.details) ?? record;
    const actualModel = details.actualModel ?? details.actual_model ?? details.model;
    const actualProvider = details.provider ?? details.actualProvider ?? details.actual_provider;
    const receipts = details.providerReceipts ?? details.provider_receipts;
    return typeof actualModel === "string" && actualModel.trim().length > 0 &&
      (typeof actualProvider === "string" && actualProvider.trim().length > 0) &&
      (Array.isArray(receipts) ? receipts.length > 0 : true);
  }).length;
  if (attributedPhaseCount !== phaseExecutorPassedCount) {
    throw new Error(
      `Canonical model attribution coverage incomplete: executor_rows=${phaseExecutorPassedCount}, attributed_rows=${attributedPhaseCount}`,
    );
  }

  const provenancePayload = asRecord(outputProvenance.json);
  const ownerPublicationId = provenancePayload?.publication_id;
  const polledPublicationId = finalPoll.publication?.publicationId ?? null;
  if (String(ownerPublicationId ?? "") !== String(polledPublicationId ?? "")) {
    throw new Error(
      `Owner provenance publication id mismatch: owner=${String(ownerPublicationId)} poll=${String(polledPublicationId)}`,
    );
  }
  const ownerModels = Array.isArray(phaseModels.json?.models)
    ? phaseModels.json.models.filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    : [];
  const ownerProviders = Array.isArray(phaseModels.json?.providers)
    ? phaseModels.json.providers.filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    : [];
  if (ownerModels.length < phaseExecutorPassedCount || ownerProviders.length < phaseExecutorPassedCount) {
    throw new Error(
      `Owner phase attribution coverage incomplete: executor_rows=${phaseExecutorPassedCount}, ` +
      `models=${ownerModels.length}, providers=${ownerProviders.length}`,
    );
  }

  const ledger = asRecord(provenancePayload?.output_finalization_ledger);
  if (!ledger) throw new Error("Output provenance endpoint returned no output_finalization_ledger");
  const ledgerHash = typeof ledger.final_public_body_sha256 === "string"
    ? ledger.final_public_body_sha256
    : null;
  const ledgerLength = typeof ledger.final_public_body_len === "number"
    ? ledger.final_public_body_len
    : null;
  if (!ledgerHash || ledgerHash !== sha256Text(publicationContent)) {
    throw new Error("Output finalization ledger hash does not match frozen publication bytes");
  }
  if (ledgerLength !== publicationContent.length) {
    throw new Error(
      `Output finalization ledger length mismatch: ledger=${String(ledgerLength)}, publication=${publicationContent.length}`,
    );
  }
  if (ledger.publication_state !== publicationState) {
    throw new Error(
      `Output finalization ledger publication state mismatch: ledger=${String(ledger.publication_state)}, poll=${publicationState}`,
    );
  }

  // Set each flag independently so callers can see which endpoints succeeded.
  // fullExport is best-effort (see gate comment above) — certified / advisory /
  // completed_with_errors sessions all have a sealed publication ledger even when
  // the full-export endpoint returns 4xx.
  linkedEvidence = {
    auditTrace: audit.ok && !!audit.json,
    outputProvenance: outputProvenance.ok && !!outputProvenance.json,
    fullExport: fullExport.ok && !!fullExport.json,
    ownerPhaseModels: phaseModels.ok && !!phaseModels.json,
    phaseTimings: timingRecordCount > 0,
    modelAttribution: attributedPhaseCount > 0,
    canonicalPublication: true,
  };
} catch (error) {
  failure = error instanceof Error ? error.stack ?? error.message : String(error);
  if (
    sessionId !== null &&
    userCookieHeader &&
    csrfToken &&
    !TERMINAL_ENDPOINT_STATES.has(finalPoll?.endpointState ?? "")
  ) {
    cleanupAttempted = true;
    try {
      const stop = await fetchJson(`${baseUrl}/api/public/sessions/${sessionId}/stop`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-csrf-token": csrfToken,
          cookie: userCookieHeader,
          "x-readiness-run-id": runId,
        },
        body: JSON.stringify({ reason: "readiness_canary_failed" }),
      }, 60_000);
      recordHttp("failure_cleanup_stop", stop);
      writeResponse("09_failure_cleanup_stop.json", stop.text);
      cleanupSucceeded = stop.ok;
      if (!stop.ok) cleanupFailure = `HTTP ${stop.status}: ${stop.text.slice(0, 500)}`;
    } catch (cleanupError) {
      cleanupFailure = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
    }
  }
  if (sessionId !== null) {
    try {
      await updateCurrentHeadCanaryObserver({
        head: provenance.head,
        sessionId,
        sourceFingerprint: provenance.sourceFingerprint,
        promptSha256: canaryPromptSha256,
        baseUrl,
        runId,
        requestId,
        lastObservedLivenessAt: lastObserverLivenessAt,
        terminal: cleanupSucceeded || TERMINAL_ENDPOINT_STATES.has(finalPoll?.endpointState ?? ""),
        lastFailure: cleanupFailure ? `${failure}\nCleanup failed: ${cleanupFailure}` : failure,
      });
    } catch { /* preserve original failure */ }
  }
}

const finishedAt = new Date();
const manifest = {
  schema_version: 3,
  run_id: runId,
  kind: "authenticated_current_head_canary",
  started_at: startedAt.toISOString(),
  finished_at: finishedAt.toISOString(),
  duration_ms: finishedAt.getTime() - startedAt.getTime(),
  git_head: provenance.head,
  git_tree: provenance.tree,
  git_branch: provenance.branch,
  working_tree_dirty: provenance.dirty,
  source_fingerprint: provenance.sourceFingerprint,
  base_url: baseUrl,
  provider,
  requested_model: model ?? null,
  public_authentication: "invite_code_session",
  invite_code_sha256: sha256Text(inviteCode),
  observability_authentication: "admin_account",
  request_id: requestId,
  session_id: sessionId,
  observer_reused_existing_session: reusedInterruptedSession,
  prompt_sha256: canaryPromptSha256,
  completion_budget: deadlineFeasibility,
  failure_cleanup: {
    attempted: cleanupAttempted,
    succeeded: cleanupSucceeded,
    error: cleanupFailure,
  },
  endpoint_state: finalPoll?.endpointState ?? null,
  publication_state: finalPoll?.publicationState ?? null,
  publication_id: finalPoll?.publication?.publicationId ?? null,
  public_answer_sha256: readCanonicalPublicAnswer(finalPoll) ? sha256Text(readCanonicalPublicAnswer(finalPoll)) : null,
  phase_passed_count: phasePassedCount,
  raw_phase_passed_event_count: collectiveAccounting?.rawPhasePassedEventCount ?? phasePassedCount,
  semantic_rerun_count: collectiveAccounting?.semanticRerunCount ?? 0,
  planned_phase_count: collectiveAccounting?.plannedPhaseIds.length ?? 0,
  distinct_completed_phase_count: collectiveAccounting?.completedPhaseIds.length ?? 0,
  degraded_phase_ids: collectiveAccounting?.degradedPhaseIds ?? [],
  failed_phase_ids: collectiveAccounting?.failedPhaseIds ?? [],
  missing_phase_ids: collectiveAccounting?.missingPhaseIds ?? [],
  intentionally_omitted_phase_ids: collectiveAccounting?.intentionallyOmittedPhaseIds ?? [],
  collective_execution_status: collectiveAccounting?.executionStatus ?? null,
  collective_plan_complete: collectiveAccounting?.complete ?? false,
  phase_route_matches_plan: collectiveAccounting?.routeMatchesPlan ?? false,
  phase_executor_passed_count: phaseExecutorPassedCount,
  attributed_phase_record_count: attributedPhaseCount,
  timing_record_count: timingRecordCount,
  linked_observability: linkedEvidence,
  poll_timeline: pollTimeline,
  result: failure ? "FAIL" : "PASS",
  failure,
  http_ledger: httpLedger,
};
writeJsonAtomic(path.join(outputRoot, "00_canary_manifest.json"), manifest);
console.log(JSON.stringify({ ...manifest, evidence_dir: outputRoot }, null, 2));
if (failure) process.exit(1);


interface CurrentHeadCanaryObserverPatch {
  sourceFingerprint: string;
  promptSha256: string;
  baseUrl: string;
  runId: string;
  requestId: string | null;
  lastObservedLivenessAt?: string | null;
  terminal?: boolean;
  lastFailure?: string | null;
}

export async function persistCurrentHeadCanarySession(
  head: string,
  sessionId: number,
  patch: CurrentHeadCanaryObserverPatch,
): Promise<void> {
  const now = new Date().toISOString();
  await writeObserverState({
    version: 1,
    head,
    sessionId,
    createdAt: now,
    updatedAt: now,
    sourceFingerprint: patch.sourceFingerprint,
    promptSha256: patch.promptSha256,
    baseUrl: patch.baseUrl,
    runId: patch.runId,
    requestId: patch.requestId,
    lastObservedLivenessAt: patch.lastObservedLivenessAt ?? null,
    terminal: patch.terminal ?? false,
    lastFailure: patch.lastFailure ?? null,
  });
}

export async function updateCurrentHeadCanaryObserver(args: {
  head: string;
  sessionId: number;
} & CurrentHeadCanaryObserverPatch): Promise<void> {
  const existing = await readObserverState();
  const createdAt = existing && existing.head === args.head && existing.sessionId === args.sessionId
    ? existing.createdAt
    : new Date().toISOString();
  await writeObserverState({
    version: 1,
    head: args.head,
    sessionId: args.sessionId,
    createdAt,
    updatedAt: new Date().toISOString(),
    sourceFingerprint: args.sourceFingerprint,
    promptSha256: args.promptSha256,
    baseUrl: args.baseUrl,
    runId: args.runId,
    requestId: args.requestId,
    lastObservedLivenessAt: args.lastObservedLivenessAt ?? null,
    terminal: args.terminal ?? false,
    lastFailure: args.lastFailure ?? null,
  });
}

export async function recoverCurrentHeadCanarySession(
  head: string,
  sourceFingerprint?: string,
  promptSha256?: string,
  expectedBaseUrl?: string,
): Promise<number | null> {
  const state = await readObserverState();
  if (!state || state.terminal || state.head !== head) return null;
  if (sourceFingerprint !== undefined && state.sourceFingerprint !== sourceFingerprint) return null;
  if (promptSha256 !== undefined && state.promptSha256 !== promptSha256) return null;
  if (expectedBaseUrl !== undefined && state.baseUrl !== expectedBaseUrl) return null;
  return state.sessionId;
}
