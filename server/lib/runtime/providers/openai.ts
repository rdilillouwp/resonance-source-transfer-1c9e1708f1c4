import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { resolveProviderCallTimeoutMs } from "./keepalive-transport";
import { OPENAI_DEFAULT_MODEL } from "./model-defaults";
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

// Returns true when a 400 error from the API signals that the requested
// feature (e.g. json_schema responseFormat) is unsupported for the model.
// Reasoning-generation models (o-series, gpt-5*) reject structured output
// via the json_schema path; the caller should retry without responseFormat.
function isReasoningUnsupportedError(error: unknown, model: string): boolean {
  const status = getErrStatusCode(error);
  if (status !== 400) return false;
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  if (!msg.includes("unsupported")) return false;
  return /^(o[1-9]|gpt-5)/i.test(model);
}

/**
 * Returns true for OpenAI models that do not accept a `temperature` parameter.
 * Reasoning-family models (o1, o3, o4-*) and gpt-5-mini reject the field with
 * a 400. gpt-4o and gpt-5 accept it.
 */
function _modelRejectsTemperature(model: string): boolean {
  const lower = model.toLowerCase();
  if (lower.includes("gpt-5-mini")) return true;
  // o1, o1-mini, o3, o3-mini, o4-mini, o4 (reasoning models)
  if (/^o[1-9](-|$)/.test(lower)) return true;
  return false;
}

async function doCall(
  client: OpenAI,
  messages: ModelMessage[],
  model: string,
  maxTokens: number,
  signal: AbortSignal,
  responseFormat?: SynthesisJsonResponseFormat,
  temperature?: number
): Promise<ModelCallResult> {
  // Normalizer hook — future model-generation parameter differences are fixed
  // here. Pass real computed params; always use the returned (normalized) value.
  const normalizedParams: OpenAICallParams = normalizeOpenAIParams(model, { maxTokens, responseFormat });

  // Helper: attempt one API call with or without responseFormat.
  async function attempt(withFormat: boolean) {
    return client.chat.completions
      .create(
        {
          model,
          messages: messages as ChatCompletionMessageParam[],
          max_completion_tokens: normalizedParams.maxTokens,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ...(withFormat && normalizedParams.responseFormat ? { response_format: normalizedParams.responseFormat as any } : {}),
          // Models in the o1/o3/o4 reasoning family and gpt-5-mini reject the
          // temperature parameter and return a 400 if it is present.
          ...((temperature !== undefined && !_modelRejectsTemperature(model)) ? { temperature } : {}),
        },
        { signal }
      )
      .withResponse();
  }

  // Task #852: capture upstream OpenAI request id from response headers so
  // each phase carries a verifiable provider receipt. Use .withResponse() to
  // expose the underlying Fetch Response alongside the parsed body.
  //
  // Guard: reasoning models (o-series, gpt-5*) reject json_schema structured
  // output with HTTP 400 "unsupported". On that specific error, retry once
  // without responseFormat so the call succeeds with plain text output.
  let callResult: Awaited<ReturnType<typeof attempt>>;
  try {
    callResult = await attempt(true);
  } catch (firstErr: unknown) {
    if (responseFormat && isReasoningUnsupportedError(firstErr, model)) {
      console.warn(`[AI] json_schema responseFormat unsupported for model "${model}" — retrying without responseFormat`);
      callResult = await attempt(false);
    } else {
      throw firstErr;
    }
  }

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

function isQuotaOrAuthError(error: unknown): boolean {
  const status = getErrStatusCode(error);
  return status === 429 || status === 401;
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
  temperature?: number
): Promise<ModelCallResult> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await doCall(client, messages, model, maxTokens, signal, responseFormat, temperature);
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
  temperature?: number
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
      return await doCallWithRetry(byokClient, messages, model, maxTokens, controller.signal, REPLIT_RETRY_ATTEMPTS, REPLIT_RETRY_BASE_DELAY_MS, responseFormat, temperature);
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
            return await doCall(replitClient, messages, model, maxTokens, controller.signal, responseFormat, temperature);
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

            if (isInfrastructureError(err)) {
              if (isRateLimitError(err)) {
                replitCooldownUntil = Date.now() + REPLIT_COOLDOWN_MS;
                console.warn(`[AI] Replit integration 429 after ${REPLIT_RETRY_ATTEMPTS} attempts — cooldown for ${REPLIT_COOLDOWN_MS / 1000}s`);
              }
              if (fallbackClient) {
                console.warn(`[AI] Replit integration error (${getErrStatus(err)}) — falling back to direct key`);
                return await doCallWithRetry(fallbackClient, messages, model, maxTokens, controller.signal, REPLIT_RETRY_ATTEMPTS, REPLIT_RETRY_BASE_DELAY_MS, responseFormat, temperature);
              }
            }

            if (isQuotaOrAuthError(err) && fallbackClient) {
              console.warn(`[AI] Replit integration error (${getErrStatus(err)}) — falling back to direct key`);
              return await doCallWithRetry(fallbackClient, messages, model, maxTokens, controller.signal, REPLIT_RETRY_ATTEMPTS, REPLIT_RETRY_BASE_DELAY_MS, responseFormat, temperature);
            }

            throw err;
          }
        }
        throw lastErr;
      } else {
        if (fallbackClient) {
          console.log(`[AI] Replit integration in cooldown (${Math.round((replitCooldownUntil - Date.now()) / 1000)}s remaining) — using direct key`);
          return await doCallWithRetry(fallbackClient, messages, model, maxTokens, controller.signal, REPLIT_RETRY_ATTEMPTS, REPLIT_RETRY_BASE_DELAY_MS, responseFormat, temperature);
        }
        console.log(`[AI] Replit integration in cooldown but no fallback — attempting Replit anyway`);
        return await doCall(replitClient, messages, model, maxTokens, controller.signal, responseFormat, temperature);
      }
    }

    if (fallbackClient) {
      return await doCallWithRetry(fallbackClient, messages, model, maxTokens, controller.signal, REPLIT_RETRY_ATTEMPTS, REPLIT_RETRY_BASE_DELAY_MS, responseFormat, temperature);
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
