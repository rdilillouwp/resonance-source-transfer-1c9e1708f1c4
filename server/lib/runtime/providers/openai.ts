import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { resolveProviderCallTimeoutMs } from "./keepalive-transport";
import { OPENAI_DEFAULT_MODEL } from "./model-defaults";
import type { RuntimeModelAttemptTrace, RuntimeProviderName } from "./runtime-model-cascade";
import { normalizeOpenAIParams, type OpenAICallParams } from "./param-normalizer";

const replitApiKey  = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
const replitBaseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
const directKey     = process.env.OpenAI || process.env.OPENAI_API_KEY;

// Per-call timeout SSOT: both static clients must use resolveProviderCallTimeoutMs()
// — the same authoritative per-call ceiling Anthropic and Gemini already honor. A
// hardcoded literal here makes the OpenAI SDK abort BEFORE the per-call
// AbortController in callOpenAI (which reads resolveProviderCallTimeoutMs() fresh)
// can fire. That divergence (client 120s vs SSOT 180s) is the self-inflicted
// "Request timed out" defect: heavy calls were killed 60s early.
const replitClient = replitApiKey
  ? new OpenAI({ apiKey: replitApiKey, baseURL: replitBaseURL, maxRetries: 0, timeout: resolveProviderCallTimeoutMs() })
  : null;

const fallbackClient = directKey
  ? new OpenAI({ apiKey: directKey, maxRetries: 0, timeout: resolveProviderCallTimeoutMs() })
  : null;

export const openai = replitClient ?? fallbackClient!;

let replitCooldownUntil = 0;
const REPLIT_COOLDOWN_MS = 45_000;
const REPLIT_RETRY_ATTEMPTS = 3;
const REPLIT_RETRY_BASE_DELAY_MS = 2000;

function getErrStatusCode(error: unknown): number | undefined {
  if (error === null || typeof error !== "object") return undefined;
  const e = error as Record<string, unknown>;
  const s = e["status"] ?? e["statusCode"] ?? (e["response"] as Record<string, unknown> | undefined)?.["status"];
  return typeof s === "number" ? s : undefined;
}

function getErrCode(error: unknown): string | undefined {
  if (error === null || typeof error !== "object") return undefined;
  const c = (error as Record<string, unknown>)["code"];
  return typeof c === "string" ? c : undefined;
}

function isRateLimitError(error: unknown): boolean {
  return getErrStatusCode(error) === 429;
}

function isInfrastructureError(error: unknown): boolean {
  const status = getErrStatusCode(error);
  if (status === 429) return true;
  if (typeof status === "number" && status >= 500 && status < 600) return true;
  const message = (error instanceof Error ? error.message : "").toLowerCase();
  if (
    message.includes("econnrefused") ||
    message.includes("etimedout") ||
    message.includes("enotfound") ||
    message.includes("econnreset") ||
    message.includes("fetch failed") ||
    message.includes("network")
  ) return true;
  const code = getErrCode(error);
  if (code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ENOTFOUND") return true;
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getErrStatus(err: unknown): string {
  if (err !== null && typeof err === "object" && "status" in err) {
    return String((err as { status?: unknown }).status ?? "unknown");
  }
  return "unknown";
}

if (replitClient) {
  console.log("[AI] Primary: Replit managed integration");
  if (fallbackClient) console.log("[AI] Fallback: user direct key available");
  else                console.log("[AI] Fallback: none configured");
} else if (fallbackClient) {
  console.log("[AI] Primary: user direct key (no Replit integration)");
} else {
  console.warn("[AI] WARNING: no OpenAI credentials configured");
}

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string | ContentBlock[];
}

export interface ModelCallResult {
  output: string;
  promptTokens: number;
  completionTokens: number;
  model: string;
  finishReason: string;
  /** Actual provider that produced the successful response. */
  provider?: RuntimeProviderName;
  /** Ordered runtime model attempts for provenance/debugging. Exact-model calls omit this. */
  modelCascade?: { role: string; attempts: RuntimeModelAttemptTrace[] };
  // Task #852: cryptographic provider receipt — the upstream request id
  // returned by the provider (OpenAI x-request-id, Anthropic request-id) or,
  // for providers that do not surface one (Gemini), a content-derived sha256
  // receipt prefixed with the provider name. Always present when a real call
  // succeeded; absent only when no upstream call took place.
  providerRequestId?: string;
  // Task #857: for providers whose receipt is content-bound (Gemini's
  // `gemini:resp-sha256:<hex>`), the raw upstream response body bytes the
  // hash was computed over. Persisted alongside the receipt so an external
  // auditor can independently re-hash and confirm the receipt matches the
  // exact upstream response. Absent for providers with stable upstream
  // request ids (OpenAI, Anthropic) — those receipts are self-attesting via
  // the provider's own logs.
  providerResponseBody?: string;
  error?: string;
  /** Task #2699 — provider-slot acquisition wait time in milliseconds.
   * Set only by callModel (providers/index.ts) when the caller was the
   * originator (not a coalesced waiter). Absent for synthesis / non-phase
   * calls that bypass the coalescer. */
  queueWaitMs?: number;
}

// Structured output response format for synthesis calls.
// Used by callSynthesis to enforce JSON schema at the OpenAI API level,
// replacing regex-based parseCanonicalShell with Zod validation.
export interface SynthesisJsonResponseFormat {
  type: "json_schema";
  json_schema: {
    name: string;
    schema: Record<string, unknown>;
    strict: boolean;
  };
}

// Some managed OpenAI-compatible gateways lag the upstream API and may reject
// a parameter the underlying model supports.  Retry the SAME strongest model
// once with only the rejected optional feature removed; do not demote the model
// merely because the gateway is behind.
function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).toLowerCase();
}

function isStructuredOutputUnsupportedError(error: unknown): boolean {
  const status = getErrStatusCode(error);
  if (status !== 400 && status !== 422) return false;
  const msg = errorMessage(error);
  return (
    msg.includes("response_format") ||
    msg.includes("json_schema") ||
    msg.includes("structured output") ||
    msg.includes("structured_outputs")
  ) && (msg.includes("unsupported") || msg.includes("not support") || msg.includes("unknown"));
}

function isReasoningEffortUnsupportedError(error: unknown): boolean {
  const status = getErrStatusCode(error);
  if (status !== 400 && status !== 422) return false;
  const msg = errorMessage(error);
  return msg.includes("reasoning_effort") &&
    (msg.includes("unsupported") || msg.includes("not support") || msg.includes("unknown") || msg.includes("unrecognized"));
}

function isTemperatureUnsupportedError(error: unknown): boolean {
  const status = getErrStatusCode(error);
  if (status !== 400 && status !== 422) return false;
  const msg = errorMessage(error);
  return msg.includes("temperature") &&
    (msg.includes("unsupported") || msg.includes("not support") || msg.includes("only the default") || msg.includes("unrecognized"));
}

/**
 * Reasoning-family Chat Completions models commonly reject non-default sampling
 * controls.  Skip temperature up front; the request-level fallback below also
 * removes it if an OpenAI-compatible gateway reports it unsupported.
 */
function _modelRejectsTemperature(model: string): boolean {
  const lower = model.toLowerCase();
  // Preserve deterministic temperature controls on the strongest GPT-5 model
  // when the endpoint supports them. Known mini/reasoning families reject the
  // field up front; any other model-specific incompatibility is handled by the
  // same-model feature-removal retry below rather than by model demotion.
  if (lower.includes("gpt-5-mini")) return true;
  return /^o[1-9](?:-|$)/.test(lower);
}

/**
 * Streams Chat Completions while retaining the ordinary ModelCallResult
 * contract for callers that need the completed structured response.
 */
async function doStreamingCall(
  client: OpenAI,
  messages: ModelMessage[],
  model: string,
  maxTokens: number,
  signal: AbortSignal,
  onProgress: (delta: string) => void,
  responseFormat?: SynthesisJsonResponseFormat,
  temperature?: number,
): Promise<ModelCallResult> {
  const normalizedParams = normalizeOpenAIParams(model, { maxTokens, responseFormat });
  const features = {
    responseFormat: Boolean(normalizedParams.responseFormat),
    reasoningEffort: Boolean(normalizedParams.reasoningEffort),
    temperature: temperature !== undefined && !_modelRejectsTemperature(model),
  };
  let lastFeatureError: unknown;

  for (let featureAttempt = 0; featureAttempt < 4; featureAttempt++) {
    try {
      const stream = await client.chat.completions.create(
        {
          model,
          messages: messages as ChatCompletionMessageParam[],
          max_completion_tokens: normalizedParams.maxTokens,
          stream: true,
          stream_options: { include_usage: true },
          ...(features.reasoningEffort && normalizedParams.reasoningEffort
            ? { reasoning_effort: normalizedParams.reasoningEffort }
            : {}),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ...(features.responseFormat && normalizedParams.responseFormat
            ? { response_format: normalizedParams.responseFormat as any }
            : {}),
          ...(features.temperature && temperature !== undefined
            ? { temperature }
            : {}),
        },
        { signal },
      );

      let output = "";
      let finishReason = "stop";
      let responseModel = model;
      let responseId: string | undefined;
      let refusal = "";
      let promptTokens = 0;
      let completionTokens = 0;
      for await (const chunk of stream) {
        responseModel = chunk.model || responseModel;
        responseId = chunk.id || responseId;
        const choice = chunk.choices[0];
        const delta = choice?.delta.content;
        if (typeof delta === "string" && delta.length > 0) {
          output += delta;
          onProgress(delta);
        }
        if (typeof choice?.delta.refusal === "string") refusal += choice.delta.refusal;
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        if (chunk.usage) {
          promptTokens = chunk.usage.prompt_tokens || 0;
          completionTokens = chunk.usage.completion_tokens || 0;
        }
      }
      return {
        output: output || (refusal ? `[REFUSAL]: ${refusal}` : ""),
        promptTokens,
        completionTokens,
        model: responseModel,
        finishReason,
        providerRequestId: responseId ? `openai:resp:${responseId}` : undefined,
      };
    } catch (error: unknown) {
      lastFeatureError = error;
      if (features.responseFormat && isStructuredOutputUnsupportedError(error)) {
        features.responseFormat = false;
        console.warn(`[AI] structured output unsupported for model "${model}" — retrying same model without responseFormat`);
        continue;
      }
      if (features.reasoningEffort && isReasoningEffortUnsupportedError(error)) {
        features.reasoningEffort = false;
        console.warn(`[AI] reasoning_effort unsupported for model "${model}" — retrying same model without it`);
        continue;
      }
      if (features.temperature && isTemperatureUnsupportedError(error)) {
        features.temperature = false;
        console.warn(`[AI] temperature unsupported for model "${model}" — retrying same model without it`);
        continue;
      }
      throw error;
    }
  }
  throw lastFeatureError;
}

async function doCall(
  client: OpenAI,
  messages: ModelMessage[],
  model: string,
  maxTokens: number,
  signal: AbortSignal,
  responseFormat?: SynthesisJsonResponseFormat,
  temperature?: number,
  onProgress?: (delta: string) => void,
): Promise<ModelCallResult> {
  if (onProgress) {
    return doStreamingCall(
      client, messages, model, maxTokens, signal, onProgress, responseFormat, temperature,
    );
  }
  // Normalizer hook — future model-generation parameter differences are fixed
  // here. Pass real computed params; always use the returned (normalized) value.
  const normalizedParams: OpenAICallParams = normalizeOpenAIParams(model, { maxTokens, responseFormat });

  type OptionalRequestFeatures = {
    responseFormat: boolean;
    reasoningEffort: boolean;
    temperature: boolean;
  };

  async function attempt(features: OptionalRequestFeatures) {
    return client.chat.completions
      .create(
        {
          model,
          messages: messages as ChatCompletionMessageParam[],
          max_completion_tokens: normalizedParams.maxTokens,
          ...(features.reasoningEffort && normalizedParams.reasoningEffort
            ? { reasoning_effort: normalizedParams.reasoningEffort }
            : {}),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ...(features.responseFormat && normalizedParams.responseFormat
            ? { response_format: normalizedParams.responseFormat as any }
            : {}),
          ...(features.temperature && temperature !== undefined && !_modelRejectsTemperature(model)
            ? { temperature }
            : {}),
        },
        { signal },
      )
      .withResponse();
  }

  // Keep the strongest model selected by the runtime waterfall.  If a gateway
  // rejects one optional request feature, remove only that feature and retry
  // the same model.  At most three feature-removal retries are possible.
  const features: OptionalRequestFeatures = {
    responseFormat: Boolean(normalizedParams.responseFormat),
    reasoningEffort: Boolean(normalizedParams.reasoningEffort),
    temperature: temperature !== undefined && !_modelRejectsTemperature(model),
  };

  let callResult: Awaited<ReturnType<typeof attempt>> | undefined;
  let lastFeatureError: unknown;
  for (let featureAttempt = 0; featureAttempt < 4; featureAttempt++) {
    try {
      callResult = await attempt(features);
      break;
    } catch (error: unknown) {
      lastFeatureError = error;
      if (features.responseFormat && isStructuredOutputUnsupportedError(error)) {
        features.responseFormat = false;
        console.warn(`[AI] structured output unsupported for model "${model}" — retrying same model without responseFormat`);
        continue;
      }
      if (features.reasoningEffort && isReasoningEffortUnsupportedError(error)) {
        features.reasoningEffort = false;
        console.warn(`[AI] reasoning_effort unsupported for model "${model}" — retrying same model without it`);
        continue;
      }
      if (features.temperature && isTemperatureUnsupportedError(error)) {
        features.temperature = false;
        console.warn(`[AI] temperature unsupported for model "${model}" — retrying same model without it`);
        continue;
      }
      throw error;
    }
  }
  if (!callResult) throw lastFeatureError;

  const { data: response, response: rawResponse } = callResult;

  const choice = response.choices[0];
  const content = choice?.message?.content;
  const refusal = choice?.message?.refusal;
  const output = content || (refusal ? `[REFUSAL]: ${refusal}` : "");
  const headerRequestId =
    rawResponse?.headers?.get?.("x-request-id") ??
    rawResponse?.headers?.get?.("openai-request-id") ??
    null;
  const bodyId = (response as unknown as { id?: string }).id;
  const providerRequestId = headerRequestId
    ? `openai:req:${headerRequestId}`
    : (typeof bodyId === "string" && bodyId.length > 0 ? `openai:resp:${bodyId}` : undefined);
  return {
    output,
    promptTokens: response.usage?.prompt_tokens || 0,
    completionTokens: response.usage?.completion_tokens || 0,
    model: response.model,
    finishReason: choice?.finish_reason ?? "stop",
    providerRequestId,
  };
}

function isModelAccessError(error: unknown): boolean {
  const status = getErrStatusCode(error);
  const message = errorMessage(error);
  if (status === 404) return true;
  if (status !== 400 && status !== 403) return false;
  return (
    message.includes("model_not_found") ||
    message.includes("model not found") ||
    message.includes("unknown model") ||
    message.includes("does not exist") ||
    message.includes("no access to model") ||
    message.includes("does not have access to") ||
    message.includes("not authorized to use model")
  );
}

function isQuotaOrAuthError(error: unknown): boolean {
  const status = getErrStatusCode(error);
  return status === 429 || status === 401 || status === 403;
}

async function doCallWithRetry(
  client: OpenAI,
  messages: ModelMessage[],
  model: string,
  maxTokens: number,
  signal: AbortSignal,
  attempts: number,
  baseDelayMs: number,
  responseFormat?: SynthesisJsonResponseFormat,
  temperature?: number,
  onProgress?: (delta: string) => void,
): Promise<ModelCallResult> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await doCall(client, messages, model, maxTokens, signal, responseFormat, temperature, onProgress);
    } catch (err) {
      if (signal.aborted || (err instanceof Error && err.name === "AbortError")) throw err;
      lastErr = err;
      // 429 (rate limit) is intentionally excluded from the inner retry.
      // The outer retry-manager applies Retry-After-aware back-off with jitter.
      // Inner 429 retries fire within the same rate-limit window and only add noise.
      // Only retry on 5xx / network (isInfrastructureError without rate-limit).
      if (isInfrastructureError(err) && !isRateLimitError(err)) {
        if (attempt < attempts - 1) {
          const delay = baseDelayMs * Math.pow(2, attempt);
          console.warn(`[AI] fallback direct-key transient error (attempt ${attempt + 1}/${attempts}) — retrying in ${delay}ms`);
          await sleep(delay);
          continue;
        }
      }
      throw err;
    }
  }
  throw lastErr;
}

export async function callOpenAI(
  messages: ModelMessage[],
  model: string = OPENAI_DEFAULT_MODEL,
  maxTokens: number = 8192,
  // Task #1103 — opt-in caller signal so the synthesis ladder can really
  // cancel a wedged provider call when the rung's wall-clock kill fires.
  // We compose this signal with the CALL_TIMEOUT_MS controller so either
  // source aborts the underlying request. Existing callers that pass no
  // signal rely solely on the configured timeout ceiling.
  externalSignal?: AbortSignal,
  // Task #1752 — optional BYOK OpenAI key. When provided, a per-call client
  // is created with this key and used directly, bypassing the operator
  // integration/fallback routing. Only passed when the session provider is
  // "openai" and the user supplied their own key via BYOK.
  userApiKey?: string,
  // Structured output schema for synthesis calls. When provided, enforces
  // JSON schema at the API level so the model cannot produce malformed output.
  // Replaces regex-based parseCanonicalShell with Zod validation at call sites.
  responseFormat?: SynthesisJsonResponseFormat,
  // Task #1967 — synthesis temperature lock. Pass 0 to deterministically
  // replicate the same output for the same input. Undefined preserves API
  // default (1.0). Only used for primary synthesis calls; all other
  // callOpenAI callers omit this and retain default behaviour.
  temperature?: number,
  onProgress?: (delta: string) => void,
): Promise<ModelCallResult> {
  // Task #1752 — BYOK fast path: if the caller supplied a user OpenAI key,
  // create a per-call client and use it directly. This bypasses the operator
  // integration/fallback routing entirely so the call is billed to the user,
  // not the operator. The same abort/timeout wiring applies.
  if (userApiKey) {
    const CALL_TIMEOUT_MS = resolveProviderCallTimeoutMs();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);
    let detachExternalByok: (() => void) | null = null;
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        const onAbort = () => controller.abort();
        externalSignal.addEventListener("abort", onAbort, { once: true });
        detachExternalByok = () => externalSignal.removeEventListener("abort", onAbort);
      }
    }
    const byokClient = new OpenAI({ apiKey: userApiKey, maxRetries: 0, timeout: CALL_TIMEOUT_MS });
    try {
      return await doCallWithRetry(byokClient, messages, model, maxTokens, controller.signal, REPLIT_RETRY_ATTEMPTS, REPLIT_RETRY_BASE_DELAY_MS, responseFormat, temperature, onProgress);
    } catch (error: unknown) {
      if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
        if (externalSignal?.aborted) {
          throw new Error("Provider call cancelled by caller (synthesis rung wall-clock kill or watchdog reap)");
        }
        throw new Error(`Phase execution timed out after ${CALL_TIMEOUT_MS / 1000}s`);
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
      if (detachExternalByok) detachExternalByok();
    }
  }

  // Task #1543 — read fresh per-call so a runtime PROVIDER_CALL_TIMEOUT_MS
  // env change takes effect without a process restart.
  const CALL_TIMEOUT_MS = resolveProviderCallTimeoutMs();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);

  // If the caller-supplied signal aborts (e.g. rung wall-clock kill), forward
  // that into our internal controller so the OpenAI fetch is cancelled.
  let detachExternal: (() => void) | null = null;
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      const onAbort = () => controller.abort();
      externalSignal.addEventListener("abort", onAbort, { once: true });
      detachExternal = () => externalSignal.removeEventListener("abort", onAbort);
    }
  }

  try {
    if (replitClient) {
      const inCooldown = Date.now() < replitCooldownUntil;

      if (!inCooldown) {
        let lastErr: unknown = null;
        for (let retry = 0; retry < REPLIT_RETRY_ATTEMPTS; retry++) {
          try {
            const managedResult = await doCall(
              replitClient,
              messages,
              model,
              maxTokens,
              controller.signal,
              responseFormat,
              temperature,
              onProgress,
            );
            if (managedResult.output.trim().length === 0 && fallbackClient) {
              console.warn(
                `[AI] Replit integration returned empty visible output for model "${model}" — ` +
                "retrying the same model through the direct OpenAI credential before model demotion",
              );
              try {
                return await doCallWithRetry(
                  fallbackClient,
                  messages,
                  model,
                  maxTokens,
                  controller.signal,
                  REPLIT_RETRY_ATTEMPTS,
                  REPLIT_RETRY_BASE_DELAY_MS,
                  responseFormat,
                  temperature,
                  onProgress,
                );
              } catch (directErr: unknown) {
                // The managed credential may still be perfectly capable of a
                // lower approved OpenAI model. Preserve the managed empty result
                // so the OUTER canonical waterfall classifies this candidate as
                // empty_output and continues within OpenAI. A broken direct-key
                // fallback must never misclassify the whole provider as dead.
                console.warn(
                  `[AI] Direct credential retry for empty managed response also failed ` +
                  `(${getErrStatus(directErr)}) — preserving empty-output classification ` +
                  `for ${model} so the canonical waterfall can try the next OpenAI model`,
                );
                return managedResult;
              }
            }
            return managedResult;
          } catch (err: unknown) {
            if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
              throw new Error(`Phase execution timed out after ${CALL_TIMEOUT_MS / 1000}s`);
            }
            lastErr = err;

            // 429 (rate limit): do NOT retry inline — fall through immediately to
            // the isInfrastructureError block below, which will set the cooldown
            // and fall back to the direct key (or, if no direct key, re-throw so
            // the outer retry-manager applies its Retry-After-aware 60 s+ back-off).
            // Inner 429 retries on the Replit integration key are counterproductive:
            // they all fire inside the same rate-limit window and produce untyped
            // errors that the retry-manager cannot identify as rate-limit errors.

            // A managed gateway can lag direct OpenAI model entitlements.
            // Preserve the strongest selected model by retrying that exact model
            // through the configured direct credential before the outer runtime
            // waterfall demotes to a weaker model.
            if (fallbackClient && isModelAccessError(err)) {
              console.warn(
                `[AI] Replit integration cannot access model "${model}" (${getErrStatus(err)}) — ` +
                "retrying the same model through the direct OpenAI credential",
              );
              try {
                return await doCallWithRetry(
                  fallbackClient,
                  messages,
                  model,
                  maxTokens,
                  controller.signal,
                  REPLIT_RETRY_ATTEMPTS,
                  REPLIT_RETRY_BASE_DELAY_MS,
                  responseFormat,
                  temperature,
                  onProgress,
                );
              } catch (directErr: unknown) {
                // Preserve the MANAGED model-access classification. If the
                // optional direct credential is stale, unauthorised, or down,
                // the managed gateway may still support the next OpenAI model.
                // Re-throwing directErr here would incorrectly open the whole
                // OpenAI provider circuit and skip that same-provider cascade.
                console.warn(
                  `[AI] Direct credential could not recover managed model access ` +
                  `for "${model}" (${getErrStatus(directErr)}) — continuing with ` +
                  "the next approved OpenAI model",
                );
                throw err;
              }
            }

            if (isInfrastructureError(err)) {
              if (isRateLimitError(err)) {
                replitCooldownUntil = Date.now() + REPLIT_COOLDOWN_MS;
                console.warn(`[AI] Replit integration 429 after ${REPLIT_RETRY_ATTEMPTS} attempts — cooldown for ${REPLIT_COOLDOWN_MS / 1000}s`);
              }
              if (fallbackClient) {
                console.warn(`[AI] Replit integration error (${getErrStatus(err)}) — falling back to direct key`);
                return await doCallWithRetry(fallbackClient, messages, model, maxTokens, controller.signal, REPLIT_RETRY_ATTEMPTS, REPLIT_RETRY_BASE_DELAY_MS, responseFormat, temperature, onProgress);
              }
            }

            if (isQuotaOrAuthError(err) && fallbackClient) {
              console.warn(`[AI] Replit integration error (${getErrStatus(err)}) — falling back to direct key`);
              return await doCallWithRetry(fallbackClient, messages, model, maxTokens, controller.signal, REPLIT_RETRY_ATTEMPTS, REPLIT_RETRY_BASE_DELAY_MS, responseFormat, temperature, onProgress);
            }

            throw err;
          }
        }
        throw lastErr;
      } else {
        if (fallbackClient) {
          console.log(`[AI] Replit integration in cooldown (${Math.round((replitCooldownUntil - Date.now()) / 1000)}s remaining) — using direct key`);
          return await doCallWithRetry(fallbackClient, messages, model, maxTokens, controller.signal, REPLIT_RETRY_ATTEMPTS, REPLIT_RETRY_BASE_DELAY_MS, responseFormat, temperature, onProgress);
        }
        console.log(`[AI] Replit integration in cooldown but no fallback — attempting Replit anyway`);
        return await doCall(replitClient, messages, model, maxTokens, controller.signal, responseFormat, temperature, onProgress);
      }
    }

    if (fallbackClient) {
      return await doCallWithRetry(fallbackClient, messages, model, maxTokens, controller.signal, REPLIT_RETRY_ATTEMPTS, REPLIT_RETRY_BASE_DELAY_MS, responseFormat, temperature, onProgress);
    }

    throw new Error("No OpenAI client available - configure AI_INTEGRATIONS_OPENAI_API_KEY or OpenAI env var");
  } catch (error: unknown) {
    if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
      // Task #1103 — distinguish caller-driven cancellation (rung wall-clock
      // kill, watchdog stall reap) from the internal timeout ceiling so the
      // synthesizer can log the rung step accurately.
      if (externalSignal?.aborted) {
        throw new Error("Provider call cancelled by caller (synthesis rung wall-clock kill or watchdog reap)");
      }
      throw new Error(`Phase execution timed out after ${CALL_TIMEOUT_MS / 1000}s`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    if (detachExternal) detachExternal();
  }
}
