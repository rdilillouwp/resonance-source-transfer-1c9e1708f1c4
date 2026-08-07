import type { PhaseDefinition, PhaseExecutionContext, PhaseExecutionResult } from "./types";
import { validatePhaseOutput } from "./validators";
import { checkHardlockConditions } from "./hardlock-manager";
import { logRetry, logSecurityViolation, logTelemetryEvent, logSessionEvent } from "./audit-logger";
import { callModel, getFailoverProviders, isProviderCreditExhausted, isRetryableProviderError, isCreditsExhaustedError, setProviderCreditExhausted, incrementSessionAnthropicFailover, isSessionAnthropicBudgetExhausted, incrementDailyAnthropicFailover } from "./providers";
import { WorkloadClass } from "./concurrency-throttle";
import { ANTHROPIC_BUDGET_FAILOVER_MODEL } from "./providers/model-defaults";
import { resolveProviderCallTimeoutMs } from "./providers/keepalive-transport";
import type { ProviderName } from "./providers";
import { hashPrompt } from "./validators";
import { buildPhasePrompt, sanitizePriorOutput } from "./executors/phase-executor";
import {
  PACKAGING_PHASE_IDS,
  TONE_PACKAGING_HINT_SNIPPETS,
  getTonePhaseFamilySnippet,
} from "./tone-classifier";
import type { ToneCode } from "./tone-classifier";
import { FRDR_REQUIRED_HEADINGS } from "./frdr-prompt-injector";
import { detectAmbiguity } from "./ambiguity-detector";
import { buildShieldedPhasePrompt, sanitizeShieldedText } from "./shielded-prompts";
import { mapShieldedResponse } from "./shielded-mapper";
import { buildDeepShieldPrompt, assembleDeepShieldOutput, guardDeepShieldText } from "./deep-shield";
import { storage } from "../../storage";
import { ProtocolLeakageError } from "./prompt-inspector";
import { classifyCorrectionsAsExternalConstraint } from "./external-constraint-classifier";
import { detectKnowledgeGap, isAnalyticalOrInterpretivePrompt, evaluateKnowledgeGapEligibility } from "./knowledge-gap-detector";
// Task #902 — per-phase dynamic token budget (kill-switched via
// BENCH_DISABLE_DYNAMIC_TOKENS). Replaces the legacy flat 25 000 main /
// 16 000 continuation reservation that contributed to wall-clock latency
// on reasoning models.
import {
  getPhaseMaxTokenBudget,
  getContinuationTokenBudget,
} from "./phase-token-budget";
import { classifyContinuationReason } from "./continuation-reason";
import { benchKillSwitches, featureFlags } from "./feature-flags";
import {
  runValidatorFastPaths,
  phaseExpectsJson,
  fastPathToValidationResult,
  type FastPathResult,
} from "./validator-fastpath";
import { isCanonicalTerminalLockAbort } from "./session-execution-abort";

// Task #2219 — the per-call ceiling is the SSOT base of the timeout hierarchy
// (provider call < phase budget < coalescer eviction < watchdog). Derive it so
// retry's per-attempt timeout can never drift from the transport/phase ceilings.
const PHASE_CALL_TIMEOUT_MS = resolveProviderCallTimeoutMs();

// Task #1491 — exponential back-off constants for transient-error retries.
const RETRY_BACKOFF_BASE_MS = 1_000;
// Non-429 transient errors (5xx, network timeout): 30s ceiling gives providers
// adequate recovery time and spaces retries across multiple rate-limit windows.
const TRANSIENT_BACKOFF_MAX_MS = 30_000;
// Rate limit (429) windows reset on 60s boundaries. The standard transient
// backoff ceiling is far too short — all retries fire inside the same window
// and also 429. Use a 60s floor and honour the provider's Retry-After header.
export const RATE_LIMIT_BACKOFF_FLOOR_MS = 60_000;
export const RATE_LIMIT_BACKOFF_MAX_MS = 90_000;

// Task #2172 — In-process circuit breaker for (provider, model) pairs.
// After CIRCUIT_FAIL_THRESHOLD consecutive non-rate-limit/non-credit errors
// the circuit opens. All calls fail fast for CIRCUIT_RECOVERY_MS, then one
// probe is allowed through (half-open). On success the circuit closes and
// the failure counter resets.
const CIRCUIT_FAIL_THRESHOLD = 5;
const CIRCUIT_RECOVERY_MS = 60_000;
interface _CircuitState { consecutiveFails: number; openedAt: number; isOpen: boolean; }
const _circuitBreaker = new Map<string, _CircuitState>();

/**
 * Full-jitter exponential backoff for transient (non-429) provider errors.
 * Returns a value in [0, min(cap, base * 2^attempt)]. The uniform random
 * spread ensures concurrent sessions do not synchronize retries into a
 * thundering herd against an already-stressed provider.
 */
export function retryBackoffDelayMs(attempt: number, cap = TRANSIENT_BACKOFF_MAX_MS): number {
  return Math.floor(Math.random() * Math.min(cap, RETRY_BACKOFF_BASE_MS * Math.pow(2, attempt)));
}

// Task #2274 (audit) — exported so other retry loops (e.g. baseline-runner.ts,
// Task #1493) that also call isRetryableProviderError can share the SAME
// rate-limit classification instead of re-deriving it, keeping the 429 vs
// generic-transient distinction (and its backoff floor) in one place.
export function isRateLimitError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.constructor.name === "RateLimitError") return true;
  const status = (error as unknown as Record<string, unknown>).status;
  return status === 429;
}

export function rateLimitBackoffMs(error: unknown): number {
  let baseMs = RATE_LIMIT_BACKOFF_FLOOR_MS;
  if (error != null && typeof error === "object") {
    const rawHeaders = (error as Record<string, unknown>).headers;
    const retryAfterStr: unknown =
      (rawHeaders != null && typeof (rawHeaders as Record<string, unknown>).get === "function")
        ? (rawHeaders as { get(k: string): unknown }).get("retry-after")
        : (rawHeaders != null && typeof rawHeaders === "object")
          ? (rawHeaders as Record<string, unknown>)["retry-after"]
          : null;
    if (retryAfterStr != null) {
      const seconds = parseFloat(String(retryAfterStr));
      if (!isNaN(seconds) && seconds > 0) {
        baseMs = Math.min(Math.ceil(seconds) * 1_000, RATE_LIMIT_BACKOFF_MAX_MS);
      }
    }
  }
  // Add 0–15 s upward jitter to spread out synchronized retries.
  // Upward-only (never below baseMs) guarantees we always honour the provider's
  // Retry-After value while preventing N concurrent sessions from all retrying at
  // the exact same instant after a shared rate-limit window:
  //   3 sessions each 429'd at t=0 → retry at t=[60s, 75s] uniform → no storm.
  const jitterMs = Math.floor(Math.random() * 15_000);
  return Math.min(baseMs + jitterMs, RATE_LIMIT_BACKOFF_MAX_MS);
}

/**
 * Returns true when a 429 response body signals quota or billing exhaustion
 * rather than a transient rate limit. Quota-exhaustion 429s are non-transient:
 * retrying the same provider will not succeed until the billing situation is resolved.
 *
 * Distinct from isCreditsExhaustedError (which handles HTTP 400/402 billing signals).
 * This function specifically detects 429s whose body contains quota-exhaustion strings.
 */
export function isQuotaExhaustedError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const e = error as unknown as Record<string, unknown>;
  const status = e.status;
  if (status !== 429) return false;
  // Check top-level Error.message (most SDKs surface the API response body here).
  const topMsg = error.message.toLowerCase();
  // Also check nested payload fields: some providers expose .error.message or
  // .body.error.message in structured API-error objects.
  const nested = e.error as Record<string, unknown> | undefined;
  const nestedMsg = (nested?.message != null ? String(nested.message) : "").toLowerCase();
  const bodyNested = (e.body as Record<string, unknown> | undefined)?.error as Record<string, unknown> | undefined;
  const bodyMsg = (bodyNested?.message != null ? String(bodyNested.message) : "").toLowerCase();
  const allMsgs = `${topMsg} ${nestedMsg} ${bodyMsg}`;
  return (
    allMsgs.includes("exceeded your current quota") ||
    allMsgs.includes("billing_hard_limit_reached") ||
    allMsgs.includes("quota_exceeded")
  );
}

/** Thrown when a phase is cancelled because the canonical terminal lock was acquired. */
export class PhaseCancelledError extends Error {
  readonly phaseId: string;
  readonly cancelSource: string;
  constructor(phaseId: string, cancelSource: string, options?: ErrorOptions) {
    super(`Phase ${phaseId} cancelled by ${cancelSource}`, options);
    this.name = "PhaseCancelledError";
    this.phaseId = phaseId;
    this.cancelSource = cancelSource;
  }
}

export function throwIfPhaseCancelled(signal: AbortSignal | undefined, phaseId: string, source: string): void {
  if (signal?.aborted && isCanonicalTerminalLockAbort(signal.reason)) {
    throw new PhaseCancelledError(phaseId, source);
  }
}

/** Signal-aware sleep: rejects with PhaseCancelledError on canonical-terminal-lock abort. */
function sleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return new Promise<void>(resolve => setTimeout(resolve, ms));
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      const reason = signal.reason;
      if (isCanonicalTerminalLockAbort(reason)) {
        reject(new PhaseCancelledError("sleep", "sleep_aborted_before_start"));
      } else {
        reject(reason instanceof Error ? reason : new Error(String(reason)));
      }
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const reason = signal.reason;
      if (isCanonicalTerminalLockAbort(reason)) {
        reject(new PhaseCancelledError("sleep", "sleep_aborted_during_wait"));
      } else {
        reject(reason instanceof Error ? reason : new Error(String(reason)));
      }
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function _circuitKey(provider: string, model: string): string {
  return `${provider}:${model}`;
}
function _isCircuitOpen(key: string): boolean {
  const s = _circuitBreaker.get(key);
  if (!s?.isOpen) return false;
  if (Date.now() - s.openedAt >= CIRCUIT_RECOVERY_MS) {
    // Half-open: allow one probe through and reset counters.
    s.isOpen = false;
    s.consecutiveFails = 0;
    return false;
  }
  return true;
}
function _recordCircuitSuccess(key: string): void {
  const s = _circuitBreaker.get(key);
  if (s) { s.consecutiveFails = 0; s.isOpen = false; }
}
function _recordCircuitFailure(key: string, sessionId: number, phaseId: string): void {
  const s = _circuitBreaker.get(key) ?? { consecutiveFails: 0, openedAt: 0, isOpen: false };
  s.consecutiveFails += 1;
  if (!s.isOpen && s.consecutiveFails >= CIRCUIT_FAIL_THRESHOLD) {
    s.isOpen = true;
    s.openedAt = Date.now();
    console.error(
      `[circuit-breaker] Circuit opened for ${key}: ${s.consecutiveFails} consecutive` +
      ` non-transient failures. Fast-failing for ${CIRCUIT_RECOVERY_MS / 1000}s.` +
      ` session=${sessionId} phase=${phaseId}`,
    );
  }
  _circuitBreaker.set(key, s);
}

export function resetProviderCircuitBreakersForTest(): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("resetProviderCircuitBreakersForTest is only available when NODE_ENV=test");
  }
  _circuitBreaker.clear();
}

function redactId(id: string | number): string {
  const s = String(id);
  return s.length > 8 ? s.slice(0, 8) + "…" : s;
}

import { getPhaseTimingBudget } from "./phase-timing-budget";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

export class PhaseTimeoutError extends Error {
  // Task #2345 — third parameter added so the provider abort error can be
  // preserved as `cause` for diagnostics without altering the public type.
  constructor(phaseId: string, timeoutMs: number, options?: ErrorOptions) {
    super(`Phase ${phaseId} timed out after ${timeoutMs / 1000}s`, options);
    this.name = "PhaseTimeoutError";
  }
}

// Task #2345 — Lazy-factory variant of the phase-call timeout gate.
//
// DESIGN RATIONALE (replaces the old Promise.race() pattern):
//
// Old pattern:  withCallTimeout(callModel({...}), timeout, phaseId)
//   Problem:    callModel() evaluates BEFORE withCallTimeout() runs, so no
//               AbortController exists yet.  Promise.race() rejects the outer
//               promise when the timeout fires, but the HTTP request is still
//               in flight — orphaned, holding the concurrency slot, and able
//               to emit late state mutations.
//
// New pattern:  withCallTimeout(signal => callModel({...signal}), timeout, phaseId, ctx.signal)
//   Fix (1):    The AbortController exists BEFORE execute() is called, so the
//               signal reaches the provider before any HTTP bytes are sent.
//   Fix (2):    The outer promise stays pending until runningPromise settles —
//               no retry can begin while the previous provider call is alive.
//   Fix (3):    The upstream ctx.signal is composed so either source (timeout
//               or user cancellation) aborts the in-flight request.
//   Fix (4):    timedOut flag distinguishes "phase timeout" from "upstream
//               cancel" from "provider failure" without inspecting error.name.
//
// COALESCING NOTE (Option A, Task #2345 completion report):
//   Coalescing is safe without subscriber-isolation changes because:
//   (a) execution is strictly sequential within a phase attempt;
//   (b) the fingerprint includes the attempt number;
//   (c) the in-flight key is session-scoped.
//   Therefore a timed-out call is always the sole owner of its in-flight entry.
//   The coalescer is not modified by this task.
//
// PHASE-EXECUTOR EXEMPTION:
//   phase-executor.ts line 604 wraps executeWithRetry() (the entire retry loop)
//   as an event-loop/backstop timeout, not an individual provider dispatch.
//   That site is deliberately left with the old signature.  Only the four
//   callModel() sites in retry-manager.ts (lines ~935, ~1005, ~1172, ~1257)
//   are converted here.
export function withCallTimeout<T>(
  execute: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  phaseId: string,
  upstreamSignal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeoutController = new AbortController();
    let timedOut = false;
    let detachUpstream: (() => void) | null = null;

    // Compose the upstream signal into the timeout controller so either
    // source can abort the in-flight provider request.
    if (upstreamSignal) {
      if (upstreamSignal.aborted) {
        // Already cancelled before we started — abort immediately so the
        // provider call (which starts below) sees a pre-aborted signal.
        // Propagate the upstream reason so PhaseCancelledError can be
        // reconstructed from the composed signal downstream.
        timeoutController.abort(upstreamSignal.reason);
      } else {
        const onUpstreamAbort = () => { timeoutController.abort(upstreamSignal.reason); };
        upstreamSignal.addEventListener("abort", onUpstreamAbort, { once: true });
        detachUpstream = () => upstreamSignal.removeEventListener("abort", onUpstreamAbort);
      }
    }

    // Signal exists before execute() is called — the provider HTTP request
    // starts with a live AbortSignal that either the timeout or upstream can abort.
    const runningPromise = execute(timeoutController.signal);

    const timer = setTimeout(() => {
      timedOut = true;
      timeoutController.abort();
      // runningPromise will reject (AbortError) because we aborted the signal.
      // The .then() handlers below will fire when it settles and reject the
      // outer Promise with PhaseTimeoutError.  No retry begins until then.
    }, timeoutMs);

    function _cleanup(): void {
      clearTimeout(timer);
      if (detachUpstream) detachUpstream();
    }

    runningPromise.then(
      (value) => {
        _cleanup();
        if (timedOut) {
          // Timer fired in the tiny window between provider resolving and
          // clearTimeout running — timeout semantics win.
          reject(new PhaseTimeoutError(phaseId, timeoutMs));
        } else {
          resolve(value);
        }
      },
      (error) => {
        _cleanup();
        if (timedOut) {
          // Phase timeout fired first; provider rejected correctly due to abort.
          // Preserve provider error as cause for diagnostics.
          reject(new PhaseTimeoutError(phaseId, timeoutMs, { cause: error }));
        } else {
          // Either upstream-signal-driven abort (preserves AbortError semantics
          // for the caller's ctx.signal check) or a pure provider failure.
          // Rethrow as-is — the retry loop distinguishes the cases via
          // isRetryableProviderError and the ctx.signal?.aborted gate.
          reject(error);
        }
      },
    );
  });
}

async function rehydrateFullCanonicalOutputs(
  sessionId: number,
  priorOutputKeys: string[]
): Promise<Record<string, string>> {
  if (priorOutputKeys.length === 0) return {};

  const logs = await storage.getAuditLogs(sessionId);
  const rehydrated: Record<string, string> = {};

  for (const phaseId of priorOutputKeys) {
    const canonicalLog = logs.find(
      l => l.action === "phase_passed" &&
        l.details?.phaseId === phaseId
    );
    if (canonicalLog?.output) {
      rehydrated[phaseId] = canonicalLog.output;
    }
  }

  return rehydrated;
}

export interface RetryResult {
  result: PhaseExecutionResult;
  hardlocked: boolean;
  hardlockReason?: string;
  breachType?: string;
  failingRules?: { ruleId: string; ruleName: string; evidence?: string; severity: string; message?: string }[];
}

interface ParsedValidationCorrections {
  detectedPhrases: string[];
  missingHeadings: string[];
  isPhraseOnlyFix: boolean;
}

// Task #1052 step 2: shared parser used by both `buildRepairPrompt` and
// the deterministic-strip targeted-retry path so phrase classification
// stays in lockstep across both call sites.
function parseValidationCorrections(corrections: string[]): ParsedValidationCorrections {
  const detectedPhrases: string[] = [];
  const missingHeadings: string[] = [];
  let classifiedErrorCount = 0;
  for (const err of corrections) {
    const phraseMatch = err.match(/detected:\s*([^.]+)\./i);
    if (phraseMatch) {
      phraseMatch[1]
        .split(/[;,]/)
        .map(p => p.replace(/\[(?:Section 0 Global|Global Rule)\]/gi, "").trim())
        .filter(Boolean)
        .forEach(p => detectedPhrases.push(p));
      classifiedErrorCount++;
    }
    const headingMatch = err.match(/missing required heading[s]?:\s*(.+)/i);
    if (headingMatch) {
      headingMatch[1].split(/[;,]/).map(h => h.trim()).filter(Boolean).forEach(h => missingHeadings.push(h));
      classifiedErrorCount++;
    }
  }
  return {
    detectedPhrases,
    missingHeadings,
    isPhraseOnlyFix: detectedPhrases.length > 0 && classifiedErrorCount === corrections.length,
  };
}

// Task #1052 step 2: case-insensitive removal of arbitrary phrases as a
// pre-model-call deterministic fix. Used when validators report a
// phrase-only fix so we can avoid a fresh model call (and the rewrite
// inflation it tends to cause). Whitespace tightening at the end keeps
// the output looking natural after deletions.
function stripDetectedPhrases(output: string, phrases: string[]): string {
  if (phrases.length === 0) return output;
  let result = output;
  for (const phrase of phrases) {
    if (!phrase) continue;
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    result = result.replace(new RegExp(escaped, "gi"), "");
  }
  return result
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildRepairPrompt(validationErrors: string[], previousOutput: string): string {
  const errorList = validationErrors.map(e => `- ${e}`).join("\n");

  const { detectedPhrases, missingHeadings, isPhraseOnlyFix } = parseValidationCorrections(validationErrors);

  const lines = [
    "TARGETED REPAIR",
    "",
  ];

  if (isPhraseOnlyFix) {
    lines.push(
      "Your previous output contains forbidden phrases. Return your COMPLETE previous output with ONLY these phrases removed.",
      "Do NOT rewrite, reorganize, or regenerate the response. Keep all content, structure, and analysis identical.",
      "The ONLY change should be deleting the specific phrases listed below.",
      "",
      `PHRASES TO DELETE: ${detectedPhrases.map(p => `'${p}'`).join(", ")}`,
      "Do not substitute these with synonyms or rephrase surrounding sentences. Simply remove them.",
      "",
    );
  } else {
    lines.push(
      "Your previous output failed validation. Fix ONLY the specific errors listed below.",
      "Keep all existing content and structure intact. Do not rewrite sections that passed validation.",
      "Do not add commentary, preamble, or apologies.",
      "",
    );

    if (detectedPhrases.length > 0) {
      lines.push(
        `PHRASES TO REMOVE: ${detectedPhrases.map(p => `'${p}'`).join(", ")}`,
        "Do not substitute these with any synonym or closing/summary language.",
        "",
      );
    }

    if (missingHeadings.length > 0) {
      lines.push(
        `MISSING SECTIONS TO ADD: ${missingHeadings.join(", ")}`,
        "Add these sections with substantive content. Do not remove or rewrite existing sections.",
        "",
      );
    }
  }

  lines.push(
    "VALIDATION_ERRORS:",
    errorList,
    "",
    "PREVIOUS_OUTPUT:",
    previousOutput,
  );

  return lines.join("\n");
}

const SECTION_0_STRIP_PHRASES = [
  "to summarize", "in summary", "in brief", "in short",
  "in conclusion", "to wrap up", "tldr",
];

function stripForbiddenPhrases(output: string, phaseId: string): string {
  const lines = output.split("\n");
  const filtered = lines.filter(line => {
    const lower = line.toLowerCase();
    for (const phrase of SECTION_0_STRIP_PHRASES) {
      if (lower.includes(phrase)) {
        console.debug(`[sanitize] stripped line containing '${phrase}' from ${phaseId}`);
        return false;
      }
    }
    return true;
  });
  if (filtered.length === lines.length) return output;
  return filtered.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function applyShieldedMapping(output: string, ctx: PhaseExecutionContext): string {
  const assembled = assembleDeepShieldOutput(output, ctx.phaseDefinition.id, ctx.analysisType);
  return assembled.output;
}

export async function executeWithRetry(
  ctx: PhaseExecutionContext,
  phaseExecutionId: number,
  /** Task #2699 — mutable accumulator; mutated in-place at each timing site. */
  _timingAcc?: { llmMs: number; validationMs: number; backoffMs: number; queueWaitMs: number },
): Promise<RetryResult> {
  const phase = ctx.phaseDefinition;
  const moduleId = `M${String(phase.order).padStart(2, "0")}`;
  const moduleType = phase.moduleType ?? "cognition";
  const retryStrategy = phase.retryStrategy ?? "rehydrate_then_repair";

  // Task #1072 — normalize phase.retryLimit at entry. The for-loop guard
  // `attempt <= phase.retryLimit` evaluates false on the very first
  // iteration when retryLimit is undefined, NaN, or negative, which would
  // skip the model call entirely and drop straight into the silent
  // fall-through return. P7 ("What is the capital of Germany?") tripped
  // this for sid 12555: phase_1 finished with `model=""`, zero tokens, no
  // provider receipts, and no `module_completed` event. We coerce missing
  // / non-numeric / negative values to 0 (still attempts once via the
  // `attempt === 0` iteration) and emit a structured audit row so the
  // normalization is observable from the database alone.
  const rawRetryLimit: unknown = phase.retryLimit;
  let normalizedRetryLimit: number;
  if (typeof rawRetryLimit === "number" && Number.isFinite(rawRetryLimit) && rawRetryLimit >= 0) {
    normalizedRetryLimit = Math.floor(rawRetryLimit);
  } else {
    normalizedRetryLimit = 0;
  }
  if (normalizedRetryLimit !== rawRetryLimit) {
    logSessionEvent(ctx.sessionId, "phase_retry_limit_normalized", {
      phaseId: phase.id,
      phaseName: phase.name,
      routeProfile: ctx.routeProfile ?? null,
      provider: ctx.provider,
      originalRetryLimit:
        typeof rawRetryLimit === "number" && !Number.isFinite(rawRetryLimit)
          ? String(rawRetryLimit)
          : (rawRetryLimit ?? null),
      originalRetryLimitType: typeof rawRetryLimit,
      normalizedRetryLimit,
    }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
  }

  // Task #1488 — transient-error retry floor.
  //
  // When `rawRetryLimit` was missing/invalid (undefined, NaN, negative, null,
  // non-numeric) the normalization above coerces it to 0, meaning only a single
  // attempt is made. At cold-start, P1/P3 consistently hit a transient provider
  // error (429, 503, network blip) on that lone attempt, which causes a
  // FAILED_PHASE_GATE with 0 phases passing.
  //
  // Fix: when the raw value was NOT an explicit finite non-negative number
  // (i.e. it was undefined, NaN, Infinity, negative, null, or non-numeric),
  // we allow `effectiveRetryLimit` (the actual loop bound) to be bumped up
  // to TRANSIENT_RETRY_FLOOR (2 retries = 3 total attempts) if a transient
  // error is detected inside the catch block. Hard validation failures and
  // explicitly-set retryLimits (including 0, 1, or any finite non-negative
  // value) are unaffected — only missing/unset/invalid retryLimits get the
  // floor, and only when the error is classified as transient by
  // `isRetryableProviderError`.
  const TRANSIENT_RETRY_FLOOR = 2;
  // True when normalization was applied (raw value was not a valid explicit
  // finite non-negative number). Fractional values like 0.5 are treated as
  // explicit (floor is not applied) since they represent an intentional
  // configuration, even if they round down to 0 after Math.floor.
  // This is the gating condition for the transient floor.
  const rawRetryLimitWasMissing = !(
    typeof rawRetryLimit === "number" &&
    Number.isFinite(rawRetryLimit) &&
    rawRetryLimit >= 0
  );
  // Mutable effective limit — starts equal to normalizedRetryLimit, may be
  // elevated inside the catch block. All loop guards use this variable.
  let effectiveRetryLimit = normalizedRetryLimit;

  // Task #1072 — function-scoped capture of the most recent provider call
  // failure. Set inside the catch block whenever `callModel` (or its
  // failover) throws, plumbed onto every `PhaseExecutionResult` returned
  // by this function so `logPhaseExecution` can persist provider/model/
  // error class/message/attempt onto the audit row. Cleared at the top of
  // each new attempt so a successful call wipes the prior failure.
  let lastCallError: PhaseExecutionResult["callError"] | undefined;

  const buildPromptFn = buildDeepShieldPrompt;

  // Task #1325E — ContextAssembly guard: every LLM call must be traceable to a
  // ContextAssembly instance. Phase-controller always provides one; this guard
  // covers any backward-compat caller (e.g. referee re-run pre-1325E) that builds
  // a ctx without contextAssembly. We capture as a local const so TypeScript can
  // prove non-nullability — no `?? ctx.userInput` fallback is needed below.
  const ctxAssembly: import("../../../shared/types/context-assembly").ContextAssembly =
    ctx.contextAssembly ?? {
      userPrompt: ctx.userInput,
      attachedChunks: [],
      phaseSystemPrompt: "",
    };
  if (!ctx.contextAssembly) {
    // Back-fill so subsequent code paths (chunk rebuild, phaseSystemPrompt write) see it.
    (ctx as import("./types").PhaseExecutionContext).contextAssembly = ctxAssembly;
  }

  // Task #1340 — Retry-path chunk identity contract:
  // `ctx.contextAssembly.attachedChunks` is set ONCE by the phase-controller
  // via `retrieveChunksForPhase` before this function is called. The same
  // array reference is reused on every retry attempt — both in the initial
  // message-construction block below and in the `rehydrate_then_repair` retry
  // rebuild (see the analogous block inside the `attempt > 0` branch).
  // This is an intentional design choice: chunk retrieval happens upstream of
  // `executeWithRetry` and the retry manager has no retrieval callback to
  // invoke a fresh selection. The chunk set is therefore stable (frozen) for
  // the entire lifetime of a single `executeWithRetry` call. If future work
  // determines that retries should get a fresh or re-ranked chunk set, a
  // retrieval callback must be threaded through `PhaseExecutionContext` and
  // invoked at the top of the `attempt > 0` branch.

  // Task #1325E — message construction:
  // buildDeepShieldPrompt uses ctx.userInput (the adapter-transformed / enriched runtime
  // input stored by phase-controller as processedInput). This preserves full behavioral
  // parity for non-attachment sessions.
  // ctxAssembly.userPrompt holds the ORIGINAL unmodified question (audit record) and is
  // intentionally separate from the enriched prompt used for LLM message construction.
  // The assembly contributes to the SYSTEM message via attachedChunks + phaseSystemPrompt
  // (extracted below), not to the user-turn content.
  // Task #1904 — adversarial firewall context injection.
  // Read the pre-computed assessment (written at phase-0 ingress by the
  // adversarial firewall in phase-controller.ts) and inject its
  // phaseInstruction into the system prompt for medium/high severity inputs
  // so every phase challenges poisoned premises rather than reasoning from them.
  let _adversarialContext: string | undefined;
  if (phase.id !== "_baseline" && ctx.sessionId) {
    try {
      const _sessionSnap = await import("../../storage").then(m =>
        m.storage.getSession(ctx.sessionId!)
      );
      const _ai = _sessionSnap?.adaptiveIntelligence as AdaptiveIntelligenceShape | undefined;
      const _assessment = _ai?.adversarialInputAssessment as
        | import("./types").AdversarialInputAssessment
        | undefined;
      if (_assessment?.detected && _assessment.severity !== "low" && _assessment.phaseInstruction) {
        _adversarialContext = _assessment.phaseInstruction;
      }
    } catch {
      // non-blocking — proceed without adversarial context on failure
    }
  }
  // Task #2356: prefer ctx.effectiveRouteFamily (resolved by canonical authority resolver)
  // over raw ctx.domainFamily; fall back to domainFamily for sessions without the new field.
  let currentMessages = buildPromptFn(phase, ctx.userInput, ctx.priorOutputs, ctx.imageData, ctx.analysisType, ctx.routeProfile, (ctx.effectiveRouteFamily ?? ctx.domainFamily) as import("./deep-shield").DomainRouteFamily | null | undefined, _adversarialContext);

  // Task #1325E — ContextAssembly protocol (initial call):
  // (1) Extract the phase system prompt from the built messages.
  // (2) Store it in ctx.contextAssembly.phaseSystemPrompt so the assembly is the
  //     authoritative record of all three components (userPrompt / chunks / phaseSystemPrompt).
  // (3) If the assembly has attached chunks, rebuild the system message FROM the
  //     ContextAssembly fields rather than string-patching onto the existing blob.
  //     The composed order is: [CONTEXT DOCUMENTS] → phase system instructions.
  // Every LLM call is traceable to a ContextAssembly instance — ctx.contextAssembly is
  // always present (set by phase-controller even when there are no attached chunks).
  {
    const builtSystemContent = currentMessages.reduce<string>((acc, msg) => {
      if (!acc && msg.role === "system" && typeof msg.content === "string") return msg.content;
      return acc;
    }, "");
    if (ctx.contextAssembly) {
      ctx.contextAssembly.phaseSystemPrompt = builtSystemContent;
    }
    const attachedChunks = ctx.contextAssembly?.attachedChunks ?? [];
    if (attachedChunks.length > 0) {
      const { formatAttachedChunksBlock } = await import("../../../shared/types/context-assembly");
      const assembledSystem = formatAttachedChunksBlock(attachedChunks) + "\n\n---\n\n" + builtSystemContent;
      currentMessages = currentMessages.map(msg => {
        if (msg.role === "system" && typeof msg.content === "string") {
          return { ...msg, content: assembledSystem };
        }
        return msg;
      });
    }
  }

  // TASK #582: Inject SLFL hardening context block into system message before first call.
  // Rules are prepended before the existing system content so they take precedence.
  if (ctx.hardeningContextBlock && ctx.hardeningContextBlock.length > 0) {
    currentMessages = currentMessages.map(msg => {
      if (msg.role === "system" && typeof msg.content === "string") {
        return { ...msg, content: ctx.hardeningContextBlock! + "\n\n---\n\n" + msg.content };
      }
      return msg;
    });
  }

  // Task #836: append tone-driven STYLE snippets to the system message.
  // Two distinct seams — both pure delivery bias, never substantive change:
  //   (1) Packaging phases (phase_17–phase_24): TC2/TC6 packaging-family hint.
  //   (2) Factual / symbolic family phases: phase-weight delta snippet
  //       (TC1/TC7 → factual extraction phases; TC3/TC4/TC8 → symbolic
  //       interpretation phases). This is the actual CONSUMPTION of the
  //       tonePhaseWeightDeltas computed at ingress.
  try {
    const session = await storage.getSession(ctx.sessionId);
    const ai = (session?.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? {};
    const toneCode = ai.toneCodeSelected as ToneCode | undefined;
    const appendices: Array<{ snippet: string; kind: string; meta: Record<string, unknown> }> = [];

    if (PACKAGING_PHASE_IDS.has(phase.id)) {
      const hint = ai.tonePackagingFamilyHint as string | null | undefined;
      const snippet = hint ? TONE_PACKAGING_HINT_SNIPPETS[hint] : null;
      if (snippet) {
        appendices.push({
          snippet,
          kind: "tone_packaging_hint_applied",
          meta: { phaseFamily: "packaging", packagingFamilyHint: hint, toneCode },
        });
      }
    }

    if (toneCode) {
      const familySnippet = getTonePhaseFamilySnippet(toneCode, phase.id);
      if (familySnippet) {
        appendices.push({
          snippet: familySnippet,
          kind: "tone_phase_weight_hint_applied",
          meta: {
            phaseFamily:
              toneCode === "TC1" || toneCode === "TC7"
                ? "factual_extraction"
                : "symbolic_interpretation",
            toneCode,
          },
        });
      }
    }

    if (appendices.length > 0) {
      currentMessages = currentMessages.map(msg => {
        if (msg.role === "system" && typeof msg.content === "string") {
          let content = msg.content;
          for (const a of appendices) content += "\n\n" + a.snippet;
          return { ...msg, content };
        }
        return msg;
      });
      for (const a of appendices) {
        logSessionEvent(ctx.sessionId, a.kind, { phaseId: phase.id, ...a.meta }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
      }
    }
  } catch (err: unknown) {
    // Tone is advisory — never block phase execution.
    console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: tone classification failed (non-fatal):`, err instanceof Error ? err.message : String(err));
  }

  // Task #1730 (Item 2): inputContentType → Phase 1 LLM directive.
  // Runs on the INITIAL call only. The sentinel string prevents re-injection
  // when the retry loop rebuilds messages for a rehydrate_then_repair retry.
  if (phase.id === "phase_1") {
    try {
      const p1Session = await storage.getSession(ctx.sessionId);
      const p1AI = (p1Session?.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? {};
      const sessionInputContentType = p1AI.inputContentType as string | undefined;
      // Dedup detection uses the directive phrases themselves — no sentinel string
      // is included in outbound messages so LLM providers never see internal labels.
      const hasDirective = currentMessages.some(
        m => typeof m.content === "string" && (
          (m.content as string).includes("Input classification: FACTUAL") ||
          (m.content as string).includes("Input classification: INTERPRETIVE")
        ),
      );
      if (!hasDirective && (sessionInputContentType === "factual" || sessionInputContentType === "interpretive")) {
        const directiveText =
          sessionInputContentType === "factual"
            ? `Input classification: FACTUAL. Treat the user input as a factual/decision/evidence-oriented request. Avoid symbolic, metaphorical, archetypal, or emotionally interpretive framing unless the user explicitly asks for it. Prioritize concrete claims, evidence, uncertainty boundaries, and direct answerability.`
            : `Input classification: INTERPRETIVE. Treat the user input as allowing symbolic, emotional, conceptual, or meaning-centered analysis. Preserve factual accuracy where relevant, but do not force the answer into a purely factual frame when the user is asking for interpretation.`;
        currentMessages = currentMessages.map(msg => {
          if (msg.role === "system" && typeof msg.content === "string") {
            return { ...msg, content: msg.content + "\n\n" + directiveText };
          }
          return msg;
        });
        // Determine source: user_override if stored explicitly, detected_fallback if auto-detected.
        const directiveSource = (p1AI.inputContentTypeSource as string | undefined) === "user_override"
          ? "user_override"
          : "detected_fallback";
        logSessionEvent(ctx.sessionId, "input_content_type_prompt_directive_applied", {
          phaseId: phase.id,
          phaseIndex: 0,
          inputContentType: sessionInputContentType,
          source: directiveSource,
        }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: input_content_type_directive audit failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
      }
    } catch (err: unknown) {
      // Directive is advisory — never block phase execution.
      console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: input content type directive failed (non-fatal):`, err instanceof Error ? err.message : String(err));
    }
  }

  let lastOutput = "";
  let lastValidation = null;
  let retries = 0;
  let externalConstraintRetries = 0;
  let infrastructureRetries = 0;
  let lastAttemptWasInfrastructureFailure = false;
  let promptTokens = 0;
  let completionTokens = 0;
  // Task #852: per-phase ordered list of cryptographic provider receipts.
  // Each successful upstream model call (initial + continuations + failover)
  // contributes one receipt. Used by the validation harness to attest that a
  // real provider call took place, replacing inferred-from-counters logic.
  const providerReceipts: string[] = [];
  // Task #857: receipt → raw upstream response body for content-bound
  // receipts (currently only Gemini's `gemini:resp-sha256:<hex>`). Persisted
  // alongside the receipts so an auditor can re-hash the body and verify.
  const providerReceiptBodies: Record<string, string> = {};
  const pushReceipt = (id: string | undefined, body?: string): void => {
    if (typeof id === "string" && id.length > 0) {
      providerReceipts.push(id);
      if (typeof body === "string" && body.length > 0) {
        providerReceiptBodies[id] = body;
      }
    }
  };
  let model = "";
  let activeProvider: ProviderName = ctx.provider as ProviderName;
  const failoverProviders = getFailoverProviders(ctx.provider as ProviderName, ctx.userApiKey);

  // Task #1547 — If the primary provider is already runtime-marked credit-exhausted
  // before this session even makes a call, skip it proactively and start from the
  // first viable alternative. This avoids consuming a phase attempt on a known-dead
  // provider, which would waste retry budget and delay the session.
  if (isProviderCreditExhausted(activeProvider) && failoverProviders.length > 0) {
    const preSkipTarget = failoverProviders[0];
    console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: primary "${activeProvider}" pre-marked credit-exhausted — starting with "${preSkipTarget}"`);
    logSessionEvent(ctx.sessionId, "provider_primary_skipped_exhausted", {
      fromProvider: activeProvider,
      toProvider: preSkipTarget,
      timestamp: Date.now(),
    }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: provider_primary_skipped_exhausted audit failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
    activeProvider = preSkipTarget;
  }

  // Task #1052 step 2 — carried across retry-loop iterations so the
  // deterministic phrase-strip path and the post-call length guard can
  // both see the same `sanitizedLastOutput` and parsed phrase set without
  // recomputing them.
  let sanitizedLastOutputForRetry: string | null = null;
  let phraseOnlyFixForAttempt: ParsedValidationCorrections | null = null;
  // Task #1052 step 2 — discard model rewrites that exceed 1.5x the
  // previous output's length when the failure was phrase-only. Such
  // inflations indicate the model regenerated rather than deleted, and
  // we'd rather use the deterministically-stripped previous output.
  const PHRASE_FIX_LENGTH_INFLATION_THRESHOLD = 1.5;

  // Emit module_started telemetry
  logTelemetryEvent(ctx.sessionId, {
    event: "module_started",
    timestamp_ms: Date.now(),
    run_id: String(ctx.sessionId),
    module_id: moduleId,
    module_type: moduleType,
    attempt: 0,
  }).catch((e: unknown) => console.warn(`[TELEMETRY] logTelemetryEvent failed for session ${redactId(ctx.sessionId)}:`, (e instanceof Error ? e.message : String(e))));

  const AUDIT_PHASES = new Set(["phase_20", "phase_19"]);
  const AUDIT_MIN_PRIOR_OUTPUTS = 5;
  if (AUDIT_PHASES.has(phase.id)) {
    const priorKeys = Object.keys(ctx.priorOutputs).filter(k => !k.startsWith("__"));
    if (priorKeys.length < AUDIT_MIN_PRIOR_OUTPUTS) {
      const reason = `Insufficient prior outputs for ${phase.id} (got ${priorKeys.length}, need at least ${AUDIT_MIN_PRIOR_OUTPUTS}). Soft-failing to avoid hardlock on incomplete data.`;
      const prompt = currentMessages.map(m => {
        const c = typeof m.content === "string" ? m.content : m.content.map(b => b.type === "text" ? b.text : "[IMAGE]").join("\n");
        return `[${m.role.toUpperCase()}]: ${c}`;
      }).join("\n\n");

      logTelemetryEvent(ctx.sessionId, {
        event: "module_completed",
        timestamp_ms: Date.now(),
        run_id: String(ctx.sessionId),
        module_id: moduleId,
        module_type: moduleType,
        attempt: 0,
        status: "soft_fail",
        retries: 0,
        prompt_tokens: 0,
        completion_tokens: 0,
      }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));

      return {
        result: {
          phaseId: phase.id,
          phaseName: phase.name,
          status: "passed",
          output: `[SOFT FAIL] ${reason}`,
          prompt,
          promptHash: hashPrompt(prompt),
          validatorResults: {
            phaseId: phase.id,
            passed: true,
            hardlocked: false,
            rules: [],
            summary: reason,
            corrections: [],
          },
          retries: 0,
          externalConstraintRetries: 0,
          infrastructureRetries: 0,
          model: "",
          provider: ctx.provider,
          promptTokens: 0,
          completionTokens: 0,
          providerReceipts: [],
        },
        hardlocked: false,
      };
    }
  }

  for (let attempt = 0; attempt <= effectiveRetryLimit; attempt++) {
    if (ctx.signal?.aborted) {
      throw new Error(`Phase ${phase.id} aborted by signal before attempt ${attempt}`);
    }
    // Task #1072 — clear any prior call-error capture at the top of each
    // attempt; the catch block below repopulates it if this attempt also
    // throws. A successful attempt leaves it cleared so the persisted
    // result accurately reflects the last *failed* attempt only.
    lastCallError = undefined;

    if (attempt > 0) {
      let retryType: "content_failure" | "external_constraint" | "infrastructure_retry" = "content_failure";
      if (lastAttemptWasInfrastructureFailure) {
        infrastructureRetries++;
        retryType = "infrastructure_retry";
        lastAttemptWasInfrastructureFailure = false;
      } else {
        const ecResult = classifyCorrectionsAsExternalConstraint(lastValidation!.corrections);
        if (ecResult.isExternalConstraint) {
          externalConstraintRetries++;
          retryType = "external_constraint";
        }
      }
      await logRetry(ctx.sessionId, phaseExecutionId, phase.id, attempt, lastValidation!.corrections, retryType);

      const isFinalAttempt = attempt >= effectiveRetryLimit;
      const isFirstRetry = attempt === 1;

      // On the first retry with rehydrate_then_repair: restore full canonical prior outputs
      if (isFirstRetry && retryStrategy === "rehydrate_then_repair") {
        const priorPhaseIds = Object.keys(ctx.priorOutputs);
        if (priorPhaseIds.length > 0) {
          const rehydrated = await rehydrateFullCanonicalOutputs(ctx.sessionId, priorPhaseIds);
          if (Object.keys(rehydrated).length > 0) {
            // Task #1325E: use ctx.userInput (processedInput) for consistency with the initial call.
            // Task #2356: prefer effectiveRouteFamily over raw domainFamily (same as initial call).
            currentMessages = buildPromptFn(phase, ctx.userInput, rehydrated, ctx.imageData, ctx.analysisType, ctx.routeProfile, (ctx.effectiveRouteFamily ?? ctx.domainFamily) as import("./deep-shield").DomainRouteFamily | null | undefined);
            // Task #1325E — ContextAssembly protocol (rehydrate_then_repair retry):
            // Same three-step assembly as the initial call: extract the rebuilt phase
            // system prompt, write it into the assembly, then rebuild the system message
            // from ContextAssembly parts (chunks → phaseSystemPrompt). Hardening is
            // re-prepended after, preserving its highest-priority position.
            {
              const rebuintSystem = currentMessages.reduce<string>((acc, msg) => {
                if (!acc && msg.role === "system" && typeof msg.content === "string") return msg.content;
                return acc;
              }, "");
              if (ctx.contextAssembly) {
                ctx.contextAssembly.phaseSystemPrompt = rebuintSystem;
              }
              const attachedChunks = ctx.contextAssembly?.attachedChunks ?? [];
              if (attachedChunks.length > 0) {
                const { formatAttachedChunksBlock } = await import("../../../shared/types/context-assembly");
                const assembledSystem = formatAttachedChunksBlock(attachedChunks) + "\n\n---\n\n" + rebuintSystem;
                currentMessages = currentMessages.map(msg => {
                  if (msg.role === "system" && typeof msg.content === "string") {
                    return { ...msg, content: assembledSystem };
                  }
                  return msg;
                });
              }
            }
            // TASK #582: Re-inject hardening context after rehydrated rebuild on retry
            if (ctx.hardeningContextBlock && ctx.hardeningContextBlock.length > 0) {
              currentMessages = currentMessages.map(msg => {
                if (msg.role === "system" && typeof msg.content === "string") {
                  return { ...msg, content: ctx.hardeningContextBlock! + "\n\n---\n\n" + msg.content };
                }
                return msg;
              });
            }
          }
        }
      }

      const sanitizedLastOutput = guardDeepShieldText(sanitizePriorOutput(lastOutput));
      sanitizedLastOutputForRetry = sanitizedLastOutput;

      const parsedCorrections = parseValidationCorrections(lastValidation!.corrections);
      phraseOnlyFixForAttempt = parsedCorrections.isPhraseOnlyFix ? parsedCorrections : null;

      const rawRepairContent = buildRepairPrompt(lastValidation!.corrections, sanitizedLastOutput);
      const repairContent = guardDeepShieldText(rawRepairContent);
      currentMessages = [
        ...currentMessages,
        { role: "assistant" as const, content: sanitizedLastOutput },
        { role: "user" as const, content: repairContent },
      ];

      if (!isFinalAttempt) {
        logTelemetryEvent(ctx.sessionId, {
          event: "retry_scheduled",
          timestamp_ms: Date.now(),
          run_id: String(ctx.sessionId),
          module_id: moduleId,
          module_type: moduleType,
          attempt,
          validation_errors: lastValidation!.corrections,
        }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));
      }

      retries = attempt;
      await storage.updatePhaseExecution(phaseExecutionId, "retrying", retries);
    }

    const prompt = currentMessages.map(m => {
      const c = typeof m.content === "string" ? m.content : m.content.map(b => b.type === "text" ? b.text : "[IMAGE]").join("\n");
      return `[${m.role.toUpperCase()}]: ${c}`;
    }).join("\n\n");
    const promptHash = hashPrompt(prompt);

    let output = "";
    let callError: string | undefined;
    // Task #2464 — flag set to true when _isCircuitOpen fires inside the try block;
    // read by the catch-block failover gate to route to the next provider rather than
    // retrying on the open-circuited provider.  Reset each loop iteration.
    let circuitOpenForcedFailover = false;
    // Task #909 — captured once the model call (and any continuation loop)
    // settles, then read by the validator fast-path battery below to
    // classify provider-side truncation (`length` / `max_tokens`).
    // Hoisted to function scope so the deterministic-strip bypass branch
    // (Task #1052 step 2) can also stamp it without falling through to
    // the model-call try-block where the original `let` lived.
    let finishReasonForValidation: string = "stop";

    // ─── Task #1052 step 2: deterministic phrase-only retry ──────────────
    // When the prior attempt failed for phrase-only reasons, try a pure
    // string strip of the offending phrases first. If it satisfies the
    // validators, accept it and skip the model call entirely — this is
    // the common case for forbidden-phrase violations (e.g., Section 0
    // closing language) and a fresh model call frequently inflates the
    // output instead of just deleting the problem phrases.
    let strippedFallback: string | null = null;
    let bypassModelCall = false;
    if (
      attempt > 0 &&
      phraseOnlyFixForAttempt &&
      sanitizedLastOutputForRetry !== null
    ) {
      strippedFallback = stripDetectedPhrases(
        sanitizedLastOutputForRetry,
        phraseOnlyFixForAttempt.detectedPhrases,
      );
      if (strippedFallback !== sanitizedLastOutputForRetry && strippedFallback.length > 0) {
        const detValidation = validatePhaseOutput(
          strippedFallback,
          phase,
          ctx.inputContentType ?? "factual",
          ctx.analysisType,
          { shielded: true, userInput: ctx.userInput },
        );
        if (detValidation.passed) {
          output = strippedFallback;
          finishReasonForValidation = "stop";
          if (!model) model = "deterministic_strip";
          bypassModelCall = true;
          logSessionEvent(ctx.sessionId, "deterministic_phrase_strip_accepted", {
            phaseId: phase.id,
            attempt,
            phrasesStripped: phraseOnlyFixForAttempt.detectedPhrases,
            outputLength: strippedFallback.length,
          }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
        } else {
          logSessionEvent(ctx.sessionId, "deterministic_phrase_strip_rejected", {
            phaseId: phase.id,
            attempt,
            phrasesStripped: phraseOnlyFixForAttempt.detectedPhrases,
            stillFailing: detValidation.corrections.slice(0, 3),
          }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
        }
      }
    }

    if (bypassModelCall) {
      // Skip the upstream call entirely — `output` is already the
      // deterministically-cleaned previous output. Continue to the same
      // sanitize → fast-path → validate flow below; the validators will
      // re-confirm acceptance and the next iteration of the retry loop
      // exits via the `validation.passed` branch.
    } else try {
      // Task #2172 — Circuit breaker: fail fast when this (provider, model) pair
      // has accumulated consecutive non-transient failures.
      // Task #2464 — When the circuit is open, signal via circuitOpenForcedFailover
      // so the catch-block failover gate can select the next provider in the chain
      // rather than simply failing. The flag is declared in the enclosing while-loop
      // body (before this try block) so it is in scope in the catch block.
      if (_isCircuitOpen(_circuitKey(activeProvider, ctx.model ?? ""))) {
        circuitOpenForcedFailover = true;
        throw new Error(
          `[circuit-breaker] Provider circuit open for ${activeProvider}/${ctx.model ?? "unknown"}: ` +
          `failing fast after ${CIRCUIT_FAIL_THRESHOLD}+ consecutive errors`,
        );
      }
      // Task #902 — dynamic, per-phase max-token budget. Falls back to the
      // legacy flat 25 000 reservation when BENCH_DISABLE_DYNAMIC_TOKENS=1.
      // kill-switch: BENCH_DISABLE_DYNAMIC_TOKENS — see benchmarks/CONTRACT.md
      const phaseMainTokenBudget = getPhaseMaxTokenBudget(phase.id);
      // Task #2699 — capture generation start; delta is accumulated below.
      const _llmCallStart = Date.now();
      const callResult = await withCallTimeout(
        // Task #2345 — lazy factory: signal exists before callModel() starts.
        signal => callModel({
          provider: activeProvider,
          messages: currentMessages,
          model: ctx.model,
          maxTokens: phaseMainTokenBudget,
          userApiKey: ctx.userApiKey,
          skipInspection: false,
          // Task #907 — coalescing scope: phase + attempt so retries
          // remain independent samples and cross-phase prompt overlap
          // never collides on the same fingerprint.
          phaseId: phase.id,
          subcallType: "phase_main",
          attempt,
          // Task #1924 — thread complexity tier so the dispatch layer can
          // activate extended thinking (Anthropic HIGH) or o3 (OpenAI HIGH).
          governorTier: ctx.governorTier,
          // Task #2268 — per-run paid opt-in override for o3 escalation.
          reasoningEscalationOptIn: ctx.reasoningEscalationOptIn,
          // Task #2346 — repair retries (attempt > 0) are lower priority than
          // the initial phase call because they are corrective re-runs on
          // already-started sessions; they yield to fresh PHASE work from new
          // sessions in the concurrency queue.
          workloadClass: attempt > 0 ? WorkloadClass.REPAIR : WorkloadClass.PHASE,
          signal,
        }),
        PHASE_CALL_TIMEOUT_MS,
        phase.id,
        ctx.signal,
      );
      // Task #2699 — accumulate LLM generation time (provider generation only)
      // and queue-wait time (provider-slot acquisition) separately.
      // callModel returns queueWaitMs captured immediately around acquireProviderSlot;
      // we subtract it from the total callModel wall-clock to get pure generation time.
      if (_timingAcc) {
        const _totalCallMs = Date.now() - _llmCallStart;
        const _callQueueWaitMs = callResult.queueWaitMs ?? 0;
        _timingAcc.llmMs += Math.max(0, _totalCallMs - _callQueueWaitMs);
        _timingAcc.queueWaitMs += _callQueueWaitMs;
      }
      output = callResult.output;
      promptTokens += callResult.promptTokens;
      completionTokens += callResult.completionTokens;
      model = callResult.model;
      pushReceipt(callResult.providerRequestId, callResult.providerResponseBody);
      _recordCircuitSuccess(_circuitKey(activeProvider, ctx.model ?? ""));

      if (ctx.signal?.aborted) {
        throw new Error(`Phase ${phase.id} aborted by signal after model call`);
      }

      const MAX_CONTINUATIONS = 3;
      const CONTINUATION_TAIL_CHARS = 6000;
      const isTruncated = (reason: string) =>
        reason === "length" || reason === "max_tokens" || reason === "MAX_TOKENS";

      let continuationMessages = currentMessages;
      let continuations = 0;
      let lastFinishReason = callResult.finishReason;

      while (isTruncated(lastFinishReason) && continuations < MAX_CONTINUATIONS && !ctx.signal?.aborted) {
        continuationMessages = [
          ...continuationMessages,
          { role: "assistant" as const, content: output.slice(-CONTINUATION_TAIL_CHARS) },
          {
            role: "user" as const,
            content: "Continue exactly where you left off. Output only the continuation with no preamble, repeated content, or commentary.",
          },
        ];
        // Task #902 — size each continuation to the remaining headroom of
        // the phase budget instead of a flat 16k. Falls back to legacy 16k
        // under BENCH_DISABLE_DYNAMIC_TOKENS=1.
        // kill-switch: BENCH_DISABLE_DYNAMIC_TOKENS — see benchmarks/CONTRACT.md
        const continuationBudget = getContinuationTokenBudget(phase.id, completionTokens);
        // Structured continuation reason — purely diagnostic, fire-and-forget.
        // Classifier returns one of: hit_max_tokens | partial_json |
        // incomplete_section_marker | other (see continuation-reason.ts).
        const reasonClass = classifyContinuationReason(lastFinishReason, output);
        logSessionEvent(ctx.sessionId, "phase_continuation", {
          phaseId: phase.id,
          attempt,
          continuationIndex: continuations,
          finishReason: lastFinishReason,
          reasonClass,
          continuationTokenBudget: continuationBudget,
          completionTokensSoFar: completionTokens,
        }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
        // Task #2699 — capture continuation call wall-clock for timing accumulation.
        const _contStart = Date.now();
        const cont = await withCallTimeout(
          // Task #2345 — lazy factory: signal exists before callModel() starts.
          signal => callModel({
            provider: activeProvider,
            messages: continuationMessages,
            model: ctx.model,
            maxTokens: continuationBudget,
            userApiKey: ctx.userApiKey,
            // Task #1052 step 1 (#199): continuation calls now go through
            // the prompt inspector — same gate user-mode primary calls use.
            // Previously bypassed; that bypass let admin/long-running phases
            // skip structural validation parity.
            skipInspection: false,
            // Task #907 — phase + attempt + continuation index keep
            // each continuation call distinct from the parent.
            phaseId: phase.id,
            subcallType: `phase_continuation_${continuations}`,
            attempt,
            // Task #1924 — continuations use the same tier as the primary call.
            governorTier: ctx.governorTier,
            // Task #2268 — continuations carry the same per-run escalation opt-in.
            reasoningEscalationOptIn: ctx.reasoningEscalationOptIn,
            signal,
          }),
          PHASE_CALL_TIMEOUT_MS,
          phase.id,
          ctx.signal,
        );
        // Task #2699 — accumulate continuation generation + queue-wait time.
        if (_timingAcc) {
          const _contTotalMs = Date.now() - _contStart;
          const _contQueueMs = cont.queueWaitMs ?? 0;
          _timingAcc.llmMs += Math.max(0, _contTotalMs - _contQueueMs);
          _timingAcc.queueWaitMs += _contQueueMs;
        }
        output += cont.output;
        promptTokens += cont.promptTokens;
        completionTokens += cont.completionTokens;
        pushReceipt(cont.providerRequestId, cont.providerResponseBody);
        lastFinishReason = cont.finishReason;
        continuations++;
      }
      // Per task §3 — exceeding the continuation cap must fail loudly, never
      // silently truncate. We log the structured `phase_continuation_cap_hit`
      // event for the benchmark harness, then throw a typed error so the
      // surrounding retry-manager attempt classifies this as a phase failure
      // rather than allowing a truncated output to flow through validation.
      // The thrown error is caught by the existing attempt loop and routes
      // through the same retry semantics as any other model error — i.e.,
      // retry behavior is unchanged, but the *outcome* is "explicit failure"
      // instead of "silent partial output".
      if (isTruncated(lastFinishReason) && continuations >= MAX_CONTINUATIONS) {
        await logSessionEvent(ctx.sessionId, "phase_continuation_cap_hit", {
          phaseId: phase.id,
          attempt,
          continuations,
          finishReason: lastFinishReason,
          completionTokensTotal: completionTokens,
        }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
        throw new Error(
          `Phase ${phase.id} exceeded continuation cap (${MAX_CONTINUATIONS}) ` +
          `with finish_reason=${lastFinishReason}; refusing to emit truncated output.`
        );
      }
      finishReasonForValidation = lastFinishReason;
    } catch (error: unknown) {
      // Canonical terminal lock abort or phase cancellation: stop immediately.
      // Do NOT apply circuit-breaker recording, failover, or backoff — the session
      // is being terminated and the phase result is irrelevant.
      if (
        error instanceof PhaseCancelledError ||
        (ctx.signal?.aborted && isCanonicalTerminalLockAbort(ctx.signal.reason))
      ) {
        if (error instanceof PhaseCancelledError) throw error;
        throw new PhaseCancelledError(phase.id, "provider_catch_abort", { cause: error });
      }
      const errorMessage = error instanceof Error ? error.message : String(error);
      // Task #2172 — Record circuit failure for persistent non-transient provider errors.
      // Ordinary rate-limit errors and credit exhaustion are handled by their own
      // backoff/failover mechanisms and must NOT count toward the circuit-breaker threshold.
      // Exception: quota-exhaustion 429s (isQuotaExhaustedError) ARE non-transient and
      // must trip the circuit breaker immediately.
      if ((!isRateLimitError(error) || isQuotaExhaustedError(error)) && !isCreditsExhaustedError(error)) {
        _recordCircuitFailure(_circuitKey(activeProvider, ctx.model ?? ""), ctx.sessionId, phase.id);
      }
      if (error instanceof ProtocolLeakageError) {
        const prompt = currentMessages.map(m => `[${m.role.toUpperCase()}]: [BLOCKED]`).join("\n");
        const reason = `PROTOCOL_ISOLATION_BREACH: ${error.violation} (matched in ${error.messageRole} message)`;
        await logSecurityViolation(
          ctx.sessionId,
          error.violation,
          error.matchedContent,
          error.messageRole,
          phase.id
        );
        return {
          result: {
            phaseId: phase.id,
            phaseName: phase.name,
            status: "hardlocked",
            output: "[EXECUTION BLOCKED: Protocol isolation violation detected]",
            prompt,
            promptHash: hashPrompt(prompt),
            validatorResults: {
              phaseId: phase.id,
              passed: false,
              hardlocked: true,
              rules: [],
              summary: reason,
              corrections: [reason],
            },
            retries,
            externalConstraintRetries,
            infrastructureRetries,
            hardlockReason: reason,
            model: "",
            provider: activeProvider,
            promptTokens: 0,
            completionTokens: 0,
            providerReceipts: [...providerReceipts],
            providerReceiptBodies: { ...providerReceiptBodies },
          },
          hardlocked: true,
          hardlockReason: reason,
          breachType: "PROTOCOL_ISOLATION_BREACH",
        };
      }

      const isCreditExhaustion = isCreditsExhaustedError(error);
      const isQuotaExhausted = isQuotaExhaustedError(error);
      if (isCreditExhaustion || isQuotaExhausted) {
        setProviderCreditExhausted(activeProvider as ProviderName);
        if (isQuotaExhausted) {
          console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId} phase=${phase.id}: provider "${activeProvider}" quota exhausted (429) — non-transient, marking exhausted, no retry on same provider`);
          logSessionEvent(ctx.sessionId, "provider_quota_exhausted", {
            provider: activeProvider,
            sessionId: ctx.sessionId,
            phaseId: phase.id,
            attempt,
            errorMessage,
          }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: provider_quota_exhausted audit failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
        } else {
          console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId} phase=${phase.id}: provider "${activeProvider}" credit exhaustion — marking exhausted and triggering failover`);
        }
      }
      // Task #2504 — When a transient 429 hits the managed (server-side) key, mark
      // the context so the failover gate below can enter for 429 errors too.  The
      // 60 s retry-after floor is designed to avoid hammering the SAME credential's
      // rate-limit window; it does not apply across credentials.  BYOK sessions
      // (ctx.userApiKey set) use their own key and have no managed alternative to skip.
      if (isRateLimitError(error) && !isQuotaExhausted && !ctx.userApiKey) {
        ctx.managedKeyRateLimitedThisSession = true;
      }
      // Observability: emit a structured event for every transient 429 so operators
      // can track rate-limit frequency, provider, and applied back-off duration.
      // Quota-exhaustion 429s are already emitted above as provider_quota_exhausted.
      if (isRateLimitError(error) && !isQuotaExhausted) {
        const _rlBackoffMs = rateLimitBackoffMs(error);
        logSessionEvent(ctx.sessionId, "provider_rate_limited", {
          provider: activeProvider,
          phaseId: phase.id,
          attempt,
          backoffMs: _rlBackoffMs,
          isManaged: !ctx.userApiKey,
        }).catch((err: unknown) => console.warn(
          `[RETRY-MANAGER] Session ${ctx.sessionId}: provider_rate_limited audit failed (non-fatal):`,
          err instanceof Error ? err.message : String(err),
        ));
      }
      // Task #1547 — Compute currentIdx BEFORE the failover gate so we can correctly
      // handle the case where the exhausted primary was pre-excluded from the chain
      // (activeProvider not found → currentIdx = -1, fi starts at 0).  The old
      // `length > 1` guard was wrong: a single-entry chain ["openai"] is valid when
      // the primary "anthropic" is not in the list at all.
      const currentIdx = failoverProviders.indexOf(activeProvider);
      const hasFailoverCandidates = currentIdx + 1 < failoverProviders.length;
      // Task #2464 — ordinary transient 429 (rate-limit) retries on the same
      // provider with Retry-After-aware backoff; it does NOT trigger immediate
      // failover.  Only permanent failures (credit exhaustion, quota exhaustion,
      // circuit-open after 5+ non-transient failures) and other non-rate-limit
      // retryable errors (e.g. timeouts, 5xx) enter the failover gate.
      // Task #2504 — exception: a managed-key 429 (ctx.managedKeyRateLimitedThisSession)
      // also enters the failover gate to skip to the direct-key credential immediately;
      // the 60 s window applies per-credential, not globally.
      // Task #2464 — ordinary transient 429 (rate-limit) retries on the SAME
      // provider with Retry-After-aware backoff; it must NOT trigger immediate
      // failover to an alternate provider while the primary circuit is still
      // closed.  Only permanent failures (credit exhaustion, quota exhaustion,
      // circuit-open after 5+ non-transient failures) and non-rate-limit
      // retryable errors (e.g. timeouts, 5xx) enter the failover gate.
      // NOTE: the managedKeyRateLimitedThisSession clause that previously
      // entered the failover gate for ordinary 429s on managed keys has been
      // removed: the no_failover else-branch below already handles backoff
      // correctly, and entering the gate caused spurious failover to any
      // secondary provider in the chain (not just anthropic emergency path).
      if ((isCreditExhaustion || isQuotaExhausted || circuitOpenForcedFailover ||
           (!isRateLimitError(error) && isRetryableProviderError(error))) && hasFailoverCandidates) {
        let failedOver = false;
        // Task #1358 Step 8 — mark this session as fallback-eligible now
        // that we know the primary provider has a retryable error and
        // alternates are configured.
        storage.updateSessionAdaptiveIntelligence(ctx.sessionId, {
          fallbackEligible: true,
          fallbackTriggered: false,
          fallbackAttemptCount: 0,
          fallbackOutcome: "pending",
          primaryProvider: ctx.provider,
        }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
        console.log(`[PROVIDER-FALLBACK] Session ${ctx.sessionId} phase=${phase.id} eligible=true primary=${activeProvider} error="${errorMessage}"`);

        for (let fi = currentIdx + 1; fi < failoverProviders.length; fi++) {
          const fallbackProvider = failoverProviders[fi];
          if (fallbackProvider === "anthropic" && isSessionAnthropicBudgetExhausted(ctx.sessionId)) {
            logSessionEvent(ctx.sessionId, "provider_failover_session_budget_exceeded", {
              phaseId: phase.id, attempt, provider: "anthropic", limit: 3,
            }).catch(() => {});
            continue;
          }
          // Anthropic is emergency/BYOK-only. Transient errors (timeouts, 5xx) on
          // OpenAI mean it is temporarily overloaded — retrying there is correct;
          // burning an Anthropic slot compounds the congestion and rarely helps.
          // Only allow Anthropic failover when:
          //   (a) OpenAI has a permanent failure (credits exhausted or quota exhausted), or
          //   (b) the primary provider's circuit is open (5+ consecutive non-transient
          //       failures — treated as a permanent failure for failover purposes), or
          //   (c) the session is explicitly BYOK-Anthropic (user provided their own key).
          if (fallbackProvider === "anthropic" && !isCreditExhaustion && !isQuotaExhausted && !circuitOpenForcedFailover) {
            const hasByokAnthropicSession = !!ctx.userApiKey && ctx.provider === "anthropic";
            if (!hasByokAnthropicSession) {
              console.log(`[FAILOVER] Session ${ctx.sessionId} phase=${phase.id}: Skipping Anthropic — transient error, not emergency/BYOK. Will retry on OpenAI.`);
              continue;
            }
          }
          console.log(`[FAILOVER] Session ${redactId(ctx.sessionId)}, phase ${phase.id}: Provider ${activeProvider} failed (${errorMessage}). Attempting failover to ${fallbackProvider}...`);

          logSessionEvent(ctx.sessionId, "provider_failover", {
            phaseId: phase.id,
            attempt,
            fromProvider: activeProvider,
            toProvider: fallbackProvider,
            errorMessage,
            timestamp: Date.now(),
          }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));

          try {
            // kill-switch: BENCH_DISABLE_DYNAMIC_TOKENS — see benchmarks/CONTRACT.md
            const fallbackMainBudget = getPhaseMaxTokenBudget(phase.id);
            // Task #2699 — capture failover call wall-clock for timing accumulation.
            const _failoverStart = Date.now();
            const fallbackResult = await withCallTimeout(
              // Task #2345 — lazy factory: signal exists before callModel() starts.
              signal => callModel({
                provider: fallbackProvider,
                model: fallbackProvider === "anthropic" ? ANTHROPIC_BUDGET_FAILOVER_MODEL : undefined,
                messages: currentMessages,
                maxTokens: fallbackMainBudget,
                userApiKey: ctx.userApiKey,
                skipInspection: false,
                // Task #907 — failover branch is its own subcall scope.
                phaseId: phase.id,
                subcallType: "phase_main_failover",
                attempt,
                // Task #1924 — propagate tier to failover provider so
                // extended thinking / o3 apply on the failover path too.
                governorTier: ctx.governorTier,
                // Task #2268 — failover path preserves the same opt-in.
                reasoningEscalationOptIn: ctx.reasoningEscalationOptIn,
                // Task #2346 — failover inherits the same workload class as the
                // main attempt: repair retries remain REPAIR priority even when
                // they fall over to an alternate provider.
                workloadClass: attempt > 0 ? WorkloadClass.REPAIR : WorkloadClass.PHASE,
                signal,
              }),
              PHASE_CALL_TIMEOUT_MS,
              phase.id,
              ctx.signal,
            );
            // Task #2699 — accumulate failover generation + queue-wait time.
            if (_timingAcc) {
              const _failoverTotalMs = Date.now() - _failoverStart;
              const _failoverQueueMs = fallbackResult.queueWaitMs ?? 0;
              _timingAcc.llmMs += Math.max(0, _failoverTotalMs - _failoverQueueMs);
              _timingAcc.queueWaitMs += _failoverQueueMs;
            }

            output = fallbackResult.output;
            promptTokens += fallbackResult.promptTokens;
            completionTokens += fallbackResult.completionTokens;
            model = fallbackResult.model;
            activeProvider = fallbackProvider;
            failedOver = true;
            if (fallbackProvider === "anthropic") {
              incrementSessionAnthropicFailover(ctx.sessionId);
              incrementDailyAnthropicFailover();
            }
            pushReceipt(fallbackResult.providerRequestId, fallbackResult.providerResponseBody);

            console.log(`[FAILOVER] Session ${redactId(ctx.sessionId)}, phase ${phase.id}: Successfully failed over to ${fallbackProvider}`);
            // Task #1358 Step 8 — stamp fallback success into adaptiveIntelligence
            // so QA capture can surface it in the comparison report.
            console.log(`[PROVIDER-FALLBACK] Session ${ctx.sessionId} phase=${phase.id} triggered=true from=${ctx.provider} to=${fallbackProvider} outcome=success`);
            storage.updateSessionAdaptiveIntelligence(ctx.sessionId, {
              fallbackTriggered: true,
              fallbackProvider,
              fallbackAttemptCount: fi - currentIdx,
              fallbackOutcome: "success",
              validatedProvider: fallbackProvider,
            }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));

            logSessionEvent(ctx.sessionId, "provider_failover_success", {
              phaseId: phase.id,
              attempt,
              provider: fallbackProvider,
              originalProvider: ctx.provider,
              timestamp: Date.now(),
            }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));

            const MAX_CONTINUATIONS = 3;
            const CONTINUATION_TAIL_CHARS = 6000;
            const isTruncated = (reason: string) =>
              reason === "length" || reason === "max_tokens" || reason === "MAX_TOKENS";

            let continuationMessages = currentMessages;
            let continuations = 0;
            let lastFinishReason = fallbackResult.finishReason;

            while (isTruncated(lastFinishReason) && continuations < MAX_CONTINUATIONS) {
              continuationMessages = [
                ...continuationMessages,
                { role: "assistant" as const, content: output.slice(-CONTINUATION_TAIL_CHARS) },
                {
                  role: "user" as const,
                  content: "Continue exactly where you left off. Output only the continuation with no preamble, repeated content, or commentary.",
                },
              ];
              // kill-switch: BENCH_DISABLE_DYNAMIC_TOKENS — see benchmarks/CONTRACT.md
              const continuationBudget = getContinuationTokenBudget(phase.id, completionTokens);
              const reasonClass = classifyContinuationReason(lastFinishReason, output);
              logSessionEvent(ctx.sessionId, "phase_continuation", {
                phaseId: phase.id,
                attempt,
                continuationIndex: continuations,
                finishReason: lastFinishReason,
                reasonClass,
                continuationTokenBudget: continuationBudget,
                completionTokensSoFar: completionTokens,
                viaFailover: true,
              }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
              // Task #2699 — capture failover continuation wall-clock for timing accumulation.
              const _foContStart = Date.now();
              const cont = await withCallTimeout(
                // Task #2345 — lazy factory: signal exists before callModel() starts.
                signal => callModel({
                  provider: activeProvider,
                  // Task #1987 — enforce budget model on Anthropic continuation
                  // calls exactly as on the initial failover call. Continuation
                  // calls are part of the same logical failover response and do
                  // not increment session/day counters (already counted on the
                  // first successful failover call above).
                  model: activeProvider === "anthropic" ? ANTHROPIC_BUDGET_FAILOVER_MODEL : undefined,
                  messages: continuationMessages,
                  maxTokens: continuationBudget,
                  userApiKey: ctx.userApiKey,
                  // Task #1052 step 1 (#199): failover continuation also
                  // routes through the inspector — parity with primary path.
                  skipInspection: false,
                  // Task #907 — failover continuation gets its own subcall key.
                  phaseId: phase.id,
                  subcallType: `phase_continuation_failover_${continuations}`,
                  attempt,
                  // Task #1924 — failover continuations carry same tier.
                  governorTier: ctx.governorTier,
                  // Task #2268 — failover continuations carry the same opt-in.
                  reasoningEscalationOptIn: ctx.reasoningEscalationOptIn,
                  signal,
                }),
                PHASE_CALL_TIMEOUT_MS,
                phase.id,
                ctx.signal,
              );
              // Task #2699 — accumulate failover-continuation generation + queue-wait time.
              if (_timingAcc) {
                const _foContTotalMs = Date.now() - _foContStart;
                const _foContQueueMs = cont.queueWaitMs ?? 0;
                _timingAcc.llmMs += Math.max(0, _foContTotalMs - _foContQueueMs);
                _timingAcc.queueWaitMs += _foContQueueMs;
              }
              output += cont.output;
              promptTokens += cont.promptTokens;
              completionTokens += cont.completionTokens;
              pushReceipt(cont.providerRequestId, cont.providerResponseBody);
              lastFinishReason = cont.finishReason;
              continuations++;
            }
            // Mirror the main-path cap-hit enforcement on the failover
            // continuation loop — must fail loudly, never silently truncate.
            if (isTruncated(lastFinishReason) && continuations >= MAX_CONTINUATIONS) {
              await logSessionEvent(ctx.sessionId, "phase_continuation_cap_hit", {
                phaseId: phase.id,
                attempt,
                continuations,
                finishReason: lastFinishReason,
                completionTokensTotal: completionTokens,
                viaFailover: true,
              }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
              throw new Error(
                `Phase ${phase.id} exceeded continuation cap (${MAX_CONTINUATIONS}) ` +
                `via failover with finish_reason=${lastFinishReason}; refusing to emit truncated output.`
              );
            }

            finishReasonForValidation = lastFinishReason;
            break;
          } catch (fallbackError: unknown) {
            const fallbackErrMsg = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
            if (fallbackError instanceof ProtocolLeakageError) {
              const fbPrompt = currentMessages.map(m => `[${m.role.toUpperCase()}]: [BLOCKED]`).join("\n");
              const fbReason = `PROTOCOL_ISOLATION_BREACH: ${fallbackError.violation} (matched in ${fallbackError.messageRole} message)`;
              await logSecurityViolation(
                ctx.sessionId,
                fallbackError.violation,
                fallbackError.matchedContent,
                fallbackError.messageRole,
                phase.id
              );
              return {
                result: {
                  phaseId: phase.id,
                  phaseName: phase.name,
                  status: "hardlocked",
                  output: "[EXECUTION BLOCKED: Protocol isolation violation detected]",
                  prompt: fbPrompt,
                  promptHash: hashPrompt(fbPrompt),
                  validatorResults: {
                    phaseId: phase.id,
                    passed: false,
                    hardlocked: true,
                    rules: [],
                    summary: fbReason,
                    corrections: [fbReason],
                  },
                  retries,
                  externalConstraintRetries,
                  infrastructureRetries,
                  hardlockReason: fbReason,
                  model: "",
                  provider: fallbackProvider,
                  promptTokens: 0,
                  completionTokens: 0,
                  providerReceipts: [...providerReceipts],
                  providerReceiptBodies: { ...providerReceiptBodies },
                },
                hardlocked: true,
                hardlockReason: fbReason,
                breachType: "PROTOCOL_ISOLATION_BREACH",
              };
            }
            console.warn(`[FAILOVER] Session ${redactId(ctx.sessionId)}, phase ${phase.id}: Failover to ${fallbackProvider} also failed: ${fallbackErrMsg}`);
            logSessionEvent(ctx.sessionId, "provider_failover_failed", {
              phaseId: phase.id,
              attempt,
              provider: fallbackProvider,
              errorMessage: fallbackErrMsg,
              timestamp: Date.now(),
            }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));
          }
        }

        if (!failedOver) {
          // Quota-exhaustion 429s are non-transient: all failover providers also
          // failed or were unavailable; do not apply the transient floor or backoff,
          // and do not retry on the exhausted primary. Return immediately.
          if (isQuotaExhausted) {
            lastCallError = {
              provider: activeProvider,
              model: model || ctx.model,
              errorClass: "QuotaExhausted",
              errorMessage,
              attempt,
            };
            return {
              result: {
                phaseId: phase.id,
                phaseName: phase.name,
                status: "failed",
                output: applyShieldedMapping(`[QUOTA EXHAUSTED]: ${activeProvider} — ${errorMessage}`, ctx),
                prompt,
                promptHash,
                validatorResults: {
                  phaseId: phase.id,
                  passed: false,
                  hardlocked: false,
                  rules: [],
                  summary: `Provider ${activeProvider} quota exhausted; all failover providers also failed or unavailable.`,
                  corrections: [errorMessage],
                },
                retries,
                externalConstraintRetries,
                infrastructureRetries,
                model: model || "",
                provider: activeProvider,
                promptTokens,
                completionTokens,
                providerReceipts: [...providerReceipts],
                providerReceiptBodies: { ...providerReceiptBodies },
                callError: lastCallError,
              },
              hardlocked: false,
            };
          }
          lastAttemptWasInfrastructureFailure = true;
          // Task #1488 — transient-error floor (failover-tried-but-all-failed path).
          // All configured failover providers also failed; treat as infrastructure
          // failure for the floor logic below.
          if (rawRetryLimitWasMissing && effectiveRetryLimit < TRANSIENT_RETRY_FLOOR) {
            effectiveRetryLimit = TRANSIENT_RETRY_FLOOR;
            logSessionEvent(ctx.sessionId, "phase_retry_limit_transient_floor_applied", {
              phaseId: phase.id,
              attempt,
              transientFloor: TRANSIENT_RETRY_FLOOR,
              path: "failover_exhausted",
              errorMessage,
            }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
          }
          if (error instanceof PhaseTimeoutError) {
            logTelemetryEvent(ctx.sessionId, {
              event: "phase_timeout",
              timestamp_ms: Date.now(),
              run_id: String(ctx.sessionId),
              module_id: moduleId,
              module_type: moduleType,
              attempt,
              timeout_ms: PHASE_CALL_TIMEOUT_MS,
            }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));
          }
          callError = errorMessage;
          // Task #1072 — capture full provider/model/error metadata at
          // function scope so it lands on the persisted audit row even if
          // a later attempt also fails or the phase ends in best-available.
          lastCallError = {
            provider: activeProvider,
            model: model || ctx.model,
            errorClass: error instanceof Error ? error.constructor.name : "UnknownError",
            errorMessage,
            attempt,
          };
          output = `[MODEL ERROR]: ${errorMessage}`;
          // Task #1491 — exponential back-off: delay before next attempt so
          // the provider rate-limit window can reset between infrastructure retries.
          // kill-switch: BENCH_DISABLE_RETRY_BACKOFF — see benchmarks/CONTRACT.md
          if (!benchKillSwitches.retryBackoffDisabled && attempt < effectiveRetryLimit) {
            // Task #2504 — when cross-credential failover was attempted because the
            // managed key was 429'd, do not apply the 60 s rate-limit floor on the
            // next attempt: the new credential's rate-limit window is independent.
            const backoffMs = (isRateLimitError(error) && !ctx.managedKeyRateLimitedThisSession)
              ? rateLimitBackoffMs(error)
              : retryBackoffDelayMs(attempt);
            logSessionEvent(ctx.sessionId, "phase_retry_backoff_delay", {
              phaseId: phase.id,
              attempt,
              delayMs: backoffMs,
              path: "failover_exhausted",
              isRateLimit: isRateLimitError(error),
              managedKeyRateLimited: ctx.managedKeyRateLimitedThisSession ?? false,
            }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
            if (_timingAcc) _timingAcc.backoffMs += backoffMs; // Task #2699
            await sleepMs(backoffMs, ctx.signal);
          }
        }
      } else {
        // Quota-exhaustion 429s are non-transient: no failover was attempted (or none
        // available); do not apply the transient floor or backoff, do not retry.
        // Return immediately with a failure result.
        if (isQuotaExhausted) {
          lastCallError = {
            provider: activeProvider,
            model: model || ctx.model,
            errorClass: "QuotaExhausted",
            errorMessage,
            attempt,
          };
          return {
            result: {
              phaseId: phase.id,
              phaseName: phase.name,
              status: "failed",
              output: applyShieldedMapping(`[QUOTA EXHAUSTED]: ${activeProvider} — ${errorMessage}`, ctx),
              prompt,
              promptHash,
              validatorResults: {
                phaseId: phase.id,
                passed: false,
                hardlocked: false,
                rules: [],
                summary: `Provider ${activeProvider} quota exhausted; no failover providers available.`,
                corrections: [errorMessage],
              },
              retries,
              externalConstraintRetries,
              infrastructureRetries,
              model: model || "",
              provider: activeProvider,
              promptTokens,
              completionTokens,
              providerReceipts: [...providerReceipts],
              providerReceiptBodies: { ...providerReceiptBodies },
              callError: lastCallError,
            },
            hardlocked: false,
          };
        }
        if (isRetryableProviderError(error)) {
          lastAttemptWasInfrastructureFailure = true;
          // Task #1358 Step 8 — retryable error but no failover providers
          // available (single-provider config). This is a diagnostic marker
          // so QA capture can flag it as FALLBACK_NOT_TRIGGERED.
          console.log(`[PROVIDER-FALLBACK] Session ${ctx.sessionId} phase=${phase.id} FALLBACK_NOT_TRIGGERED: retryable error but no alternate providers configured (primary=${activeProvider})`);
          storage.updateSessionAdaptiveIntelligence(ctx.sessionId, {
            fallbackEligible: false,
            fallbackTriggered: false,
            fallbackOutcome: "FALLBACK_NOT_TRIGGERED",
          }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
          // Task #1488 — transient-error floor (no-failover / single-provider path).
          // When the raw retryLimit was missing/invalid (not an explicit non-negative
          // integer), elevate effectiveRetryLimit to TRANSIENT_RETRY_FLOOR so the
          // loop continues instead of exiting after a single transient failure.
          // Hard validation failures never reach this branch so only genuine
          // infrastructure errors benefit from the floor.
          if (rawRetryLimitWasMissing && effectiveRetryLimit < TRANSIENT_RETRY_FLOOR) {
            effectiveRetryLimit = TRANSIENT_RETRY_FLOOR;
            logSessionEvent(ctx.sessionId, "phase_retry_limit_transient_floor_applied", {
              phaseId: phase.id,
              attempt,
              transientFloor: TRANSIENT_RETRY_FLOOR,
              path: "no_failover",
              errorMessage,
            }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
          }
          // Task #1491 — exponential back-off: delay before next attempt so
          // the provider rate-limit window can reset between infrastructure retries.
          // kill-switch: BENCH_DISABLE_RETRY_BACKOFF — see benchmarks/CONTRACT.md
          if (!benchKillSwitches.retryBackoffDisabled && attempt < effectiveRetryLimit) {
            const backoffMs = isRateLimitError(error) ? rateLimitBackoffMs(error) : retryBackoffDelayMs(attempt);
            logSessionEvent(ctx.sessionId, "phase_retry_backoff_delay", {
              phaseId: phase.id,
              attempt,
              delayMs: backoffMs,
              path: "no_failover",
              isRateLimit: isRateLimitError(error),
            }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
            if (_timingAcc) _timingAcc.backoffMs += backoffMs; // Task #2699
            await sleepMs(backoffMs, ctx.signal);
          }
        }
        if (error instanceof PhaseTimeoutError) {
          logTelemetryEvent(ctx.sessionId, {
            event: "phase_timeout",
            timestamp_ms: Date.now(),
            run_id: String(ctx.sessionId),
            module_id: moduleId,
            module_type: moduleType,
            attempt,
            timeout_ms: PHASE_CALL_TIMEOUT_MS,
          }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));
        }
        callError = errorMessage;
        // Task #1072 — see comment above; same capture for the
        // non-failover branch (single-provider config or non-retryable).
        lastCallError = {
          provider: activeProvider,
          model: model || ctx.model,
          errorClass: error instanceof Error ? error.constructor.name : "UnknownError",
          errorMessage,
          attempt,
        };
        output = `[MODEL ERROR]: ${errorMessage}`;
      }
    }

    // Task #1052 step 2: phrase-only fix length guard. If a fresh model
    // call inflates output >1.5x the previous attempt while we were
    // expecting a phrase deletion, the model regenerated rather than
    // surgically edited; prefer the deterministically-stripped previous
    // output so we don't trade a fixable phrase issue for a much larger
    // change in substantive content.
    if (
      !bypassModelCall &&
      phraseOnlyFixForAttempt &&
      sanitizedLastOutputForRetry !== null &&
      output.length > sanitizedLastOutputForRetry.length * PHRASE_FIX_LENGTH_INFLATION_THRESHOLD
    ) {
      const fallback = strippedFallback ?? stripDetectedPhrases(
        sanitizedLastOutputForRetry,
        phraseOnlyFixForAttempt.detectedPhrases,
      );
      logSessionEvent(ctx.sessionId, "phrase_fix_inflation_discarded", {
        phaseId: phase.id,
        attempt,
        modelOutputLength: output.length,
        previousOutputLength: sanitizedLastOutputForRetry.length,
        thresholdMultiplier: PHRASE_FIX_LENGTH_INFLATION_THRESHOLD,
        fallbackLength: fallback.length,
      }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
      output = fallback;
      finishReasonForValidation = "stop";
    }

    // Strip known Section 0 phrase patterns before validation (deterministic safety net)
    output = stripForbiddenPhrases(output, phase.id);

    lastOutput = output;

    // Knowledge gap detection: on the first attempt of Phase I, check if the model
    // indicates it has no training data on the subject. If so, short-circuit and
    // return a graceful knowledge_gap result instead of entering the retry/hardlock cycle.
    //
    // Fix #1289 — synthesis-first policy: analytical/interpretive prompts (general
    // questions without a specific named-entity anchor) must not early-exit as
    // knowledge_gap. The model sometimes outputs uncertainty hedges ("I don't have
    // specific information about...") for open-ended questions that are fully
    // answerable. Skip the knowledge_gap check for these prompts entirely and let
    // the retry/validation cycle handle any weak first-attempt output normally.
    // Task #2331 Fix 1c audit: this is the ONLY phase_1 attempt-0 path where
    // status="knowledge_gap" can be set before resolveTerminalOutcome runs.
    // The isAnalyticalOrInterpretivePrompt guard (extended by Fix 1a with
    // INVESTIGATIVE_VERBS) ensures that concrete ethics/advisory dilemmas
    // (eth-02-class) skip this check entirely. All other knowledge_gap writes
    // in phase-controller.ts flow through legacyWriteFinalizationStatusColumns
    // (ADES deliberate withhold only — unrelated to the gap detector path).
    if (attempt === 0 && phase.id === "phase_1") {
      const _kgEligibility = evaluateKnowledgeGapEligibility({ userInput: ctx.userInput });
      const skipKnowledgeGapCheck = !_kgEligibility.eligible;
      if (skipKnowledgeGapCheck) {
        console.log(`[KG-GUARD] Session ${ctx.sessionId}: knowledge_gap ineligible (${_kgEligibility.reason}) — skipping phase_1 attempt 0 knowledge_gap check`);
      }
      const knowledgeGapResult = skipKnowledgeGapCheck
        ? { isKnowledgeGap: false, confidence: "low" as const, matchedPatterns: [], hasSuggestions: false }
        : detectKnowledgeGap(output);
      if (!skipKnowledgeGapCheck && knowledgeGapResult.isKnowledgeGap) {
        const prompt = currentMessages.map(m => {
          const c = typeof m.content === "string" ? m.content : m.content.map(b => b.type === "text" ? b.text : "[IMAGE]").join("\n");
          return `[${m.role.toUpperCase()}]: ${c}`;
        }).join("\n\n");

        logTelemetryEvent(ctx.sessionId, {
          event: "module_completed",
          timestamp_ms: Date.now(),
          run_id: String(ctx.sessionId),
          module_id: moduleId,
          module_type: moduleType,
          attempt: 0,
          status: "knowledge_gap",
          retries: 0,
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
        }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));

        // CPA permanent path: Phase 1 knowledge_gap is a non-terminal signal.
        // The canonical arbiter evaluates genuine knowledge-gap eligibility after
        // collecting the complete candidate and artifact inventory — not here
        // before synthesis has run.
        console.log(
          `[CPA-V1][RETRY-MANAGER] Session ${ctx.sessionId}: ` +
          `Phase 1 knowledge_gap deferred to canonical arbiter. ` +
          `confidence=${knowledgeGapResult.confidence} ` +
          `patterns=${knowledgeGapResult.matchedPatterns.join(",")}.`,
        );
        return {
          result: {
            phaseId: phase.id,
            phaseName: phase.name,
            status: "failed",
            output: applyShieldedMapping(output, ctx),
            prompt,
            promptHash: hashPrompt(prompt),
            validatorResults: {
              phaseId: phase.id,
              passed: false,
              hardlocked: false,
              rules: [],
              summary: `Knowledge gap signal (confidence: ${knowledgeGapResult.confidence}) deferred to canonical arbiter — session continues. Patterns: ${knowledgeGapResult.matchedPatterns.join(", ") || "none"}.`,
              corrections: [],
            },
            retries: 0,
            externalConstraintRetries: 0,
            infrastructureRetries: 0,
            model,
            provider: activeProvider,
            promptTokens,
            completionTokens,
            providerReceipts: [...providerReceipts],
            providerReceiptBodies: { ...providerReceiptBodies },
          },
          hardlocked: false,
        };
      }
    }

    // Task #905: emit a structured "validation in progress" signal to the
    // client before the (potentially expensive) validator suite runs. This
    // is purely additive — it does not influence validator outcomes, retry
    // semantics, or phase ordering. Routed through the audit logger so it
    // is mirrored into the progress stream as `validation_in_progress`.
    try {
      logSessionEvent(ctx.sessionId, "validation_started", {
        phaseId: phase.id,
        attempt,
      });
    } catch (err: unknown) { console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: validation progress event failed (non-fatal):`, err instanceof Error ? err.message : String(err)); }

    // ─── Task #909: deterministic format / truncation fast-paths ──────────
    //
    // Run a small, finite, deterministic battery of format/truncation
    // checks. If any fires, synthesize the same shape of validation result
    // the real validator would produce on the same broken output and SKIP
    // the expensive full validator suite — the next retry attempt will
    // re-invoke the validator on the recovered output, so the real
    // validator stays the final word on acceptance. Fast-paths NEVER mark
    // output as accepted, override the validator on a recovered output,
    // change retry counts, or alter publication/withhold behavior.
    //
    // kill-switch: BENCH_DISABLE_FAST_PATHS — see benchmarks/CONTRACT.md
    const fastPathDisabled = benchKillSwitches.fastPathsDisabled;
    let fastPathResult: FastPathResult = { fired: false, latencyMs: 0 };
    if (!fastPathDisabled) {
      fastPathResult = runValidatorFastPaths({
        output,
        finishReason: finishReasonForValidation,
        phaseId: phase.id,
        // Sourced from phase metadata via `phaseExpectsJson()` (the single
        // coupling point with phase definitions). Today no protocol phase
        // opts in, so this resolves to `false` for the entire current
        // protocol; a future phase opts in by adding `"json_schema"` to its
        // `validators` array or a `:json` suffix on a required output.
        expectsJson: phaseExpectsJson(phase),
      });
    }

    let validation: ReturnType<typeof validatePhaseOutput>;
    if (fastPathResult.fired) {
      // Explicit per-recovery routing. The retry-manager has three existing
      // recovery paths and each fast-path kind maps to exactly one; the
      // synthesized ValidationResult message is shaped to match what each
      // path expects so retry classification, publication, and delivery
      // tier semantics stay identical to the pre-task baseline.
      switch (fastPathResult.recovery) {
        case "continuation":
          // hard_truncation / incomplete_finish — corrections phrasing
          // mirrors the in-attempt continuation user-message so the next
          // repair attempt produces the same continuation behavior.
          validation = fastPathToValidationResult(fastPathResult, phase.id, phase.order);
          break;
        case "repair_retry":
          // schema_invalid / empty_required — corrections phrasing routes
          // through buildRepairPrompt verbatim.
          validation = fastPathToValidationResult(fastPathResult, phase.id, phase.order);
          break;
        case "refusal_retry":
          // provider_refusal — corrections phrasing carries the literal
          // word "refusal" so classifyCorrectionsAsExternalConstraint
          // picks it up via the existing refusal classification path.
          validation = fastPathToValidationResult(fastPathResult, phase.id, phase.order);
          break;
      }
    } else {
      const _validationStart = Date.now(); // Task #2699
      validation = validatePhaseOutput(output, phase, ctx.inputContentType ?? "factual", ctx.analysisType, { shielded: true, userInput: ctx.userInput });
      if (_timingAcc) _timingAcc.validationMs += Date.now() - _validationStart; // Task #2699
    }

    // Per-attempt fast-path instrumentation — fire-and-forget; the
    // emitted shape is the canonical Task #909 surface that downstream
    // benchmark aggregation reads.
    logSessionEvent(ctx.sessionId, "validator_fastpath", {
      phaseId: phase.id,
      attempt,
      fastpath_fired: fastPathResult.fired,
      fastpath_kind: fastPathResult.fired ? fastPathResult.kind : null,
      fastpath_recovery: fastPathResult.fired ? fastPathResult.recovery : null,
      fastpath_latency_ms: fastPathResult.latencyMs,
      validator_skipped_reason: fastPathResult.fired
        ? `fastpath-${fastPathResult.kind}`
        : "",
      saved_validator_work_estimate_ms: fastPathResult.fired
        ? fastPathResult.savedValidatorWorkEstimateMs
        : 0,
      kill_switch_active: fastPathDisabled,
    }).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: logSessionEvent failed (non-fatal):`, err instanceof Error ? err.message : String(err)));

    lastValidation = validation;

    const frdrRule = validation.rules.find(r => r.ruleId === "frdr_section_validator");
    if (frdrRule) {
      const outputUpper = output.toUpperCase();
      let declaredFrame: string | null = null;
      const frameMatch = output.match(/DECLARED\s+REASONING\s+FRAME[:\s]*\n+([\s\S]*?)(?=\n\s*(?:FRAME\s+JUSTIFICATION|RESOLUTION\s+WITHIN|INTERNAL\s+CONSISTENCY|ALTERNATIVE\s+FRAME|$))/i);
      if (frameMatch) {
        declaredFrame = frameMatch[1].trim().substring(0, 200);
      }
      const frdrDetection = ctx.userInput ? detectAmbiguity(ctx.userInput) : null;
      logSessionEvent(ctx.sessionId, "frdr_outcome", {
        phaseId: phase.id,
        attempt,
        ambiguousInput: true,
        ambiguityCategory: frdrDetection?.category ?? "intent_ambiguity",
        ambiguitySignalTypes: frdrDetection?.signalTypes ?? [],
        validationPassed: frdrRule.passed,
        missingSections: frdrRule.evidence || null,
        declaredFrame,
        presentSections: FRDR_REQUIRED_HEADINGS.filter(h => outputUpper.includes(h.toUpperCase())),
      }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));
    }

    // Check hardlock conditions
    const hardlockCheck = checkHardlockConditions(output, phase.id, validation);

    // Emit retry_exhausted AFTER the final attempt completes, reporting the actual outcome
    if (attempt >= effectiveRetryLimit && attempt > 0) {
      const exhaustedOutcome = hardlockCheck.shouldHardlock
        ? "hardlocked"
        : validation.passed
          ? "passed"
          : "accepted_best_available";
      logTelemetryEvent(ctx.sessionId, {
        event: "retry_exhausted",
        timestamp_ms: Date.now(),
        run_id: String(ctx.sessionId),
        module_id: moduleId,
        module_type: moduleType,
        attempt,
        outcome: exhaustedOutcome,
        validation_errors: validation.corrections,
      }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));
    }

    if (hardlockCheck.shouldHardlock) {
      return {
        result: {
          phaseId: phase.id,
          phaseName: phase.name,
          status: "hardlocked",
          output: applyShieldedMapping(output, ctx),
          prompt,
          promptHash,
          validatorResults: validation,
          retries,
          externalConstraintRetries,
          infrastructureRetries,
          hardlockReason: hardlockCheck.reason,
          model,
          provider: activeProvider,
          promptTokens,
          completionTokens,
          providerReceipts: [...providerReceipts],
          providerReceiptBodies: { ...providerReceiptBodies },
          // Task #1072 — preserve any captured provider failure metadata
          // through the hardlock return so the audit row records the
          // upstream class/message that preceded the hardlock decision.
          callError: lastCallError,
        },
        hardlocked: true,
        hardlockReason: hardlockCheck.reason,
        breachType: hardlockCheck.breachType,
        failingRules: hardlockCheck.failingRules,
      };
    }

    if (validation.passed) {
      logTelemetryEvent(ctx.sessionId, {
        event: "module_completed",
        timestamp_ms: Date.now(),
        run_id: String(ctx.sessionId),
        module_id: moduleId,
        module_type: moduleType,
        attempt,
        status: "passed",
        retries,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
      }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));
      return {
        result: {
          phaseId: phase.id,
          phaseName: phase.name,
          status: "passed",
          output: applyShieldedMapping(output, ctx),
          prompt,
          promptHash,
          validatorResults: validation,
          retries,
          externalConstraintRetries,
          infrastructureRetries,
          model,
          provider: activeProvider,
          promptTokens,
          completionTokens,
          providerReceipts: [...providerReceipts],
          providerReceiptBodies: { ...providerReceiptBodies },
          // Task #1072 — even on a "passed" return, preserve any captured
          // provider failure metadata. lastCallError is cleared at the top
          // of each attempt, so this only carries data when validation
          // accepted a `[MODEL ERROR]: ...` placeholder produced by the
          // catch block in this same iteration.
          callError: lastCallError,
        },
        hardlocked: false,
      };
    }

    // If this was the last attempt, accept the best available output and continue
    if (attempt >= effectiveRetryLimit) {
      const reason = `Retry limit (${effectiveRetryLimit}) exhausted. Accepting best available output. Last validation issues: ${validation.corrections.join("; ")}`;
      // Task #753: required-enforcement degradation — retry budget exhausted
      // and we are accepting an output that did not pass validation. This is
      // the canonical retry-manager fail-open path that downstream
      // certification/UI must learn about.
      try {
        const tracker = await import("./phase-degradation-tracker");
        await tracker.recordPhaseDegradation(
          ctx.sessionId,
          "retry-manager.exhausted-best-available",
          `phase ${phase.id} retry limit ${effectiveRetryLimit} exhausted; accepted best-available output (${validation.corrections.slice(0, 2).join("; ")})`,
          { severity: "required", phaseId: phase.id },
        );
      } catch (degErr) {
        console.warn(`[RETRY-MANAGER] Failed to record degradation:`, degErr instanceof Error ? degErr.message : String(degErr));
      }
      logTelemetryEvent(ctx.sessionId, {
        event: "module_completed",
        timestamp_ms: Date.now(),
        run_id: String(ctx.sessionId),
        module_id: moduleId,
        module_type: moduleType,
        attempt,
        status: "passed_best_available",
        retries,
        validation_errors: validation.corrections,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
      }).catch((e: unknown) => console.warn(`[TELEMETRY] Event log failed:`, (e instanceof Error ? e.message : String(e))));
      const ecFinal = classifyCorrectionsAsExternalConstraint(validation.corrections);
      if (ecFinal.isExternalConstraint) {
        externalConstraintRetries++;
      }
      return {
        result: {
          phaseId: phase.id,
          phaseName: phase.name,
          status: "passed",
          output: applyShieldedMapping(output, ctx),
          prompt,
          promptHash,
          validatorResults: validation,
          retries,
          externalConstraintRetries,
          infrastructureRetries,
          hardlockReason: reason,
          model,
          provider: activeProvider,
          promptTokens,
          completionTokens,
          providerReceipts: [...providerReceipts],
          providerReceiptBodies: { ...providerReceiptBodies },
          // Task #1072 — surface the most recent provider failure, if any,
          // through to the audit row even on the best-available accept path.
          callError: lastCallError,
        },
        hardlocked: false,
      };
    }
  }

  // Task #1072 — observable diagnostic fall-through. After the entry-point
  // normalization above, `normalizedRetryLimit` is always >= 0, so the
  // `for` loop must execute at least once and exit through one of the
  // explicit `return`s inside it. If we ever reach this point it means
  // either (a) the loop body silently advanced past every termination
  // branch, or (b) some future refactor reintroduced a fall-through. In
  // either case, the silent zero-value `phase_failed` row from the
  // pre-#1072 era is exactly the bug that hid P7's failure: we now emit a
  // structured `phase_skipped_no_attempts` audit row capturing the full
  // context, and return a clearly diagnostic failed result instead of
  // bare placeholders.
  const skipDetails = {
    phaseId: phase.id,
    phaseName: phase.name,
    routeProfile: ctx.routeProfile ?? null,
    provider: ctx.provider,
    activeProvider,
    originalRetryLimit:
      typeof rawRetryLimit === "number" && !Number.isFinite(rawRetryLimit)
        ? String(rawRetryLimit)
        : (rawRetryLimit ?? null),
    originalRetryLimitType: typeof rawRetryLimit,
    normalizedRetryLimit,
    retriesObserved: retries,
    promptTokensObserved: promptTokens,
    completionTokensObserved: completionTokens,
    providerReceiptCount: providerReceipts.length,
    hasLastValidation: lastValidation !== null,
    hasLastOutput: typeof lastOutput === "string" && lastOutput.length > 0,
  };
  await logSessionEvent(ctx.sessionId, "phase_skipped_no_attempts", skipDetails).catch((err: unknown) => console.warn(`[RETRY-MANAGER] Session ${ctx.sessionId}: phase_skipped_no_attempts audit failed (non-fatal):`, err instanceof Error ? err.message : String(err)));
  const prompt = currentMessages.map(m => typeof m.content === "string" ? m.content : "[MULTIMODAL]").join("\n");
  const diagnosticOutput =
    `[PHASE SKIPPED — NO ATTEMPTS]: executeWithRetry for ${phase.id} ` +
    `exited the retry loop without executing any attempt ` +
    `(originalRetryLimit=${JSON.stringify(skipDetails.originalRetryLimit)}, ` +
    `normalizedRetryLimit=${normalizedRetryLimit}). This is a runtime ` +
    `invariant violation; see audit event \`phase_skipped_no_attempts\`.`;
  return {
    result: {
      phaseId: phase.id,
      phaseName: phase.name,
      status: "failed",
      output: applyShieldedMapping(lastOutput.length > 0 ? lastOutput : diagnosticOutput, ctx),
      prompt,
      promptHash: hashPrompt(prompt),
      validatorResults: lastValidation ?? {
        phaseId: phase.id,
        passed: false,
        hardlocked: false,
        rules: [],
        summary: "phase_skipped_no_attempts: retry loop exited without executing any attempt",
        corrections: [diagnosticOutput],
      },
      retries,
      externalConstraintRetries,
      infrastructureRetries,
      model: model || "no_attempt",
      provider: activeProvider,
      promptTokens,
      completionTokens,
      providerReceipts: [...providerReceipts],
      providerReceiptBodies: { ...providerReceiptBodies },
      callError: lastCallError,
    },
    hardlocked: false,
  };
}
