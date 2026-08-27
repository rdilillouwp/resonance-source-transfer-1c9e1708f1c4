import { AsyncLocalStorage } from "node:async_hooks";
import { callOpenAI, type ModelMessage, type ModelCallResult, type ContentBlock } from "./openai";
import { callAnthropic } from "./anthropic";
import { featureFlags } from "../feature-flags";
import { callGemini } from "./gemini";
import { inspectOutgoingPrompt } from "../prompt-inspector";
import { withConcurrencyThrottle, tryAcquireBatchToken, WorkloadClass, acquireProviderSlot, ProviderCapTimeoutError, QueueAbortError } from "../concurrency-throttle";
import { computeRequestFingerprint, deriveCredentialScope } from "./request-fingerprint";
import { coalesceInFlight, type CoalesceOutcome } from "./coalescer";
import {
  createProviderAttemptSignal,
  type ProviderProgressWatchdogConfig,
} from "./provider-attempt-signal";
import { OPENAI_DEFAULT_MODEL, OPENAI_REASONING_ESCALATION_MODEL, ANTHROPIC_DEFAULT_MODEL, GEMINI_DEFAULT_MODEL } from "./model-defaults";
import {
  executeRuntimeModelWaterfall,
  getRuntimeProviderPriority,
  markRuntimeProviderFailure,
  clearRuntimeProviderFailure,
  getRuntimeProviderSkipReason,
  isRuntimeModelCascadeExhaustedError,
  unwrapRuntimeCascadeError,
  type RuntimeModelFailureKind,
  type RuntimeProviderName,
  type RuntimeModelAttemptTrace,
} from "./runtime-model-cascade";
import {
  assertValidProviderJsonSchema,
  isDeterministicProviderRequestContractError,
} from "../provider-request-contract";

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
export { type ProviderProgressWatchdogConfig } from "./provider-attempt-signal";
export {
  getProviderModelPriority,
  getRuntimeProviderPriority,
  getRuntimeModelHealthSnapshot,
  clearRuntimeModelHealth,
  type RuntimeModelHealthRecord,
  type RuntimeModelAttemptTrace as RuntimeCascadeAttemptTrace,
} from "./runtime-model-cascade";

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

// Legacy compatibility entrypoint retained for provider-health.ts and existing
// admin/tests.  The canonical provider circuit now lives in
// runtime-model-cascade.ts; there is no second Anthropic-only boolean.
export function setAnthropicFailoverEnabled(enabled: boolean): void {
  const prior = getRuntimeProviderSkipReason("anthropic");
  if (enabled) {
    clearRuntimeProviderFailure("anthropic");
    if (prior) {
      console.log("[provider-health] Anthropic failover ENABLED — provider health recovered");
    }
    return;
  }
  // Preserve a more specific provider-wide reason already recorded by the
  // probe (for example credits_exhausted or auth_failure). The legacy bridge
  // must never overwrite that evidence with the less-specific unavailable
  // classification.
  if (!prior) {
    markRuntimeProviderFailure(
      "anthropic",
      "model_unavailable",
      "provider health probe found no accessible approved Anthropic model",
    );
    console.warn("[provider-health] WARN: Anthropic failover DISABLED — no accessible approved model found");
  }
}

// Task #1547 — Per-provider runtime credit-exhaustion state.
// When a runtime API call (baseline, phase, synthesis) returns HTTP 400 with
// a credit/billing signal, the provider is immediately marked exhausted so
// subsequent calls in the same process (e.g. the baseline runner failover
// loop) skip it without burning another round-trip. The flag is cleared by
// a successful probe (manual refresh or periodic reprobe).
const _sessionAnthropicFailoverCounts = new Map<number, number>();

/**
 * Historical cost guards are retained only as an explicit operator opt-in.
 * The runtime contract is availability-first: a healthy configured provider
 * must not disappear from the waterfall merely because a hidden daily/session
 * cost counter was reached.
 */
function providerFailoverCostGuardEnabled(): boolean {
  return process.env.PROVIDER_FAILOVER_COST_GUARD_ENABLED === "1" ||
    process.env.PROVIDER_FAILOVER_COST_GUARD_ENABLED === "true";
}

function readPositiveInt(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function maxAnthropicFailoverCallsPerSession(): number {
  return readPositiveInt("MAX_ANTHROPIC_FAILOVER_CALLS_PER_SESSION", 3);
}

export function incrementSessionAnthropicFailover(sessionId: number): void {
  _sessionAnthropicFailoverCounts.set(
    sessionId,
    (_sessionAnthropicFailoverCounts.get(sessionId) ?? 0) + 1,
  );
}

export function isSessionAnthropicBudgetExhausted(sessionId: number): boolean {
  if (!providerFailoverCostGuardEnabled()) return false;
  return (_sessionAnthropicFailoverCounts.get(sessionId) ?? 0) >=
    maxAnthropicFailoverCallsPerSession();
}

export function clearSessionAnthropicFailoverBudget(sessionId: number): void {
  _sessionAnthropicFailoverCounts.delete(sessionId);
}

let _dailyAnthropicFailoverCount = 0;
let _dailyAnthropicFailoverResetDate = new Date().toDateString();

function maxAnthropicFailoverCallsPerDay(): number {
  return readPositiveInt("MAX_ANTHROPIC_FAILOVER_CALLS_PER_DAY", 50);
}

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
  if (!providerFailoverCostGuardEnabled()) return false;
  _checkAndResetDailyAnthropicCounter();
  return _dailyAnthropicFailoverCount >= maxAnthropicFailoverCallsPerDay();
}

export function getAnthropicFailoverStats(): {
  today: number;
  max: number;
  circuitOpen: boolean;
  costGuardEnabled: boolean;
} {
  _checkAndResetDailyAnthropicCounter();
  const max = maxAnthropicFailoverCallsPerDay();
  return {
    today: _dailyAnthropicFailoverCount,
    max,
    circuitOpen: providerFailoverCostGuardEnabled() && _dailyAnthropicFailoverCount >= max,
    costGuardEnabled: providerFailoverCostGuardEnabled(),
  };
}

function isRuntimeProviderName(provider: string): provider is ProviderName {
  return provider === "openai" || provider === "gemini" || provider === "anthropic";
}

export function setProviderCreditExhausted(provider: string): void {
  if (!isRuntimeProviderName(provider)) return;
  const prior = getRuntimeProviderSkipReason(provider);
  // Idempotent compatibility bridge. The canonical waterfall may already have
  // recorded the provider-wide failure before a legacy outer retry loop sees
  // the same error; do not multiply the quarantine TTL for one upstream event.
  if (prior?.kind === "credits_exhausted") return;
  console.warn(`[provider-runtime] ${provider} marked as credits_exhausted — canonical provider circuit will skip it until health recovery`);
  markRuntimeProviderFailure(provider, "credits_exhausted", "provider credit exhaustion marker");
}

export function clearProviderCreditExhausted(provider: string): void {
  if (isRuntimeProviderName(provider)) clearRuntimeProviderFailure(provider);
}

export function isProviderCreditExhausted(provider: string): boolean {
  return isRuntimeProviderName(provider) &&
    getRuntimeProviderSkipReason(provider)?.kind === "credits_exhausted";
}

export function getExhaustedProviders(): string[] {
  return (["openai", "gemini", "anthropic"] as const)
    .filter(provider => getRuntimeProviderSkipReason(provider)?.kind === "credits_exhausted");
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
  const normalizedError = unwrapRuntimeCascadeError(error);

  // Preserve typed concurrency/cancellation semantics even when the error was
  // wrapped by the canonical model cascade.
  if (normalizedError instanceof QueueAbortError) {
    return { isCreditsExhausted: false, isRetryable: false, isAuthFailure: false, isNetworkError: false, isRateLimited: false };
  }
  if (normalizedError instanceof ProviderCapTimeoutError) {
    return { isCreditsExhausted: false, isRetryable: true, isAuthFailure: false, isNetworkError: false, isRateLimited: false };
  }

  const message = normalizedError instanceof Error ? normalizedError.message : String(normalizedError);
  const e = (normalizedError !== null && typeof normalizedError === "object") ? normalizedError as Record<string, unknown> : {};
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

export type ProviderName = RuntimeProviderName;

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
  /**
   * Runtime calls default to the canonical strongest-first model cascade.
   * `exact` is reserved for benchmark controls/judges, health probes and other
   * instrumentation that must target one named model for attribution.
   */
  modelSelectionMode?: "runtime_cascade" | "exact";
  /**
   * Exact-model instruments must set this to false. Production runtime calls
   * may not disable provider fallback: the canonical waterfall always exhausts
   * the selected provider and then continues across the configured providers.
   */
  providerFallback?: boolean;
  /** Stable semantic role used for role-scoped model health (e.g. route_classifier). */
  role?: string;
  /** Rare instrumentation calls may intentionally accept an empty body. Runtime defaults false. */
  allowEmptyOutput?: boolean;
  /**
   * Optional ceiling for ONE model candidate inside the runtime waterfall.
   * When this expires, only that candidate is aborted and the cascade advances
   * to the next approved model/provider. The caller's `signal` remains the
   * authoritative whole-operation cancellation signal.
   *
   * Exact-model instruments ignore this field because they intentionally make
   * one named call and own their own timeout semantics.
   */
  modelAttemptTimeoutMs?: number;
  /** Synthesis-only deterministic temperature; ignored by providers that do not support it. */
  temperature?: number;
  /** Internal marker: the cascade wrapper already resolved o3/model escalation for this attempt. */
  cascadeResolvedModel?: boolean;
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
   * Optional visible-content progress hook. Providers invoke it only for
   * actual streamed text deltas; callers must not infer completion from it.
   */
  onProgress?: (delta: string) => void;
  /**
   * Optional first-visible-event and stream-idle limits for a single OpenAI
   * candidate inside the canonical runtime waterfall. These limits abort only
   * the stalled candidate; the caller signal and phase-wide ceiling remain
   * authoritative for the overall operation.
   */
  progressWatchdog?: ProviderProgressWatchdogConfig;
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
  const { provider, messages, maxTokens, userApiKey, signal, openAiUserApiKey, governorTier, structuredOutputSchema, temperature, onProgress } = options;
  switch (provider) {
    case "openai": {
      // Task #1924 — o3 escalation is resolved BEFORE fingerprinting in
      // callModel. By the time execution reaches here, `effectiveModel` is
      // already "o3" for HIGH-complexity + REASONING_ESCALATION_ENABLED
      // sessions, and unchanged for everything else.
      // Task #1104 — callOpenAI's externalSignal is the 4th parameter.
      // Threading `signal` here lets a synthesizer rung kill the fetch.
      // Runtime waterfall contract: a generic BYOK key belongs only to the
      // caller-selected provider. When that provider is OpenAI, treat
      // `userApiKey` as an OpenAI key unless the explicit OpenAI field is set.
      // Fallback attempts clear both fields before dispatch, so a key is never
      // forwarded across providers.
      const effectiveOpenAiUserApiKey = openAiUserApiKey ?? userApiKey;
      return callOpenAI(messages, effectiveModel, maxTokens, signal, effectiveOpenAiUserApiKey,
        structuredOutputSchema
          ? { type: "json_schema" as const, json_schema: { name: structuredOutputSchema.name, schema: structuredOutputSchema.schema, strict: true } }
          : undefined,
        temperature,
        onProgress);
    }
    case "anthropic": {
      const apiKey = userApiKey ?? resolveServerApiKey(provider);
      if (!apiKey) throw new Error("Anthropic is not available: no server API key is configured and no user API key was provided.");
      // Task #1924 — pass governorTier to enable extended thinking for HIGH
      // complexity sessions. callAnthropic handles the thinking block and
      // response parsing internally.
      return callAnthropic(messages, apiKey, effectiveModel, signal, governorTier,
        structuredOutputSchema
          ? { name: structuredOutputSchema.name, description: structuredOutputSchema.description, input_schema: structuredOutputSchema.inputSchema ?? structuredOutputSchema.schema }
          : undefined,
        temperature);
    }
    case "gemini": {
      const apiKey = userApiKey ?? resolveServerApiKey(provider);
      if (!apiKey) throw new Error("Gemini is not available: no server API key is configured and no user API key was provided.");
      return callGemini(messages, apiKey, effectiveModel, signal,
        structuredOutputSchema?.schema, maxTokens);
    }
    default:
      throw new Error(`Provider not configured: ${provider}`);
  }
}

async function callModelExact(options: ProviderCallOptions): Promise<ModelCallResult> {
  const { provider, messages, model, maxTokens, userApiKey, skipInspection, phaseId, subcallType, attempt, noCoalesce, openAiUserApiKey } = options;
  if (options.structuredOutputSchema?.schema !== undefined) {
    assertValidProviderJsonSchema(options.structuredOutputSchema.schema);
  }
  if (options.structuredOutputSchema?.inputSchema !== undefined) {
    assertValidProviderJsonSchema(options.structuredOutputSchema.inputSchema);
  }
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
  const effectiveOpenAiUserApiKey = provider === "openai"
    ? (openAiUserApiKey ?? userApiKey)
    : undefined;
  const credentialKeyForScope = provider === "openai"
    ? (effectiveOpenAiUserApiKey ?? effectiveServerKey)
    : (userApiKey ?? effectiveServerKey);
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
    options.modelSelectionMode !== "exact" &&
    !options.cascadeResolvedModel &&
    (featureFlags.reasoningEscalationEnabled || options.reasoningEscalationOptIn === true)
  ) ? OPENAI_REASONING_ESCALATION_MODEL : effectiveModel;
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

/**
 * OpenAI-only path for the inter-phase semantic verifier.
 *
 * This deliberately enters through callModelExact rather than calling OpenAI
 * directly, retaining inspection, in-flight coalescing, provider-slot
 * admission, and global-throttle ordering while opting out of the runtime
 * cross-provider waterfall.
 */
export async function callSemanticVerifierModel(
  options: Omit<ProviderCallOptions, "provider" | "modelSelectionMode" | "providerFallback">,
): Promise<ModelCallResult> {
  return callModelExact({
    ...options,
    provider: "openai",
    model: options.model ?? OPENAI_DEFAULT_MODEL,
    modelSelectionMode: "exact",
    providerFallback: false,
    role: options.role ?? "semantic_verifier",
    // A coalesced waiter cannot receive the originator's live deltas. Keep
    // ordinary verifier calls coalesced, but make progress-bearing calls their
    // own execution so every supplied callback observes its own stream.
    noCoalesce: options.noCoalesce ?? Boolean(options.onProgress),
  });
}


function classifyRuntimeModelAttemptFailure(error: unknown): RuntimeModelFailureKind {
  const root = unwrapRuntimeCascadeError(error);
  const classification = classifyProviderError(root);
  const message = (root instanceof Error ? root.message : String(root)).toLowerCase();
  const status = classification.httpStatus;

  if (
    message.includes("cancelled by caller") ||
    message.includes("aborted") ||
    (root instanceof Error && root.name === "AbortError")
  ) return "cancelled";

  if (classification.isCreditsExhausted) return "credits_exhausted";

  // Some providers/gateways use HTTP 403 for model-level entitlement rather
  // than credential failure. Detect those model-access signals before the
  // generic 401/403 auth classifier so a single inaccessible model falls
  // through to the next approved model instead of disabling the provider.
  if (
    status === 404 ||
    message.includes("model_not_found") ||
    message.includes("model not found") ||
    message.includes("does not exist") ||
    message.includes("no access to model") ||
    message.includes("does not have access to") ||
    message.includes("do not have access to") ||
    message.includes("not authorized to use model") ||
    message.includes("unknown model")
  ) return "model_unavailable";

  if (classification.isAuthFailure) return "auth_failure";

  if (isDeterministicProviderRequestContractError(root)) return "request_invalid";

  const capabilitySignal =
    message.includes("unsupported") ||
    message.includes("does not support") ||
    message.includes("not supported") ||
    message.includes("response_format") ||
    message.includes("response schema") ||
    message.includes("tool use") ||
    message.includes("web_search");
  if ((status === 400 || status === 422) && capabilitySignal) {
    return "capability_unsupported";
  }

  // Caller/schema/prompt errors are not model availability failures. Replaying
  // the same invalid request against every model/provider only burns time and
  // money and can hide the actual programming defect.
  if (status === 400 || status === 422) return "request_invalid";

  if (classification.isRateLimited) return "rate_limited";
  if (classification.isNetworkError || (typeof status === "number" && status >= 500)) {
    return "provider_transient";
  }
  if (classification.isRetryable) return "transient";
  return "unknown";
}

function formatCascadeFailure(attempts: RuntimeModelAttemptTrace[]): string {
  return attempts.map(a => `${a.provider}/${a.model}:${a.outcome}${a.failureKind ? `(${a.failureKind})` : ""}`).join(" -> ");
}

class RuntimeAttemptTimeoutError extends Error {
  readonly originalError: unknown;

  constructor(timeoutMs: number, originalError: unknown) {
    super(`Runtime model attempt timed out after ${timeoutMs}ms`);
    this.name = "RuntimeAttemptTimeoutError";
    this.originalError = originalError;
    if (originalError instanceof Error) {
      (this as Error & { cause?: unknown }).cause = originalError;
    }
  }
}

function persistCascadeAuditBestEffort(
  sessionId: number | undefined,
  action: "model_cascade_completed" | "model_cascade_fallback" | "model_cascade_exhausted",
  role: string,
  attempts: RuntimeModelAttemptTrace[],
  selected?: { provider: ProviderName; model: string },
): void {
  if (!sessionId) return;
  // Do not make model routing depend on audit persistence. The event contains
  // only provider/model outcomes — never prompts, credentials, or user text.
  import("../audit-logger")
    .then(({ logSessionEvent }) => logSessionEvent(sessionId, action, {
      role,
      selectedProvider: selected?.provider ?? null,
      selectedModel: selected?.model ?? null,
      attempts: attempts.map(a => ({
        provider: a.provider,
        model: a.model,
        attemptNumber: a.attemptNumber ?? null,
        startedAt: a.startedAt ?? null,
        finishedAt: a.finishedAt ?? null,
        outcome: a.outcome,
        failureKind: a.failureKind ?? null,
        finishReason: a.finishReason ?? null,
        visibleOutputLength: a.visibleOutputLength ?? null,
        promptTokens: a.promptTokens ?? null,
        completionTokens: a.completionTokens ?? null,
        providerRequestId: a.providerRequestId ?? null,
        durationMs: a.durationMs ?? null,
        healthScope: a.healthScope ?? "operator",
      })),
    }))
    .catch((err: unknown) => {
      console.warn(`[MODEL-CASCADE] audit persistence failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`);
    });
}

function operatorHealthScope(_provider: ProviderName): string {
  // Provider is already part of every health-map key. A single stable operator
  // scope keeps runtime calls, boot probes, and legacy provider-health bridges
  // on the same circuit without exposing credential material.
  return "operator";
}

/**
 * Return the key that is legally usable for the primary provider only.
 * A generic session BYOK key may target OpenAI, Anthropic, or Gemini; it is
 * never forwarded to any fallback provider.
 */
function getPrimaryByokKey(options: ProviderCallOptions): string | undefined {
  if (options.provider === "openai") {
    return options.openAiUserApiKey ?? options.userApiKey;
  }
  return options.userApiKey;
}

function runtimeAttemptHealthScope(
  options: ProviderCallOptions,
  candidate: { provider: ProviderName },
): string {
  if (candidate.provider === options.provider) {
    const byokKey = getPrimaryByokKey(options);
    if (byokKey) return deriveCredentialScope(candidate.provider, byokKey);
  }
  return operatorHealthScope(candidate.provider);
}

function readRuntimeAttemptTimeout(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/**
 * One model candidate must not hold the whole runtime waterfall indefinitely.
 * The caller's AbortSignal remains the whole-operation ceiling. These defaults
 * are role-aware and operator-overridable; an explicit per-call value always
 * wins.
 */
export function resolveRuntimeModelAttemptTimeoutMs(
  role: string,
  explicit?: number,
): number {
  if (typeof explicit === "number" && Number.isFinite(explicit) && explicit > 0) {
    return Math.floor(explicit);
  }

  const normalizedRole = role.toLowerCase();
  if (
    normalizedRole.includes("classifier") ||
    normalizedRole.includes("routing") ||
    normalizedRole.includes("pre_scan") ||
    normalizedRole.includes("verifier") ||
    normalizedRole.includes("quality_gate") ||
    normalizedRole.includes("helper")
  ) {
    return readRuntimeAttemptTimeout("RUNTIME_HELPER_MODEL_ATTEMPT_TIMEOUT_MS", 30_000);
  }

  if (
    normalizedRole.includes("synthesis") ||
    normalizedRole.startsWith("phase:")
  ) {
    return readRuntimeAttemptTimeout("RUNTIME_GENERATION_MODEL_ATTEMPT_TIMEOUT_MS", 90_000);
  }

  return readRuntimeAttemptTimeout("RUNTIME_MODEL_ATTEMPT_TIMEOUT_MS", 60_000);
}

/**
 * Canonical RESONANCE runtime call.
 *
 * Default behavior is the production contract: strongest approved model first,
 * then lower approved models, then the next available provider's strongest
 * model. Callers no longer own their own mini-first arrays. Exact-model mode is
 * opt-in and intended only for benchmark/control instrumentation.
 */
export async function callModel(options: ProviderCallOptions): Promise<ModelCallResult> {
  const role = options.role?.trim();
  if (!role) {
    throw new Error("[MODEL-CASCADE] every callModel call must provide a stable semantic role");
  }

  if (options.modelSelectionMode === "exact") {
    if (!options.model?.trim()) {
      throw new Error("[MODEL-CASCADE] exact-model calls must name the exact model for attribution");
    }
    if (options.providerFallback !== false) {
      throw new Error("[MODEL-CASCADE] exact-model calls must set providerFallback=false");
    }
    const result = await callModelExact(options);
    return { ...result, provider: options.provider };
  }

  if (options.providerFallback === false) {
    throw new Error(
      "[MODEL-CASCADE] production runtime calls may not disable provider fallback; " +
      "providerFallback=false is reserved for exact-model instrumentation",
    );
  }

  const reasoningEscalation =
    options.provider === "openai" &&
    options.governorTier === "HIGH" &&
    (featureFlags.reasoningEscalationEnabled || options.reasoningEscalationOptIn === true);

  const providers = getFailoverProviders(
    options.provider,
    getPrimaryByokKey(options),
  );

  // If every provider is temporarily filtered during startup/test setup, call
  // the requested provider once so the caller receives the real provider error
  // rather than a synthetic empty-plan failure.
  if (providers.length === 0) providers.push(options.provider);

  let firstExecutionAttempt = true;
  try {
    const execution = await executeRuntimeModelWaterfall<ModelCallResult>({
      primaryProvider: options.provider,
      providers,
      requestedModel: options.model,
      reasoningEscalation,
      role,
      signal: options.signal,
      healthScope: candidate => runtimeAttemptHealthScope(options, candidate),
      execute: async ({ provider, model }) => {
        const attemptTimeoutMs = resolveRuntimeModelAttemptTimeoutMs(
          role,
          options.modelAttemptTimeoutMs,
        );
        const progressWatchdog = provider === "openai"
          ? options.progressWatchdog
          : undefined;
        const attemptSignal = createProviderAttemptSignal(
          options.signal,
          attemptTimeoutMs,
          progressWatchdog,
        );
        try {
          // A generic BYOK key belongs only to the user's selected provider.
          // Never forward it into another provider during failover.
          const attemptOptions: ProviderCallOptions = {
            ...options,
            provider,
            model,
            modelSelectionMode: "exact",
            providerFallback: false,
            cascadeResolvedModel: true,
            signal: attemptSignal.signal,
            onProgress: attemptSignal.onProgress
              ? (delta: string) => {
                  attemptSignal.onProgress?.(delta);
                  options.onProgress?.(delta);
                }
              : options.onProgress,
            // A coalesced waiter cannot receive the originator's live deltas.
            // Provider-progress watchdogs therefore require an independent
            // execution for each candidate.
            noCoalesce: options.noCoalesce ?? Boolean(attemptSignal.onProgress ?? options.onProgress),
            userApiKey:
              provider === options.provider && provider !== "openai"
                ? options.userApiKey
                : undefined,
            openAiUserApiKey:
              provider === "openai" && provider === options.provider
                ? getPrimaryByokKey(options)
                : undefined,
            // Prompt inspection is semantic, not per-model. Avoid repeating it
            // for every fallback candidate while preserving call accounting.
            skipInspection: firstExecutionAttempt ? options.skipInspection : true,
          };
          firstExecutionAttempt = false;
          return await callModelExact(attemptOptions);
        } catch (error: unknown) {
          if (attemptSignal.timedOut()) {
            throw new RuntimeAttemptTimeoutError(
              attemptSignal.timeoutMs() || attemptTimeoutMs,
              error,
            );
          }
          throw error;
        } finally {
          attemptSignal.dispose();
        }
      },
      classifyError: (error) =>
        error instanceof RuntimeAttemptTimeoutError
          ? "transient"
          : classifyRuntimeModelAttemptFailure(error),
      validateResult: (result) => {
        const output = result.output ?? "";
        if (!options.allowEmptyOutput && output.trim().length === 0) {
          return {
            ok: false,
            failureKind: "empty_output",
            error: new Error("provider returned empty visible output"),
          };
        }
        return { ok: true };
      },
      summarizeResult: (result) => ({
        finishReason: result.finishReason ?? null,
        visibleOutputLength: typeof result.output === "string" ? result.output.trim().length : 0,
        promptTokens: Number.isFinite(result.promptTokens) ? result.promptTokens : null,
        completionTokens: Number.isFinite(result.completionTokens) ? result.completionTokens : null,
        providerRequestId: result.providerRequestId ?? null,
      }),
      onFailure: ({ provider, model }, kind, error) => {
        // executeRuntimeModelWaterfall already updates the canonical shared
        // health registry when this attempt uses operator credentials. Do not
        // call setProviderCreditExhausted here as a second write: that would
        // double the failure count/TTL. BYOK attempts intentionally mutate no
        // shared provider state.
        console.warn(
          `[MODEL-CASCADE] role=${role} ${provider}/${model} failed ` +
          `kind=${kind}; trying next approved candidate` +
          (error instanceof Error ? ` error=${error.message.slice(0, 300)}` : ""),
        );
      },
    });

    const { value: result, provider, model, attempts } = execution;
    const selectedModel = result.model || model;
    if (attempts.length > 1) {
      console.log(
        `[MODEL-CASCADE] role=${role} selected=${provider}/${selectedModel} ` +
        `path=${formatCascadeFailure(attempts)}`,
      );
    }
    persistCascadeAuditBestEffort(
      options.sessionId,
      attempts.length > 1 ? "model_cascade_fallback" : "model_cascade_completed",
      role,
      attempts,
      { provider, model: selectedModel },
    );
    return {
      ...result,
      provider,
      modelCascade: { role, attempts: [...attempts] },
    };
  } catch (error: unknown) {
    if (isRuntimeModelCascadeExhaustedError(error)) {
      persistCascadeAuditBestEffort(
        options.sessionId,
        "model_cascade_exhausted",
        role,
        error.attempts,
      );
    }
    throw error;
  }
}

export { isRuntimeModelCascadeExhaustedError };

export type ProviderStatus = "ACTIVE" | "BYOK" | "UNAVAILABLE";

const BYOK_SUPPORTED_PROVIDERS: Set<ProviderName> = new Set(["anthropic", "gemini"]);

function hasOpenAICredential(): boolean {
  return Boolean(
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY ||
    process.env.OpenAI ||
    process.env.OPENAI_API_KEY,
  );
}

function resolveProviderStatus(provider: ProviderName): ProviderStatus {
  if (provider === "openai") return hasOpenAICredential() ? "ACTIVE" : "UNAVAILABLE";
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

function getConfiguredFailoverPriority(primaryProvider: ProviderName): ProviderName[] {
  return getRuntimeProviderPriority(primaryProvider);
}

function isProviderAvailableAsFailover(provider: ProviderName): boolean {
  // Task #1547 — Skip any provider that has been runtime-marked as credits_exhausted.
  // This is set when a live API call returns HTTP 400 with a billing signal,
  // ensuring subsequent calls in the same process don't waste a round-trip.
  if (getRuntimeProviderSkipReason(provider, operatorHealthScope(provider))) return false;

  // Do not use the display-oriented provider-health snapshot as a second
  // circuit breaker. That snapshot remains unchanged until the next explicit
  // probe and would keep a recovered provider disabled forever when proactive
  // probing is off. Probe results already populate the canonical TTL-based
  // provider/model health registry checked above, which self-heals when the
  // quarantine expires or a real call succeeds.

  if (provider === "openai") {
    return resolveProviderStatus(provider) === "ACTIVE";
  }
  // Task #1352 — Anthropic: also require that the health probe confirmed at
  // least one accessible model. Without this gate, every genuine GPT failure
  // burns a guaranteed 404 round-trip against Anthropic when the API key has
  // no model access, wasting the retry budget and masking the real failure.
  if (provider === "anthropic") {
    if (isAnthropicDailyCircuitOpen()) return false;
    return !!resolveServerApiKey(provider);
  }
  return !!resolveServerApiKey(provider);
}

export function getFailoverProviders(
  primaryProvider: ProviderName,
  userApiKey?: string,
): ProviderName[] {
  const priority = getConfiguredFailoverPriority(primaryProvider);
  const ordered: ProviderName[] = [];

  // Include primary only if it is not known to be unhealthy.
  // Hard-failure probe states (auth_invalid, credits_exhausted, provider_unavailable)
  // on the primary are treated identically to a runtime credits_exhausted flag: the
  // primary is excluded so the failover loop does not re-allocate budget to it.
  // A user-provided credential belongs to the primary provider and must be
  // tested independently of the operator credential's probe state.
  let _primaryExcluded = !userApiKey && !isProviderAvailableAsFailover(primaryProvider);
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
