import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";

const replitApiKey  = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
const replitBaseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
const directKey     = process.env.OpenAI || process.env.OPENAI_API_KEY;

const replitClient = replitApiKey
  ? new OpenAI({ apiKey: replitApiKey, baseURL: replitBaseURL, maxRetries: 0, timeout: 120_000 })
  : null;

const fallbackClient = directKey
  ? new OpenAI({ apiKey: directKey, maxRetries: 0, timeout: 120_000 })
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
}

const CALL_TIMEOUT_MS = 300_000;

async function doCall(
  client: OpenAI,
  messages: ModelMessage[],
  model: string,
  maxTokens: number,
  signal: AbortSignal
): Promise<ModelCallResult> {
  // Task #852: capture upstream OpenAI request id from response headers so
  // each phase carries a verifiable provider receipt. Use .withResponse() to
  // expose the underlying Fetch Response alongside the parsed body.
  const { data: response, response: rawResponse } = await client.chat.completions
    .create(
      {
        model,
        messages: messages as ChatCompletionMessageParam[],
        max_completion_tokens: maxTokens,
      },
      { signal }
    )
    .withResponse();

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

export async function callOpenAI(
  messages: ModelMessage[],
  model: string = "gpt-5.1",
  maxTokens: number = 8192
): Promise<ModelCallResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);

  try {
    if (replitClient) {
      const inCooldown = Date.now() < replitCooldownUntil;

      if (!inCooldown) {
        let lastErr: unknown = null;
        for (let retry = 0; retry < REPLIT_RETRY_ATTEMPTS; retry++) {
          try {
            return await doCall(replitClient, messages, model, maxTokens, controller.signal);
          } catch (err: unknown) {
            if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
              throw new Error("Phase execution timed out after 300s");
            }
            lastErr = err;

            if (isRateLimitError(err) && retry < REPLIT_RETRY_ATTEMPTS - 1) {
              const delay = REPLIT_RETRY_BASE_DELAY_MS * Math.pow(2, retry);
              console.warn(`[AI] Replit integration 429 (attempt ${retry + 1}/${REPLIT_RETRY_ATTEMPTS}) — retrying in ${delay}ms`);
              await sleep(delay);
              continue;
            }

            if (isInfrastructureError(err)) {
              if (isRateLimitError(err)) {
                replitCooldownUntil = Date.now() + REPLIT_COOLDOWN_MS;
                console.warn(`[AI] Replit integration 429 after ${REPLIT_RETRY_ATTEMPTS} attempts — cooldown for ${REPLIT_COOLDOWN_MS / 1000}s`);
              }
              if (fallbackClient) {
                console.warn(`[AI] Replit integration error (${getErrStatus(err)}) — falling back to direct key`);
                return await doCall(fallbackClient, messages, model, maxTokens, controller.signal);
              }
            }

            if (isQuotaOrAuthError(err) && fallbackClient) {
              console.warn(`[AI] Replit integration error (${getErrStatus(err)}) — falling back to direct key`);
              return await doCall(fallbackClient, messages, model, maxTokens, controller.signal);
            }

            throw err;
          }
        }
        throw lastErr;
      } else {
        if (fallbackClient) {
          console.log(`[AI] Replit integration in cooldown (${Math.round((replitCooldownUntil - Date.now()) / 1000)}s remaining) — using direct key`);
          return await doCall(fallbackClient, messages, model, maxTokens, controller.signal);
        }
        console.log(`[AI] Replit integration in cooldown but no fallback — attempting Replit anyway`);
        return await doCall(replitClient, messages, model, maxTokens, controller.signal);
      }
    }

    if (fallbackClient) {
      return await doCall(fallbackClient, messages, model, maxTokens, controller.signal);
    }

    throw new Error("No OpenAI client available - configure AI_INTEGRATIONS_OPENAI_API_KEY or OpenAI env var");
  } catch (error: unknown) {
    if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
      throw new Error("Phase execution timed out after 300s");
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
