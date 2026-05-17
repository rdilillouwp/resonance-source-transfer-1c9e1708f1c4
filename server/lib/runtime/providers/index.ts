import { AsyncLocalStorage } from "node:async_hooks";
import { callOpenAI, type ModelMessage, type ModelCallResult, type ContentBlock } from "./openai";
import { callAnthropic } from "./anthropic";
import { callGemini } from "./gemini";
import { inspectOutgoingPrompt } from "../prompt-inspector";
import { withConcurrencyThrottle, tryAcquireBatchToken } from "../concurrency-throttle";
import { computeRequestFingerprint, deriveCredentialScope } from "./request-fingerprint";
import { coalesceInFlight, type CoalesceOutcome } from "./coalescer";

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
 * Returns the user-facing model for the given provider — the exact model the user selected
 * when they chose that provider from the UI (matching the PROVIDER_LIST in client/src/components/home/types.ts).
 *
 * Baseline calls MUST use this function so that the baseline output is indistinguishable from
 * what that AI would return to any user on a fresh session with no context.
 * - OpenAI → GPT-4o (shown as "GPT-4o" in the UI)
 * - Anthropic → Claude 3.5 Sonnet ("Claude 3.5 Sonnet" in the UI)
 * - Gemini → Gemini 1.5 Flash ("Gemini 1.5 Flash" in the UI)
 *
 * NON-NEGOTIABLE: Never hardcode a model string in a baseline sidecar call site.
 * Always call getDefaultModelForProvider() and update this table if the UI model labels change.
 */
// User-visible default model labels per provider. NOT a parity table
// against per-provider dispatch defaults — Task #907 instead enforces
// safety by having `callModel` resolve `effectiveModel` exactly once
// (using this table) and passing it EXPLICITLY into dispatch, so the
// per-function dispatch defaults are unreachable from `callModel` and
// cannot diverge from the fingerprint. See `dispatchProviderCall`.
export const PROVIDER_DEFAULT_MODELS: Record<ProviderName, string> = {
  openai: "gpt-4o",
  // Task #1321 — the server-side API key is provisioned for Claude 4 and has
  // NO access to Claude 3.x models (all returned 404). The startup provider
  // health check (server/lib/provider-health.ts) probes available models and
  // patches this value at runtime to the first working model it finds. The
  // initial value here is the preferred baseline for BYOK users who bring a
  // Claude 3.5-capable key; it will be overridden immediately on startup if
  // the server-side key reports a different accessible model family.
  // NOTE: This object is intentionally mutable to allow runtime patching by
  // the health-check probe. Do not freeze/seal it.
  anthropic: "claude-sonnet-4-6",
  gemini: "gemini-1.5-flash",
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
  const { provider, messages, maxTokens, userApiKey, signal } = options;
  switch (provider) {
    case "openai":
      // Task #1104 — callOpenAI's externalSignal is the 4th parameter.
      // Threading `signal` here lets a synthesizer rung kill the fetch.
      return callOpenAI(messages, effectiveModel, maxTokens, signal);
    case "anthropic": {
      const apiKey = resolveServerApiKey(provider) ?? userApiKey;
      if (!apiKey) throw new Error("Anthropic is not available: no server API key is configured and no user API key was provided.");
      return callAnthropic(messages, apiKey, effectiveModel, signal);
    }
    case "gemini": {
      const apiKey = resolveServerApiKey(provider) ?? userApiKey;
      if (!apiKey) throw new Error("Gemini is not available: no server API key is configured and no user API key was provided.");
      return callGemini(messages, apiKey, effectiveModel, signal);
    }
    default:
      throw new Error(`Provider not configured: ${provider}`);
  }
}

export async function callModel(options: ProviderCallOptions): Promise<ModelCallResult> {
  const { provider, messages, model, maxTokens, userApiKey, skipInspection, phaseId, subcallType, attempt, noCoalesce } = options;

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
  const effectiveServerKey = resolveServerApiKey(provider);
  const credentialScope = deriveCredentialScope(
    provider,
    effectiveServerKey ?? userApiKey,
  );
  // Single-source-of-truth model resolution — used by BOTH the
  // fingerprint and the dispatcher so they cannot disagree.
  const effectiveModel = model ?? getDefaultModelForProvider(provider);
  const fingerprint = noCoalesce
    ? null
    : computeRequestFingerprint({
        provider,
        model: effectiveModel,
        maxTokens,
        messages,
        phaseId,
        subcallType,
        credentialScope,
        attempt,
      });

  // Coalesce BEFORE the throttle so that:
  //  - waiters do not consume a concurrency slot (only the originator does),
  //  - duplicates that arrive while the originator is queued still find the
  //    in-flight entry and join it, maximizing dedupe under back-pressure.
  // The throttle still bounds the number of *distinct* upstream calls.
  // Task #1403: inside runWithBatchReservation, each LLM call claims ONE token
  // from the pre-reserved pool via tryAcquireBatchToken(). The token is
  // replenished in a finally block so sequential retries each get a fresh
  // bypass without accumulating slot debt. Excess calls (concurrent intra-phase
  // sub-calls that exhaust the token pool) fall back to withConcurrencyThrottle
  // — the global concurrency limit is never exceeded. coalesceInFlight
  // deduplication is preserved in both branches.
  const _batchTokenRelease = tryAcquireBatchToken();
  try {
    const outcome: CoalesceOutcome = await coalesceInFlight(
      fingerprint,
      _batchTokenRelease !== null
        ? () => dispatchProviderCall(options, effectiveModel)
        : () => withConcurrencyThrottle(() => dispatchProviderCall(options, effectiveModel), { sessionId: options.sessionId }),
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
  // Anthropic is NOT in the default failover chain — it is reserved for
  // explicit emergency use only. To enable Anthropic failover, set:
  //   FAILOVER_PROVIDER_PRIORITY=openai,gemini,anthropic  (last resort)
  //   FAILOVER_PROVIDER_PRIORITY=openai,anthropic          (if no Gemini)
  // Without explicit configuration, a failed OpenAI call surfaces as a
  // session error rather than silently burning Anthropic API credits.
  return ["openai", "gemini"];
}

function isProviderAvailableAsFailover(provider: ProviderName): boolean {
  if (provider === "openai") {
    return resolveProviderStatus(provider) === "ACTIVE";
  }
  // Task #1352 — Anthropic: also require that the health probe confirmed at
  // least one accessible model. Without this gate, every genuine GPT failure
  // burns a guaranteed 404 round-trip against Anthropic when the API key has
  // no model access, wasting the retry budget and masking the real failure.
  if (provider === "anthropic") {
    return _anthropicFailoverEnabled && !!resolveServerApiKey(provider);
  }
  return !!resolveServerApiKey(provider);
}

export function getFailoverProviders(
  primaryProvider: ProviderName,
  _userApiKey?: string
): ProviderName[] {
  const priority = getConfiguredFailoverPriority();
  const ordered: ProviderName[] = [primaryProvider];

  for (const candidate of priority) {
    if (candidate === primaryProvider) continue;
    if (isProviderAvailableAsFailover(candidate)) {
      ordered.push(candidate);
    }
  }

  return ordered;
}

export function isRetryableProviderError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : "").toLowerCase();

  if (message.includes("rate limit") || message.includes("429")) return true;

  const e = (error !== null && typeof error === "object") ? error as Record<string, unknown> : {};
  const statusRaw = e["status"] ?? e["statusCode"] ?? (e["response"] as Record<string, unknown> | undefined)?.["status"];
  const status = typeof statusRaw === "number" ? statusRaw : undefined;
  if (typeof status === "number") {
    if (status === 429) return true;
    if (status >= 500 && status < 600) return true;
  }

  if (message.includes("api error 5")) return true;

  if (
    message.includes("econnrefused") ||
    message.includes("etimedout") ||
    message.includes("enotfound") ||
    message.includes("econnreset") ||
    message.includes("fetch failed") ||
    message.includes("network") ||
    message.includes("timed out")
  ) {
    return true;
  }

  if (typeof e["name"] === "string" && e["name"] === "AbortError") return true;
  const code = typeof e["code"] === "string" ? e["code"] : undefined;
  if (code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ENOTFOUND") return true;

  return false;
}

export { type ModelMessage, type ModelCallResult, type ContentBlock };
