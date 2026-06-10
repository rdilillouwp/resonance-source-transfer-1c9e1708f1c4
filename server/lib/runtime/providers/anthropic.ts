import type { ModelMessage, ModelCallResult, ContentBlock } from "./openai";
import { sharedFetchInit, resolveProviderCallTimeoutMs } from "./keepalive-transport";

function toAnthropicContent(content: string | ContentBlock[]) {
  if (typeof content === "string") return content;
  return content.map(b => {
    if (b.type === "text") return { type: "text", text: b.text };
    if (b.type === "image_url") {
      const match = b.image_url.url.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        return { type: "image", source: { type: "base64", media_type: match[1], data: match[2] } };
      }
      return { type: "image", source: { type: "url", url: b.image_url.url } };
    }
    return { type: "text", text: "" };
  });
}

// Task #1104 — single bounded retry on transient errors (5xx, network,
// rate limit). Modeled on the OpenAI provider's REPLIT_RETRY behaviour
// but capped at exactly one retry — Anthropic per-phase calls are
// already inside the runtime's higher-level retry-manager, this exists
// to absorb single-frame transient blips without escalating.
const ANTHROPIC_RETRY_BACKOFF_MS = 1_500;

function isTransientFetchError(err: unknown): boolean {
  if (err instanceof Error) {
    if (err.name === "AbortError") return false; // caller-driven, do not retry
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
  if (status === 429) return true;
  if (status >= 500 && status < 600) return true;
  return false;
}

export async function callAnthropic(
  messages: ModelMessage[],
  userApiKey: string,
  // Task #1321 — aligned with PROVIDER_DEFAULT_MODELS (claude-sonnet-4-6);
  // the hardcoded per-function default is only a last-resort guard for
  // direct callers that bypass callModel(). callModel() always resolves
  // from the PROVIDER_DEFAULT_MODELS table and passes the value explicitly,
  // so this default is effectively unreachable from the normal runtime path.
  // The health-check probe may patch PROVIDER_DEFAULT_MODELS at runtime to a
  // different model if this key is in a restricted workspace.
  model: string = "claude-sonnet-4-6",
  // Task #1103 — production run #93 hung on synthesis Step 1/5 because the
  // Anthropic fallback's raw fetch had no abort path. The synthesizer's
  // Promise.race timeout would resolve, but the underlying fetch held the
  // socket and the orphaned promise pinned the concurrency-throttle slot.
  // The optional caller signal is wired straight into fetch() so the rung
  // wall-clock kill (or watchdog stall reap) can cancel it for real.
  externalSignal?: AbortSignal,
): Promise<ModelCallResult> {
  const systemMessages = messages.filter(m => m.role === "system");
  const conversationMessages = messages.filter(m => m.role !== "system");

  const systemText = systemMessages
    .map(m => typeof m.content === "string" ? m.content : "")
    .join("\n\n") || undefined;

  // Prompt caching: wrap the system prompt as an array of content blocks with
  // cache_control on the last (and only) block. Anthropic caches the prefix up
  // to this breakpoint after the first call, reducing repeated system-prompt
  // tokens to ~10% of normal input cost for all subsequent calls in the session.
  // Requires the anthropic-beta: prompt-caching-2024-07-31 header (added below).
  const system = systemText
    ? [{ type: "text" as const, text: systemText, cache_control: { type: "ephemeral" as const } }]
    : undefined;

  const anthropicMessages = conversationMessages.map(m => ({
    role: m.role === "assistant" ? "assistant" : "user",
    content: toAnthropicContent(m.content),
  }));

  if (anthropicMessages.length === 0) {
    throw new Error("Anthropic requires at least one non-system message");
  }

  const requestBody = JSON.stringify({
    model,
    max_tokens: 8192,
    ...(system ? { system } : {}),
    messages: anthropicMessages,
  });

  // Task #1104 — bounded single-attempt retry. Wrapped in a small loop
  // so transient-only errors (5xx, network blip, 429 race with backoff)
  // get exactly one second chance before propagating. Caller-driven
  // aborts and 4xx auth/validation errors do NOT trigger a retry.
  const ATTEMPTS = 3;
  // Task #1543 — read fresh per-call so a runtime PROVIDER_CALL_TIMEOUT_MS
  // env change takes effect without a process restart.
  const ANTHROPIC_CALL_TIMEOUT_MS = resolveProviderCallTimeoutMs();
  let lastError: unknown = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    // Task #1104 — even if the caller passed a signal (e.g. synthesis
    // rung), we ALWAYS install our own AbortController so an unsupplied
    // externalSignal still gets a hard ceiling. The two abort sources
    // are composed: either firing cancels the in-flight fetch.
    const localController = new AbortController();
    const ceilingTimer = setTimeout(() => localController.abort(), ANTHROPIC_CALL_TIMEOUT_MS);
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
        // Task #907 / #950 — sharedFetchInit() adds keepalive: true and the
        // explicit undici Agent installed in keepalive-transport.ts pools the
        // resulting socket for subsequent calls. Pool size and timeouts are
        // tunable via PROVIDER_KEEPALIVE_* env vars.
        // Task #1103 — also threads `externalSignal` so a cancellation upstream
        // (rung wall-clock kill / watchdog reap) cancels this fetch immediately
        // rather than orphaning the request and leaking the throttle slot.
        // Task #1104 — composes the (default 60s) local ceiling with the
        // optional externalSignal; either source aborts the underlying fetch.
        response = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "x-api-key": userApiKey,
            "anthropic-version": "2023-06-01",
            "anthropic-beta": "prompt-caching-2024-07-31",
            "content-type": "application/json",
          },
          body: requestBody,
          ...sharedFetchInit(),
          signal: localController.signal,
        });
      } catch (fetchErr: unknown) {
        if (externallyAborted) {
          throw new Error("Anthropic call cancelled by caller (synthesis rung wall-clock kill or watchdog reap)");
        }
        if (localController.signal.aborted) {
          // Local ceiling fired
          console.warn(`[anthropic] TIMEOUT after ${ANTHROPIC_CALL_TIMEOUT_MS}ms`);
          throw new Error(`Anthropic call timed out after ${ANTHROPIC_CALL_TIMEOUT_MS}ms`);
        }
        // Network-layer error: candidate for one retry.
        if (attempt < ATTEMPTS - 1 && isTransientFetchError(fetchErr)) {
          lastError = fetchErr;
          console.warn(`[anthropic] transient fetch error (${(fetchErr as Error).message}) — retrying once after ${ANTHROPIC_RETRY_BACKOFF_MS}ms`);
          await new Promise(r => setTimeout(r, ANTHROPIC_RETRY_BACKOFF_MS));
          continue;
        }
        throw fetchErr;
      }

      if (!response.ok) {
        const status = response.status;
        const errorBody = await response.text().catch(() => "");
        if (status === 401) throw new Error("Anthropic API key is invalid or unauthorized.");
        if (status === 400) throw new Error("Anthropic rejected the request. Check your key and model selection.");
        // Retryable server-side errors and rate limit (429) — one retry.
        if (attempt < ATTEMPTS - 1 && isTransientHttpStatus(status)) {
          lastError = new Error(`Anthropic API error ${status}: ${errorBody.slice(0, 200)}`);
          console.warn(`[anthropic] transient HTTP ${status} — retrying once after ${ANTHROPIC_RETRY_BACKOFF_MS}ms`);
          await new Promise(r => setTimeout(r, ANTHROPIC_RETRY_BACKOFF_MS));
          continue;
        }
        if (status === 429) throw new Error("Anthropic rate limit exceeded. Please try again later.");
        throw new Error(`Anthropic API error ${status}: request failed`);
      }

      const data = await response.json() as {
        id?: string;
        content: { type: string; text: string }[];
        model: string;
        stop_reason: string;
        usage: { input_tokens: number; output_tokens: number };
      };

      const text = data.content.filter(b => b.type === "text").map(b => b.text).join("");
      // Task #852: capture upstream Anthropic request id (header is the truth;
      // body id is a useful fallback for proof-of-response).
      const headerRequestId = response.headers.get("request-id") ?? response.headers.get("x-request-id");
      const providerRequestId = headerRequestId
        ? `anthropic:req:${headerRequestId}`
        : (typeof data.id === "string" && data.id.length > 0 ? `anthropic:resp:${data.id}` : undefined);

      return {
        output: text,
        promptTokens: data.usage?.input_tokens ?? 0,
        completionTokens: data.usage?.output_tokens ?? 0,
        model: data.model ?? model,
        finishReason: data.stop_reason ?? "stop",
        providerRequestId,
      };
    } finally {
      clearTimeout(ceilingTimer);
      if (detachExternal) detachExternal();
    }
  }
  // Loop exit only via uncaught throw — but the type system requires a
  // terminator here. lastError is always set if we fall through.
  throw lastError instanceof Error ? lastError : new Error("Anthropic call failed");
}
