import { AsyncLocalStorage } from "node:async_hooks";
import { callOpenAI, type ModelMessage, type ModelCallResult, type ContentBlock } from "./openai";
import { callAnthropic } from "./anthropic";
import { featureFlags } from "../feature-flags";
import { callGemini } from "./gemini";
import { inspectOutgoingPrompt } from "../prompt-inspector";
import { withConcurrencyThrottle, tryAcquireBatchToken, WorkloadClass, acquireProviderSlot, ProviderCapTimeoutError, QueueAbortError } from "../concurrency-throttle";
import { computeRequestFingerprint, deriveCredentialScope } from "./request-fingerprint";
import { coalesceInFlight, type CoalesceOutcome } from "./coalescer";
import { OPENAI_DEFAULT_MODEL, ANTHROPIC_DEFAULT_MODEL, GEMINI_DEFAULT_MODEL } from "./model-defaults";

// Task #907 — re-export the coalescer surface so observability consumers
// (admin telemetry, benchmark harness) have one canonical import path.
export {
  getCoalescerMetrics,
  resetCoalescerMetrics,
  getInFlightCount,
  type CoalescerMetrics,
} from "./coalescer";
export {
  isKeepAliveEnabled,
  getKeepAlivePoolConfig,
  getKeepAlivePoolMetrics,
  resolveProviderCallTimeoutMs,
  type KeepAlivePoolConfig,
  type KeepAlivePoolMetrics,
} from "./keepalive-transport";
export { computeRequestFingerprint, type ProviderRequestFingerprint } from "./request-fingerprint";

// Lazy provider-health bridge — avoids a circular module-load dependency.
// provider-health.ts imports this module (for resolveServerApiKey etc.), so we
// cannot import provider-health.ts at the top level.  Instead we export a
// registration function that provider-health.ts calls at module-evaluation time
// (after both modules are fully loaded).  All callers of getProviderHealth in
// this file use _providerHealthGetter which is null until registration fires.
let _providerHealthGetter: (() => Record<string, { status: string } | undefined>) | null = null;
export function registerProviderHealthGetter(
  fn: () => Record<string, { status: string } | undefined>
): void {
  _providerHealthGetter = fn;
}

// Task #765 — per-session LLM-call counter implemented with AsyncLocalStorage so
// concurrent sessions never contaminate each other's counts. callModel() bumps
// the active counter (if any). runWithLlmCallCounter() establishes a counter for
// the current async context; getActiveLlmCallCount() reads it. A globalCount is
// also incremented as a coarse sanity metric but should not be used for
// per-session profiling under load.
type LlmCallCounter = { count: number };
const llmCounterStore = new AsyncLocalStorage<LlmCallCounter>();
let _globalLlmCallCount = 0;

export function runWithLlmCallCounter<T>(fn: () => Promise<T>): Promise<T> {
  return llmCounterStore.run({ count: 0 }, fn);
}
export function getActiveLlmCallCount(): number {
  return llmCounterStore.getStore()?.count ?? 0;
}
export function getGlobalLlmCallCount(): number { return _globalLlmCallCount; }
export function resetGlobalLlmCallCount(): void { _globalLlmCallCount = 0; }

// Task #1352 — Runtime flag maintained by the provider health probe.
// When the Anthropic probe finds no working model at startup (all candidates
// return 404), this flag is set to false and Anthropic is excluded from the
// failover chain — preventing a guaranteed-to-fail 404 round-trip on every
// genuine GPT failure. The probe re-enables the flag whenever a re-check
// finds a working model. Starts true (optimistic) so Anthropic remains in the
// chain before the first health check runs.
let _anthropicFailoverEnabled = true;

export function setAnthropicFailoverEnabled(enabled: boolean): void {
  if (_anthropicFailoverEnabled !== enabled) {
    if (enabled) {
      console.log("[provider-health] Anthropic failover ENABLED — working model confirmed");
    } else {
      console.warn("[provider-health] WARN: Anthropic failover DISABLED — no accessible model found; Anthropic removed from failover chain");
    }
  }
  _anthropicFailoverEnabled = enabled;
}

// Task #1547 — Per-provider runtime credit-exhaustion state.
// When a runtime API call (baseline, phase, synthesis) returns HTTP 400 with
// a credit/billing signal, the provider is immediately marked exhausted so
// subsequent calls in the same process (e.g. the baseline runner failover
// loop) skip it without burning another round-trip. The flag is cleared by
// a successful probe (manual refresh or periodic reprobe).
const _providerCreditExhaustedSet = new Set<string>();

const _sessionAnthropicFailoverCounts = new Map<number, number>();
const MAX_ANTHROPIC_FAILOVER_CALLS_PER_SESSION = 3;

export function incrementSessionAnthropicFailover(sessionId: number): void {
  _sessionAnthropicFailoverCounts.set(sessionId, (_sessionAnthropicFailoverCounts.get(sessionId) ?? 0) + 1);
}
export function isSessionAnthropicBudgetExhausted(sessionId: number): boolean {
  return (_sessionAnthropicFailoverCounts.get(sessionId) ?? 0) >= MAX_ANTHROPIC_FAILOVER_CALLS_PER_SESSION;
}
export function clearSessionAnthropicFailoverBudget(sessionId: number): void {
  _sessionAnthropicFailoverCounts.delete(sessionId);
}

let _dailyAnthropicFailoverCount = 0;
let _dailyAnthropicFailoverResetDate = new Date().toDateString();
const MAX_ANTHROPIC_FAILOVER_CALLS_PER_DAY = 50;

function _checkAndResetDailyAnthropicCounter(): void {
  const today = new Date().toDateString();
  if (today !== _dailyAnthropicFailoverResetDate) {
    _dailyAnthropicFailoverCount = 0;
    _dailyAnthropicFailoverResetDate = today;
  }
}
export function incrementDailyAnthropicFailover(): void {
  _checkAndResetDailyAnthropicCounter();
  _dailyAnthropicFailoverCount++;
}
export function isAnthropicDailyCircuitOpen(): boolean {
  _checkAndResetDailyAnthropicCounter();
  return _dailyAnthropicFailoverCount >= MAX_ANTHROPIC_FAILOVER_CALLS_PER_DAY;
}
export function getAnthropicFailoverStats(): { today: number; max: number; circuitOpen: boolean } {
  _checkAndResetDailyAnthropicCounter();
  return { today: _dailyAnthropicFailoverCount, max: MAX_ANTHROPIC_FAILOVER_CALLS_PER_DAY, circuitOpen: _dailyAnthropicFailoverCount >= MAX_ANTHROPIC_FAILOVER_CALLS_PER_DAY };
}

export function setProviderCreditExhausted(provider: string): void {
  if (!_providerCreditExhaustedSet.has(provider)) {
    console.warn(`[provider-runtime] ${provider} marked as credits_exhausted — will be skipped in failover chain until reprobe clears the flag`);
    _providerCreditExhaustedSet.add(provider);
  }
}

export function clearProviderCreditExhausted(provider: string): void {
  _providerCreditExhaustedSet.delete(provider);
}

export function isProviderCreditExhausted(provider: string): boolean {
  return _providerCreditExhaustedSet.has(provider);
}

export function getExhaustedProviders(): string[] {
  return [..._providerCreditExhaustedSet];
}

// Task #1547 — Classify a runtime provider error with a specific error type.
// Returns a classification object indicating the error category so callers
// can decide whether to retry, failover, or abort.
export interface ProviderErrorClassification {
  isCreditsExhausted: boolean;
  isRetryable: boolean;
  isAuthFailure: boolean;
  isNetworkError: boolean;
  isRateLimited: boolean;
  httpStatus?: number;
}

// Helper: detect billing/credit exhaustion signals in an error message.
// Matches the same set of signals as provider-health.ts bodyIndicatesCreditsExhausted().
function messageIndicatesCreditsExhausted(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("credit balance is too low") ||
    lower.includes("insufficient_quota") ||
    lower.includes("billing_error") ||
    lower.includes("out of credit") ||
    lower.includes("credits exhausted") ||
    lower.includes("payment required") ||
    lower.includes("quota_exceeded")
  );
}

export function classifyProviderError(error: unknown): ProviderErrorClassification {
  // QueueAbortError: the caller's AbortSignal fired while queued. The session is
  // being torn down — never retryable; a retry would re-abort immediately.
  if (error instanceof QueueAbortError) {
    return { isCreditsExhausted: false, isRetryable: false, isAuthFailure: false, isNetworkError: false, isRateLimited: false };
  }
  // ProviderCapTimeoutError means the server-side per-provider concurrency
  // ceiling was exhausted. Always retryable — the caller should back off and
  // retry rather than treating saturation as a permanent failure or credits
  // exhaustion. Checked before message-based heuristics so the timeout message
  // is not misclassified as a generic network error.
  if (error instanceof ProviderCapTimeoutError) {
    return { isCreditsExhausted: false, isRetryable: true, isAuthFailure: false, isNetworkError: false, isRateLimited: false };
  }

  const message = error instanceof Error ? error.message : String(error);
  const e = (error !== null && typeof error === "object") ? error as Record<string, unknown> : {};
  const statusRaw = e["status"] ?? e["statusCode"] ?? (e["response"] as Record<string, unknown> | undefined)?.["status"];
  const httpStatus = typeof statusRaw === "number" ? statusRaw : undefined;
  const lower = message.toLowerCase();

  // Task #1547 — HTTP 400 with credit signal → credits_exhausted.
  // Check this BEFORE rate-limit / retryable checks so it is classified
  // correctly rather than falling into the transient retry bucket.
  const isCreditsExhausted =
    (httpStatus === 400 || httpStatus === 402 || httpStatus === undefined) &&
    messageIndicatesCreditsExhausted(message);

  const isRateLimited = httpStatus === 429 || lower.includes("rate limit") || lower.includes("429");
  const isAuthFailure = httpStatus === 401 || httpStatus === 403;
  // AbortError is a deliberate cancellation signal (canonical terminal lock, phase timeout
  // propagation, upstream caller abort). It must never be classified as a network error or
  // treated as retryable — a retry would immediately re-abort and burn provider capacity.
  // PhaseTimeoutError is a distinct class and never has name==="AbortError".
  const isAbortError =
    typeof e["name"] === "string" && e["name"] === "AbortError";
  const isNetworkError =
    !isAbortError && (
      lower.includes("econnrefused") ||
      lower.includes("etimedout") ||
      lower.includes("enotfound") ||
      lower.includes("econnreset") ||
      lower.includes("fetch failed") ||
      lower.includes("network") ||
      lower.includes("timed out") ||
      (e["code"] === "ECONNREFUSED" || e["code"] === "ETIMEDOUT" || e["code"] === "ENOTFOUND")
    );

  // Retryable = rate limited or 5xx or network error, but NOT credits_exhausted
  // (credit exhaustion requires a billing fix, not a retry), NOT auth failure, and
  // NOT AbortError (deliberate cancellation — retrying would immediately re-abort).
  const isRetryable =
    !isAbortError &&
    !isCreditsExhausted &&
    !isAuthFailure &&
    (isRateLimited || isNetworkError || (typeof httpStatus === "number" && httpStatus >= 500 && httpStatus < 600) || lower.includes("api error 5"));

  return { isCreditsExhausted, isRetryable, isAuthFailure, isNetworkError, isRateLimited, httpStatus };
}

export type ProviderName = "openai" | "anthropic" | "gemini";

const PROVIDER_ENV_KEYS: Record<string, string[]> = {
  anthropic: ["Anthropic_API", "ANTHROPIC_API_KEY"],
  gemini: ["GEMINI_API_KEY", "Gemini_API"],
};

export function resolveServerApiKey(provider: string): string | undefined {
  const envNames = PROVIDER_ENV_KEYS[provider];
  if (!envNames) return undefined;
  for (const name of envNames) {
    const val = process.env[name];
    if (val) return val;
  }
  return undefined;
}

export function resolveAdminApiKey(provider: string, userApiKey?: string): string | undefined {
  return userApiKey ?? resolveServerApiKey(provider);
}

export function getAdminIntegratedProviders(): string[] {
  return Object.keys(PROVIDER_ENV_KEYS).filter(p => !!resolveServerApiKey(p));
}

/**
 * Returns the model actually dispatched for the given provider when no
 * explicit model override is supplied.
 *
 * Baseline calls MUST use this function so that the baseline output is
 * indistinguishable from what that AI would return to any user on a fresh
 * session with no context.
 *
 * Task #2248 — the client no longer hardcodes per-provider model labels;
 * the UI (PROVIDER_LIST in client/src/components/home/types.ts) shows a
 * generic fallback until it fetches these live values from
 * GET /api/public/provider-defaults, and any completed baseline run
 * displays the model actually recorded on that session (see
 * getRecordedBaselineModel in baseline-config.ts) rather than this table.
 *
 * NON-NEGOTIABLE: Never hardcode a model string in a baseline sidecar call site.
 * Always call getDefaultModelForProvider() instead.
 */
// User-visible default model labels per provider. NOT a parity table
// against per-provider dispatch defaults — Task #907 instead enforces
// safety by having `callModel` resolve `effectiveModel` exactly once
// (using this table) and passing it EXPLICITLY into dispatch, so the
// per-function dispatch defaults are unreachable from `callModel` and
// cannot diverge from the fingerprint. See `dispatchProviderCall`.
// Task #1924 — initial values are sourced from model-defaults.ts; that file
// is the single source of truth shared with individual provider modules.
export const PROVIDER_DEFAULT_MODELS: Record<ProviderName, string> = {
  openai: OPENAI_DEFAULT_MODEL,
  // Task #1321 — the server-side API key is provisioned for Claude 4 and has
  // NO access to Claude 3.x models (all returned 404). The startup provider
  // health check (server/lib/provider-health.ts) probes the configured model
  // directly. Set ANTHROPIC_DEFAULT_MODEL in env to control which model is
  // tested and used.
  anthropic: ANTHROPIC_DEFAULT_MODEL,
  gemini: GEMINI_DEFAULT_MODEL,
};

export function getDefaultModelForProvider(provider: ProviderName): string {
  return PROVIDER_DEFAULT_MODELS[provider];
}

export interface ProviderCallOptions {
  provider: ProviderName;
  messages: ModelMessage[];
  model?: string;
  maxTokens?: number;
  userApiKey?: string;
  skipInspection?: boolean;
  /**
   * Task #907 — optional phase / subcall context narrows the coalescing
   * fingerprint so two calls from different phases never collide even if
   * their prompt content happens to align. Omit when the call is a
   * one-off helper (e.g. baseline sidecar) — then prompt content alone
   * scopes the fingerprint.
   */
  phaseId?: string;
  subcallType?: string;
  /**
   * Task #907 — explicit attempt index for retry paths. Identical
   * prompts on consecutive attempts must remain independent samples;
   * the retry-manager threads its loop counter through here. Defaults
   * to 0 for one-off callers.
   */
  attempt?: number;
  /**
   * Task #907 — opt-out of in-flight coalescing for this call site. Used
   * by call sites where a per-attempt independent execution is part of
   * the protocol identity (e.g. adversarial-challenge probes that must
   * each be a fresh sample). Default false — coalescing is the safe
   * choice for everything else.
   */
  noCoalesce?: boolean;
  /**
   * Task #1358 — optional session id threaded into the concurrency
   * throttle so per-session queue telemetry (wait time, depth, admission
   * state) is mirrored into adaptiveIntelligence for observability. When
   * omitted, only global console queue logs are emitted.
   */
  sessionId?: number;
  /**
   * Task #1104 — optional caller AbortSignal threaded into the
   * underlying provider fetch. When the synthesizer's per-rung
   * wall-clock kill (or watchdog stall reap) fires, this signal
   * propagates into the in-flight HTTP request so the socket actually
   * closes — preventing the "phantom in-flight" condition that pinned
   * the concurrency throttle slot in production run #93.
   *
   * Note: when set, this signal is composed with each provider's own
   * default ceiling (60s for Anthropic/Gemini, 90s for OpenAI). Either
   * source aborts the fetch.
   */
  signal?: AbortSignal;
  /**
   * Task #1752 — explicit BYOK OpenAI user API key for call sites that
   * always target OpenAI and need to bill the user rather than the operator
   * (e.g. the inter-phase semantic verifier).
   *
   * IMPORTANT: This field is intentionally separate from `userApiKey`.
   * `userApiKey` carries the session's primary provider key, which may be
   * an Anthropic or Gemini key. Forwarding that key to callOpenAI during
   * provider failover would cause authentication failures. `openAiUserApiKey`
   * is only set by call sites that (a) always use provider="openai" and (b)
   * have already confirmed the key belongs to OpenAI (e.g. BYOK provider is
   * "openai"). dispatchProviderCall passes this field — and only this field —
   * to callOpenAI as the BYOK key. Retry/failover paths must never set this.
   */
  openAiUserApiKey?: string;
  /**
   * Governor complexity tier for the session — threaded from PhaseExecutionContext
   * so the dispatch layer can activate model-tier upgrades:
   *   - "HIGH" + Anthropic → Claude extended thinking block enabled
   *   - "HIGH" + OpenAI + REASONING_ESCALATION_ENABLED → o3 substitution
   * Omit for one-off helper calls (baseline sidecar, semantic verifier) where
   * session tier information is unavailable — standard models are used.
   */
  governorTier?: "LOW" | "MEDIUM" | "HIGH";
  /**
   * Task #2268 — per-run paid opt-in for o3 escalation, threaded from
   * PhaseExecutionContext. When true (and governorTier is "HIGH" and
   * provider is "openai"), this substitutes "o3" for THIS call even if the
   * platform-wide REASONING_ESCALATION_ENABLED flag is OFF. The flag
   * remains the operator default; this field is the per-run override the
   * user already paid for via the invite-code/credit-balance deduction at
   * run creation. Omit/false leaves the platform flag as sole determinant.
   */
  reasoningEscalationOptIn?: boolean;
  /**
   * Structured output schema for synthesis calls. When provided, the schema is
   * passed to each provider to enforce JSON structure at the API level.
   * Replaces regex-based parseCanonicalShell validation with Zod validation.
   * For OpenAI: JSON Schema strict mode. For Anthropic: forced tool use.
   * For Gemini: responseMimeType + responseSchema in generationConfig.
   */
  structuredOutputSchema?: {
    name: string;
    description: string;
    schema: Record<string, unknown>;
    inputSchema?: Record<string, unknown>;
  };
  /**
   * Task #2346 — explicit workload class for priority-based queued admission.
   * Callers that represent background/benchmark work pass WorkloadClass.BACKGROUND;
   * targeted-repair retries pass WorkloadClass.REPAIR. Interactive phase work
   * passes WorkloadClass.PHASE (the default when omitted).
   */
  workloadClass?: WorkloadClass;
}

// Task #907 — `effectiveModel` is the single source of truth: callers may
// pass `model: undefined`, but exactly one resolution happens (in
// `callModel`) and that resolved value is what BOTH the fingerprint and
// the dispatch layer see. Provider modules must always receive an
// explicit model string here so their per-function string defaults can
// never silently substitute a different model than the fingerprint
// recorded.
async function dispatchProviderCall(
  options: ProviderCallOptions,
  effectiveModel: string,
): Promise<ModelCallResult> {
  const { provider, messages, maxTokens, userApiKey, signal, openAiUserApiKey, governorTier, structuredOutputSchema } = options;
  switch (provider) {
    case "openai": {
      // Task #1924 — o3 escalation is resolved BEFORE fingerprinting in
      // callModel. By the time execution reaches here, `effectiveModel` is
      // already "o3" for HIGH-complexity + REASONING_ESCALATION_ENABLED
      // sessions, and unchanged for everything else.
      // Task #1104 — callOpenAI's externalSignal is the 4th parameter.
      // Threading `signal` here lets a synthesizer rung kill the fetch.
      // Task #1752 — pass openAiUserApiKey (5th param, NOT userApiKey) so
      // only explicitly OpenAI-targeted BYOK calls use the user key. The
      // generic `userApiKey` field carries the session's primary provider
      // key (Anthropic/Gemini for non-OpenAI BYOK sessions) and must never
      // be forwarded to callOpenAI — that would break failover auth.
      return callOpenAI(messages, effectiveModel, maxTokens, signal, openAiUserApiKey,
        structuredOutputSchema
          ? { type: "json_schema" as const, json_schema: { name: structuredOutputSchema.name, schema: structuredOutputSchema.schema, strict: true } }
          : undefined);
    }
    case "anthropic": {
      const apiKey = resolveServerApiKey(provider) ?? userApiKey;
      if (!apiKey) throw new Error("Anthropic is not available: no server API key is configured and no user API key was provided.");
      // Task #1924 — pass governorTier to enable extended thinking for HIGH
      // complexity sessions. callAnthropic handles the thinking block and
      // response parsing internally.
      return callAnthropic(messages, apiKey, effectiveModel, signal, governorTier,
        structuredOutputSchema
          ? { name: structuredOutputSchema.name, description: structuredOutputSchema.description, input_schema: structuredOutputSchema.inputSchema ?? structuredOutputSchema.schema }
          : undefined);
    }
    case "gemini": {
      const apiKey = resolveServerApiKey(provider) ?? userApiKey;
      if (!apiKey) throw new Error("Gemini is not available: no server API key is configured and no user API key was provided.");
      return callGemini(messages, apiKey, effectiveModel, signal,
        structuredOutputSchema?.schema, maxTokens);
    }
    default:
      throw new Error(`Provider not configured: ${provider}`);
  }
}

export async function callModel(options: ProviderCallOptions): Promise<ModelCallResult> {
  const { provider, messages, model, maxTokens, userApiKey, skipInspection, phaseId, subcallType, attempt, noCoalesce, openAiUserApiKey } = options;
  // Task #1924 — governorTier stays in `options` and is forwarded intact to
  // dispatchProviderCall; it does not need to be destructured here because
  // the dispatch function reads it directly from the options object.

  if (!skipInspection) {
    inspectOutgoingPrompt(messages);
  }

  _globalLlmCallCount++;
  const ctx = llmCounterStore.getStore();
  if (ctx) ctx.count++;

  // Task #907 — wrap the actual upstream dispatch with the in-flight
  // coalescer. The coalescer is a pure execution optimization: it never
  // alters semantics, and on settle the originator's outcome (success
  // OR failure) is propagated identically to every waiter.
  //
  // SECURITY: the fingerprint is derived from the *effective* credential
  // identity (server key vs. specific BYOK material). Two BYOK callers
  // with byte-identical prompts but different end-user keys will get
  // different fingerprints and therefore distinct upstream executions —
  // preventing any cross-tenant request collapse. Credential material
  // is hashed (sha256), never stored or logged in raw form.
  //
  // Task #1752 — when openAiUserApiKey is set (semantic verifier BYOK path),
  // derive the credential scope from the user key rather than the operator
  // key so calls from different BYOK users with the same prompt do not
  // coalesce. effectiveServerKey is bypassed in this case.
  const effectiveServerKey = resolveServerApiKey(provider);
  const credentialKeyForScope = (provider === "openai" && openAiUserApiKey)
    ? openAiUserApiKey
    : (effectiveServerKey ?? userApiKey);
  const credentialScope = deriveCredentialScope(provider, credentialKeyForScope);
  // Single-source-of-truth model resolution — used by BOTH the
  // fingerprint and the dispatcher so they cannot disagree.
  const effectiveModel = model ?? getDefaultModelForProvider(provider);
  // Task #1924 — resolve the FINAL model (including any tier-based escalation)
  // BEFORE fingerprinting so the coalescer and dispatcher see the same model
  // string. For OpenAI HIGH + REASONING_ESCALATION_ENABLED → "o3". All other
  // combinations are unchanged. Doing this here prevents a class of cross-tier
  // coalescing where a MEDIUM call could receive an o3-generated HIGH response.
  // Task #2268 — a per-run paid opt-in (options.reasoningEscalationOptIn)
  // triggers the same substitution independent of the platform-wide flag.
  // Either the operator flag OR the run-scoped opt-in is sufficient.
  const finalModel = (
    provider === "openai" &&
    options.governorTier === "HIGH" &&
    (featureFlags.reasoningEscalationEnabled || options.reasoningEscalationOptIn === true)
  ) ? "o3" : effectiveModel;
  const fingerprint = noCoalesce
    ? null
    : computeRequestFingerprint({
        provider,
        model: finalModel,
        maxTokens,
        messages,
        phaseId,
        subcallType,
        credentialScope,
        attempt,
        // Task #1924 — tier alters the upstream request body (Anthropic extended
        // thinking) so two calls with identical prompts but different tiers MUST
        // NOT coalesce. Including it here ensures distinct fingerprints.
        governorTier: options.governorTier,
        // Task #2268 — finalModel already encodes the opt-in's effect on model
        // choice (e.g. "o3"), so the fingerprint naturally differs whenever the
        // opt-in changes the resolved model. No separate field is needed here.
      });

  // Coalesce BEFORE any slot acquisition so that:
  //  - Waiters do not consume a concurrency or provider slot (only the
  //    originator does); coalesced duplicates share the result for free.
  //  - Duplicates that arrive while the originator is queued still find the
  //    in-flight entry and join it, maximising dedupe under back-pressure.
  //
  // Slot acquisition order — provider-first (Task #2690):
  //   Non-batch path: acquireProviderSlot FIRST, then withConcurrencyThrottle.
  //     A caller only occupies a global execution slot once it has a guaranteed
  //     provider slot. This prevents a saturated OpenAI lane from holding all
  //     MAX_CONCURRENT global slots while Anthropic, Gemini, and BYOK sessions
  //     cannot proceed — fixing the cross-provider starvation identified in the
  //     pre-release audit.
  //
  //   Batch path: a batch-bypass token (pre-reserved global capacity) is already
  //     held before _dispatchWithProviderCap runs. Provider slot is acquired
  //     next — ordering is token → provider, which is correct for the batch
  //     context (the pre-reservation established global priority; the per-provider
  //     cap then limits burst within that reservation).

  // Task #2690 ext — batch tokens are now soft concurrency counters only (no
  // pre-reserved global slots). Both batch and non-batch paths use the same
  // provider-first ordering: acquireProviderSlot BEFORE withConcurrencyThrottle.
  // This ensures a saturated provider lane cannot strand global capacity needed
  // by other providers, BYOK, or synthesis traffic.
  const _batchTokenRelease = tryAcquireBatchToken();
  try {
    const outcome: CoalesceOutcome = await coalesceInFlight(
      fingerprint,
      // ── Unified provider-first path ──────────────────────────────────────────
      // Acquire the per-provider slot FIRST, then claim a global execution slot
      // via withConcurrencyThrottle. A caller only occupies a global slot once it
      // has a guaranteed provider slot — preventing cross-provider starvation.
      // The batch token (if present) is replenished in the finally block below;
      // it no longer bypasses withConcurrencyThrottle (Task #2690 ext).
      async () => {
        // Task #2699 — measure provider-slot acquisition wait time so the
        // retry-manager can separate queue wait from actual LLM generation
        // time in the phase_timings audit record.
        const _slotAcquireStart = Date.now();
        const _releaseProviderSlot = await acquireProviderSlot(provider);
        const _queueWaitMs = Date.now() - _slotAcquireStart;
        try {
          const result = await withConcurrencyThrottle(
            () => dispatchProviderCall(options, finalModel),
            {
              sessionId: options.sessionId,
              workloadClass: options.workloadClass ?? WorkloadClass.PHASE,
              signal: options.signal,
            },
          );
          // Attach slot-acquisition wait so retry-manager can accumulate it
          // separately from the actual LLM generation window.
          return { ...result, queueWaitMs: _queueWaitMs };
        } finally {
          _releaseProviderSlot();
        }
      },
      // Task #2231 (R5) — session-scope the in-flight key so identical
      // concurrent calls from different sessions never share an upstream
      // execution. Missing sessionId fails closed inside the coalescer.
      options.sessionId,
    );
    return outcome.result;
  } finally {
    if (_batchTokenRelease) _batchTokenRelease(); // replenish token for sequential retries
  }
}

export type ProviderStatus = "ACTIVE" | "BYOK" | "UNAVAILABLE";

const BYOK_SUPPORTED_PROVIDERS: Set<ProviderName> = new Set(["anthropic", "gemini"]);

function resolveProviderStatus(provider: ProviderName): ProviderStatus {
  if (provider === "openai") return "ACTIVE";
  if (resolveServerApiKey(provider)) return "ACTIVE";
  if (BYOK_SUPPORTED_PROVIDERS.has(provider)) return "BYOK";
  return "UNAVAILABLE";
}

export function getProviderStatus(): Record<ProviderName, ProviderStatus> {
  return {
    openai: resolveProviderStatus("openai"),
    anthropic: resolveProviderStatus("anthropic"),
    gemini: resolveProviderStatus("gemini"),
  };
}

export const PROVIDER_STATUS = getProviderStatus();

const ALL_PROVIDERS: ProviderName[] = ["openai", "anthropic", "gemini"];

function getConfiguredFailoverPriority(): ProviderName[] {
  const envVal = process.env.FAILOVER_PROVIDER_PRIORITY;
  if (envVal) {
    const parsed = envVal
      .split(",")
      .map(s => s.trim().toLowerCase())
      .filter((s): s is ProviderName => ALL_PROVIDERS.includes(s as ProviderName));
    if (parsed.length > 0) return parsed;
  }
  // Default failover chain: OpenAI → Gemini → Anthropic (last resort).
  // Anthropic is included by default because failing a user session costs more
  // than an additional API call. To override, set FAILOVER_PROVIDER_PRIORITY env var.
  return ["openai", "gemini", "anthropic"];
}

function isProviderAvailableAsFailover(provider: ProviderName): boolean {
  // Task #1547 — Skip any provider that has been runtime-marked as credits_exhausted.
  // This is set when a live API call returns HTTP 400 with a billing signal,
  // ensuring subsequent calls in the same process don't waste a round-trip.
  if (_providerCreditExhaustedSet.has(provider)) return false;

  // Task #1547 — Also exclude providers with hard-failure probe states.
  // auth_invalid: key rejected → always skip (will never succeed without operator action).
  // credits_exhausted (probe-detected): billing signal → skip same as runtime flag.
  // transient_degraded (5xx/network): may self-heal → keep in failover chain.
  // provider_unavailable: non-recoverable non-200 → skip.
  // Read provider health via the registered getter (set by provider-health.ts at
  // module-evaluation time).  Null means we are in a test environment where the
  // health module was never loaded — treat all providers as healthy in that case.
  if (_providerHealthGetter !== null) {
    const ph = _providerHealthGetter();
    const probedStatus = ph[provider]?.status;
    if (
      probedStatus === "auth_invalid" ||
      probedStatus === "credits_exhausted" ||
      probedStatus === "provider_unavailable"
    ) return false;
  }

  if (provider === "openai") {
    return resolveProviderStatus(provider) === "ACTIVE";
  }
  // Task #1352 — Anthropic: also require that the health probe confirmed at
  // least one accessible model. Without this gate, every genuine GPT failure
  // burns a guaranteed 404 round-trip against Anthropic when the API key has
  // no model access, wasting the retry budget and masking the real failure.
  if (provider === "anthropic") {
    if (isAnthropicDailyCircuitOpen()) return false;
    return _anthropicFailoverEnabled && !!resolveServerApiKey(provider);
  }
  return !!resolveServerApiKey(provider);
}

export function getFailoverProviders(
  primaryProvider: ProviderName,
  _userApiKey?: string
): ProviderName[] {
  const priority = getConfiguredFailoverPriority();
  const ordered: ProviderName[] = [];

  // Include primary only if it is not known to be unhealthy.
  // Hard-failure probe states (auth_invalid, credits_exhausted, provider_unavailable)
  // on the primary are treated identically to a runtime credits_exhausted flag: the
  // primary is excluded so the failover loop does not re-allocate budget to it.
  let _primaryExcluded = _providerCreditExhaustedSet.has(primaryProvider);
  if (!_primaryExcluded && _providerHealthGetter !== null) {
    const ph = _providerHealthGetter();
    const primaryProbedStatus = ph[primaryProvider]?.status;
    if (
      primaryProbedStatus === "auth_invalid" ||
      primaryProbedStatus === "credits_exhausted" ||
      primaryProbedStatus === "provider_unavailable"
    ) {
      _primaryExcluded = true;
    }
  }
  if (!_primaryExcluded) {
    ordered.push(primaryProvider);
  }

  for (const candidate of priority) {
    if (candidate === primaryProvider) continue;
    if (isProviderAvailableAsFailover(candidate)) {
      ordered.push(candidate);
    }
  }

  return ordered;
}

export function isRetryableProviderError(error: unknown): boolean {
  // Task #1547 — Delegate to classifyProviderError for consistent classification.
  // Credit exhaustion (HTTP 400 billing signal) returns false — it is NOT retryable
  // within the same provider. The baseline-runner failover loop uses classifyProviderError
  // directly to detect credit exhaustion and switch to the next provider instead.
  return classifyProviderError(error).isRetryable;
}

// Task #1547 — Exported for baseline runner and runtime engine to detect
// credit exhaustion during live calls and immediately mark the provider
// as exhausted, then trigger failover to the next available provider.
export function isCreditsExhaustedError(error: unknown): boolean {
  return classifyProviderError(error).isCreditsExhausted;
}

export { type ModelMessage, type ModelCallResult, type ContentBlock };
