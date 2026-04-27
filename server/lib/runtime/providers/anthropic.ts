import type { ModelMessage, ModelCallResult, ContentBlock } from "./openai";
import { sharedFetchInit } from "./keepalive-transport";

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

export async function callAnthropic(
  messages: ModelMessage[],
  userApiKey: string,
  model: string = "claude-sonnet-4-20250514",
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

  const system = systemMessages
    .map(m => typeof m.content === "string" ? m.content : "")
    .join("\n\n") || undefined;

  const anthropicMessages = conversationMessages.map(m => ({
    role: m.role === "assistant" ? "assistant" : "user",
    content: toAnthropicContent(m.content),
  }));

  if (anthropicMessages.length === 0) {
    throw new Error("Anthropic requires at least one non-system message");
  }

  // Task #907 / #950 — sharedFetchInit() adds keepalive: true and the
  // explicit undici Agent installed in keepalive-transport.ts pools the
  // resulting socket for subsequent calls. Pool size and timeouts are
  // tunable via PROVIDER_KEEPALIVE_* env vars.
  // Task #1103 — also threads `externalSignal` so a cancellation upstream
  // (rung wall-clock kill / watchdog reap) cancels this fetch immediately
  // rather than orphaning the request and leaking the throttle slot.
  let response: Response;
  try {
    response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": userApiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 8192,
        ...(system ? { system } : {}),
        messages: anthropicMessages,
      }),
      ...sharedFetchInit(),
      ...(externalSignal ? { signal: externalSignal } : {}),
    });
  } catch (fetchErr: unknown) {
    if (externalSignal?.aborted) {
      throw new Error("Anthropic call cancelled by caller (synthesis rung wall-clock kill or watchdog reap)");
    }
    throw fetchErr;
  }

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    const status = response.status;
    if (status === 401) throw new Error("Anthropic API key is invalid or unauthorized.");
    if (status === 429) throw new Error("Anthropic rate limit exceeded. Please try again later.");
    if (status === 400) throw new Error("Anthropic rejected the request. Check your key and model selection.");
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
}
