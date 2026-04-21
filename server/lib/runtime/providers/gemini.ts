import { createHash } from "node:crypto";
import type { ModelMessage, ModelCallResult, ContentBlock } from "./openai";
import { sharedFetchInit } from "./keepalive-transport";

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

export async function callGemini(
  messages: ModelMessage[],
  userApiKey: string,
  model: string = "gemini-1.5-flash"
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

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${userApiKey}`;

  // Task #907 / #950 — sharedFetchInit() adds keepalive: true; the
  // explicit undici Agent in keepalive-transport.ts handles pooling
  // (tunable via PROVIDER_KEEPALIVE_* env vars).
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...(systemInstruction ? { system_instruction: systemInstruction } : {}),
      contents,
      generationConfig: { maxOutputTokens: 8192 },
    }),
    ...sharedFetchInit(),
  });

  if (!response.ok) {
    const status = response.status;
    if (status === 400) throw new Error("Gemini API key is invalid or request was malformed.");
    if (status === 403) throw new Error("Gemini API key is unauthorized or the API is not enabled.");
    if (status === 429) throw new Error("Gemini rate limit exceeded. Please try again later.");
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
}
