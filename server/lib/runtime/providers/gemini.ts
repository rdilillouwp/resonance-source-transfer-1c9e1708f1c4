import { createHash } from "node:crypto";
import type { ModelMessage, ModelCallResult, ContentBlock } from "./openai";
import { sharedFetchInit, resolveProviderCallTimeoutMs } from "./keepalive-transport";
import { normalizeGeminiParams, GEMINI_SAFE_MAX_OUTPUT_TOKENS } from "./param-normalizer";
import { GEMINI_DEFAULT_MODEL } from "./model-defaults";

function toGeminiParts(content: string | ContentBlock[]) {
  if (typeof content === "string") return [{ text: content }];
  return content.map(b => {
    if (b.type === "text") return { text: b.text };
    if (b.type === "image_url") {
      const match = b.image_url.url.match(/^data:([^;]+);base64,(.+)$/);
      if (match) return { inline_data: { mime_type: match[1], data: match[2] } };
    }
    return { text: "" };
  });
}

// Task #1104 — single bounded retry on transient errors (5xx, network).
const GEMINI_RETRY_BACKOFF_MS = 1_500;

function isTransientFetchError(err: unknown): boolean {
  if (err instanceof Error) {
    if (err.name === "AbortError") return false;
    const m = err.message.toLowerCase();
    if (
      m.includes("econnreset") ||
      m.includes("etimedout") ||
      m.includes("enotfound") ||
      m.includes("econnrefused") ||
      m.includes("fetch failed") ||
      m.includes("network")
    ) return true;
  }
  return false;
}

function isTransientHttpStatus(status: number): boolean {
  // NOTE: 429 (rate limit) is intentionally excluded — see anthropic.ts for the
  // full rationale.  TL;DR: inner retries on 429 fire in the same rate-limit window,
  // and the untyped error they produce bypasses the retry-manager's 60 s+ back-off.
  return status >= 500 && status < 600;
}

export async function callGemini(
  messages: ModelMessage[],
  userApiKey: string,
  model: string = GEMINI_DEFAULT_MODEL,
  // Task #1104 — accept optional caller signal symmetric with
  // callOpenAI / callAnthropic so the synthesizer's rung wall-clock
  // kill (or watchdog stall reap) can cancel an in-flight Gemini call
  // for real. Backwards compatible with all existing callers.
  externalSignal?: AbortSignal,
  // Structured output schema for synthesis calls. When provided, adds
  // responseMimeType: "application/json" and responseSchema to generationConfig,
  // forcing the model to return valid JSON matching the schema.
  responseSchema?: Record<string, unknown>,
  // Provider-parity fix: thread the caller's requested output-token budget
  // (callModel → dispatchProviderCall passes options.maxTokens here), matching
  // how callOpenAI/callAnthropic already honor the caller's value. Previously
  // Gemini ignored the caller and always sent a hardcoded 8192. The value is
  // CLAMPED to GEMINI_SAFE_MAX_OUTPUT_TOKENS in normalizeGeminiParams so the
  // safety ceiling can never be removed; undefined falls back to that ceiling.
  maxTokens?: number
): Promise<ModelCallResult> {
  const systemMessages = messages.filter(m => m.role === "system");
  const conversationMessages = messages.filter(m => m.role !== "system");

  const systemInstruction = systemMessages.length > 0
    ? { parts: [{ text: systemMessages.map(m => typeof m.content === "string" ? m.content : "").join("\n\n") }] }
    : undefined;

  const contents = conversationMessages.map(m => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: toGeminiParts(m.content),
  }));

  if (contents.length === 0) {
    throw new Error("Gemini requires at least one non-system message");
  }

  // Normalizer hook — future Gemini model parameter differences are fixed
  // here. Pass real computed params; always use the returned (normalized) value.
  const { maxOutputTokens } = normalizeGeminiParams(model, { maxOutputTokens: maxTokens ?? GEMINI_SAFE_MAX_OUTPUT_TOKENS });

  // Task #2175 — BYOK hardening: move the API key from the URL query parameter
  // (where it leaks into server access logs, CDN logs, and referer headers) to
  // the x-goog-api-key request header, which is stripped by TLS termination and
  // never appears in standard HTTP access logs.
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const requestBody = JSON.stringify({
    ...(systemInstruction ? { system_instruction: systemInstruction } : {}),
    contents,
    generationConfig: {
      maxOutputTokens,
      // When a responseSchema is provided, enable JSON mode so the model always
      // returns a valid JSON object. responseMimeType must be set alongside the schema.
      ...(responseSchema ? {
        responseMimeType: "application/json",
        responseSchema,
      } : {}),
    },
  });

  // Task #1543 — read fresh per-call so a runtime PROVIDER_CALL_TIMEOUT_MS
  // env change takes effect without a process restart.
  const GEMINI_CALL_TIMEOUT_MS = resolveProviderCallTimeoutMs("gemini");
  // Task #1104 — bounded single-attempt retry on transient errors.
  // Caller-driven aborts and 4xx auth/validation errors do NOT trigger
  // a retry. See callAnthropic for matching pattern.
  const ATTEMPTS = 3;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const localController = new AbortController();
    const ceilingTimer = setTimeout(() => localController.abort(), GEMINI_CALL_TIMEOUT_MS);
    let externallyAborted = false;
    let detachExternal: (() => void) | null = null;
    if (externalSignal) {
      if (externalSignal.aborted) {
        externallyAborted = true;
        localController.abort();
      } else {
        const onAbort = () => {
          externallyAborted = true;
          localController.abort();
        };
        externalSignal.addEventListener("abort", onAbort, { once: true });
        detachExternal = () => externalSignal.removeEventListener("abort", onAbort);
      }
    }

    let response: Response;
    try {
      try {
        // Task #907 / #950 — sharedFetchInit() adds keepalive: true; the
        // explicit undici Agent in keepalive-transport.ts handles pooling
        // (tunable via PROVIDER_KEEPALIVE_* env vars).
        // Task #1104 — composes default 60s ceiling with optional caller signal.
        response = await fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": userApiKey,
          },
          body: requestBody,
          ...sharedFetchInit(),
          signal: localController.signal,
        });
      } catch (fetchErr: unknown) {
        if (externallyAborted) {
          throw new Error("Gemini call cancelled by caller (synthesis rung wall-clock kill or watchdog reap)");
        }
        if (localController.signal.aborted) {
          console.warn(`[gemini] TIMEOUT after ${GEMINI_CALL_TIMEOUT_MS}ms`);
          throw new Error(`Gemini call timed out after ${GEMINI_CALL_TIMEOUT_MS}ms`);
        }
        if (attempt < ATTEMPTS - 1 && isTransientFetchError(fetchErr)) {
          lastError = fetchErr;
          console.warn(`[gemini] transient fetch error (${(fetchErr as Error).message}) — retrying once after ${GEMINI_RETRY_BACKOFF_MS}ms`);
          await new Promise(r => setTimeout(r, GEMINI_RETRY_BACKOFF_MS));
          continue;
        }
        throw fetchErr;
      }

      if (!response.ok) {
        const status = response.status;
        if (status === 400) throw new Error("Gemini API key is invalid or request was malformed.");
        if (status === 403) throw new Error("Gemini API key is unauthorized or the API is not enabled.");
        // 429 — throw immediately with typed metadata.  See anthropic.ts for rationale.
        if (status === 429) {
          const retryAfterStr = response.headers.get("retry-after") ?? null;
          throw Object.assign(
            new Error(`Gemini rate limit exceeded (429)${retryAfterStr ? ` — retry after ${retryAfterStr}s` : ""}`),
            { status: 429, headers: { "retry-after": retryAfterStr } },
          );
        }
        // Retryable server-side errors (5xx) — one retry within the provider adapter.
        if (attempt < ATTEMPTS - 1 && isTransientHttpStatus(status)) {
          lastError = new Error(`Gemini API error ${status}`);
          console.warn(`[gemini] transient HTTP ${status} — retrying once after ${GEMINI_RETRY_BACKOFF_MS}ms`);
          await new Promise(r => setTimeout(r, GEMINI_RETRY_BACKOFF_MS));
          continue;
        }
        throw new Error(`Gemini API error ${status}: request failed`);
      }

      // Task #852: Gemini does not surface a stable upstream request id in
      // headers, so we derive a content-bound receipt: sha256 of the verbatim
      // response body. The receipt is verifiable (anyone with the body bytes
      // recomputes the same hash) and uniquely identifies this exact upstream
      // response. Header request id, if present, takes precedence.
      const headerRequestId =
        response.headers.get("x-goog-request-id") ?? response.headers.get("x-request-id");
      const rawBody = await response.text();
      const data = JSON.parse(rawBody) as {
        candidates: { content: { parts: { text: string }[] }; finishReason?: string }[];
        usageMetadata?: { promptTokenCount: number; candidatesTokenCount: number };
      };

      const text = data.candidates?.[0]?.content?.parts?.map(p => p.text).join("") ?? "";
      const providerRequestId = headerRequestId
        ? `gemini:req:${headerRequestId}`
        : `gemini:resp-sha256:${createHash("sha256").update(rawBody).digest("hex")}`;

      // Task #857: when the receipt is the content-bound sha256 of the raw body
      // (i.e. no upstream header request id was returned), surface the raw body
      // so the caller can persist it alongside the receipt. This is what makes
      // the receipt independently re-verifiable by an auditor — they re-hash the
      // stored body and confirm it matches the recorded receipt. When a header
      // request id IS returned, the receipt is self-attesting via Google's own
      // logs and we do not need to persist the body.
      const providerResponseBody = headerRequestId ? undefined : rawBody;

      return {
        output: text,
        promptTokens: data.usageMetadata?.promptTokenCount ?? 0,
        completionTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
        model,
        finishReason: data.candidates?.[0]?.finishReason ?? "STOP",
        providerRequestId,
        providerResponseBody,
      };
    } finally {
      clearTimeout(ceilingTimer);
      if (detachExternal) detachExternal();
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Gemini call failed");
}
