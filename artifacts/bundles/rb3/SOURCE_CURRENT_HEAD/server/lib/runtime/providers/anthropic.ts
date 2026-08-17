import type { ModelMessage, ModelCallResult, ContentBlock } from "./openai";
import { sharedFetchInit, resolveProviderCallTimeoutMs } from "./keepalive-transport";
import { normalizeAnthropicParams } from "./param-normalizer";
import { ANTHROPIC_DEFAULT_MODEL } from "./model-defaults";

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
  // NOTE: 429 (rate limit) is intentionally excluded.
  // A provider 429 is thrown immediately with status=429 and Retry-After metadata
  // attached so the outer retry-manager can apply the correct 60 s+ back-off with
  // jitter.  Inner provider retries on 429 are counterproductive: they all fire
  // within the same rate-limit window, add noise, AND throw an untyped error that
  // the retry-manager cannot distinguish from a 5xx (no .status field → wrong
  // back-off tier).  5xx server errors retain the inner retry.
  return status >= 500 && status < 600;
}

// Task #1924 — configurable thinking token budget. Read fresh per-call so
// an operator can tune the budget via env var without a process restart.
// The budget must be strictly less than max_tokens, so max_tokens is
// set to budget + 8192 when extended thinking is enabled (giving the model
// 8192 tokens of headroom for the visible text response after the thinking
// chain). Default budget: 8000 tokens.
function resolveThinkingBudget(): number {
  const raw = process.env.ANTHROPIC_THINKING_BUDGET_TOKENS;
  if (raw) {
    const parsed = parseInt(raw.trim(), 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 8_000;
}

// Tool definition used when structuredOutputTool is provided (synthesis JSON mode).
// The tool input is extracted from the tool_use content block in the response.
interface AnthropicStructuredTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export async function callAnthropic(
  messages: ModelMessage[],
  userApiKey: string,
  // Task #1321 / #2219 — derives from the centralized SSOT (ANTHROPIC_DEFAULT_MODEL),
  // so this last-resort default for direct callers that bypass callModel() can never
  // diverge from the model the health probe validates. callModel() always resolves
  // from the PROVIDER_DEFAULT_MODELS table and passes the value explicitly, so this
  // default is effectively unreachable from the normal runtime path. The health-check
  // probe may patch PROVIDER_DEFAULT_MODELS at runtime to a different model if this
  // key is in a restricted workspace.
  model: string = ANTHROPIC_DEFAULT_MODEL,
  // Task #1103 — production run #93 hung on synthesis Step 1/5 because the
  // Anthropic fallback's raw fetch had no abort path. The synthesizer's
  // Promise.race timeout would resolve, but the underlying fetch held the
  // socket and the orphaned promise pinned the concurrency-throttle slot.
  // The optional caller signal is wired straight into fetch() so the rung
  // wall-clock kill (or watchdog stall reap) can cancel it for real.
  externalSignal?: AbortSignal,
  // Task #1924 — governor complexity tier. When "HIGH", the extended
  // thinking block is added to the request so Claude produces a visible
  // reasoning chain before the final answer. Thinking content blocks are
  // discarded from the response before phase validation — only the text
  // block is surfaced. Callers that do not supply a tier receive standard
  // (non-thinking) behaviour, preserving backward compatibility.
  governorTier?: "LOW" | "MEDIUM" | "HIGH",
  // Structured output tool for synthesis calls. When provided, forces the model
  // to call this tool so output is always a valid JSON object matching the schema.
  // The tool_use input block is returned as the serialized output string.
  structuredOutputTool?: AnthropicStructuredTool,
  // Task #1967 — synthesis temperature lock. Pass 0 for deterministic primary
  // synthesis. Omitted when thinking is enabled (Anthropic rejects temperature
  // with extended thinking). Undefined preserves API default.
  temperature?: number,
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

  // Task #1924 — extended thinking for HIGH-complexity sessions.
  // budget_tokens must be strictly less than max_tokens, so we bump max_tokens
  // to budget + 8192 when thinking is enabled (providing 8192 tokens of
  // headroom for the visible text response after the thinking chain).
  const thinkingEnabled = governorTier === "HIGH";
  const thinkingBudget = thinkingEnabled ? resolveThinkingBudget() : 0;
  const rawMaxTokens = thinkingEnabled ? thinkingBudget + 8192 : 8192;

  // Normalizer hook — future Anthropic model parameter differences are fixed
  // here. Pass real computed params; always use the returned (normalized) value.
  const { maxTokens } = normalizeAnthropicParams(model, {
    maxTokens: rawMaxTokens,
    thinkingEnabled,
    thinkingBudget,
  });

  const requestBody = JSON.stringify({
    model,
    max_tokens: maxTokens,
    ...(system ? { system } : {}),
    messages: anthropicMessages,
    // Task #1924 — extended thinking block. Only present when enabled.
    ...(thinkingEnabled ? { thinking: { type: "enabled", budget_tokens: thinkingBudget } } : {}),
    // Task #1967 — temperature lock for deterministic primary synthesis.
    // Anthropic rejects temperature when extended thinking is enabled,
    // so we only add it when thinking is off.
    ...(!thinkingEnabled && temperature !== undefined ? { temperature } : {}),
    // When a structured output tool is provided, force the model to call it.
    // This guarantees the response is always a valid JSON object — the tool_use
    // content block input is serialized and returned as the output string.
    ...(structuredOutputTool ? {
      tools: [structuredOutputTool],
      tool_choice: { type: "tool", name: structuredOutputTool.name },
    } : {}),
  });

  // Task #1924 — extended thinking requires the interleaved-thinking beta header.
  const betaHeader = thinkingEnabled ? "interleaved-thinking-2025-05-14" : undefined;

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
            // Task #1924 — beta header required for extended thinking.
            // Absent when thinking is not enabled so standard calls are unaffected.
            ...(betaHeader ? { "anthropic-beta": betaHeader } : {}),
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
        // 429 — throw immediately with typed metadata (status + Retry-After header)
        // so the outer retry-manager applies its Retry-After-aware 60 s+ back-off
        // with jitter.  Inner retries on 429 are counterproductive (see comment on
        // isTransientHttpStatus above) and produce untyped errors that the retry-
        // manager cannot classify correctly.
        if (status === 429) {
          const retryAfterStr = response.headers.get("retry-after") ?? null;
          throw Object.assign(
            new Error(`Anthropic rate limit exceeded (429)${retryAfterStr ? ` — retry after ${retryAfterStr}s` : ""}`),
            { status: 429, headers: { "retry-after": retryAfterStr } },
          );
        }
        // Retryable server-side errors (5xx) — one retry within the provider adapter.
        if (attempt < ATTEMPTS - 1 && isTransientHttpStatus(status)) {
          lastError = new Error(`Anthropic API error ${status}: ${errorBody.slice(0, 200)}`);
          console.warn(`[anthropic] transient HTTP ${status} — retrying once after ${ANTHROPIC_RETRY_BACKOFF_MS}ms`);
          await new Promise(r => setTimeout(r, ANTHROPIC_RETRY_BACKOFF_MS));
          continue;
        }
        throw new Error(`Anthropic API error ${status}: request failed`);
      }

      // Task #1924 — extended thinking response shape. When thinking is
      // enabled, the content array contains interleaved blocks:
      //   { "type": "thinking", "thinking": "<reasoning chain>" }
      //   { "type": "text",     "text":    "<visible answer>"  }
      // We extract only the text block(s) so the thinking chain never
      // leaks into phase validation or public output. The type union
      // covers both block shapes; unknown block types are silently dropped.
      const data = await response.json() as {
        id?: string;
        content: Array<
          | { type: "text"; text: string }
          | { type: "thinking"; thinking: string }
          | { type: "tool_use"; name: string; input: unknown }
          | { type: string; [key: string]: unknown }
        >;
        model: string;
        stop_reason: string;
        usage: { input_tokens: number; output_tokens: number };
      };

      // When a structured output tool is forced, the response carries a tool_use block.
      // Extract its input as the serialized output string. Thinking blocks are always
      // discarded — they are never surfaced to the certification pipeline or public output.
      let text: string;
      if (structuredOutputTool) {
        const toolUse = data.content.find(
          b => b.type === "tool_use" && (b as { type: "tool_use"; name: string; input: unknown }).name === structuredOutputTool.name
        ) as { type: "tool_use"; name: string; input: unknown } | undefined;
        if (toolUse && toolUse.input !== undefined) {
          text = JSON.stringify(toolUse.input);
        } else {
          // Fallback: if tool_use block is absent (unexpected), emit text blocks if any
          text = data.content
            .filter((b): b is { type: "text"; text: string } => b.type === "text")
            .map(b => b.text)
            .join("");
          console.warn("[anthropic] structured output tool use block missing in response — falling back to text blocks");
        }
      } else {
        // Filter to only text blocks — thinking blocks are intentionally discarded here
        // before phase validation (they are never surfaced to the certification pipeline
        // or any public output path).
        text = data.content
          .filter((b): b is { type: "text"; text: string } => b.type === "text")
          .map(b => b.text)
          .join("");
      }

      if (thinkingEnabled) {
        const thinkingBlockCount = data.content.filter(b => b.type === "thinking").length;
        const textBlockCount = data.content.filter(b => b.type === "text").length;
        console.log(`[anthropic] extended thinking: ${thinkingBlockCount} thinking block(s), ${textBlockCount} text block(s), budget=${thinkingBudget}`);
      }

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
