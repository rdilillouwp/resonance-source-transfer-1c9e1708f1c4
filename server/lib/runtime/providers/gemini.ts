import type { ModelMessage, ModelCallResult, ContentBlock } from "./openai";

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

  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...(systemInstruction ? { system_instruction: systemInstruction } : {}),
      contents,
      generationConfig: { maxOutputTokens: 8192 },
    }),
  });

  if (!response.ok) {
    const status = response.status;
    if (status === 400) throw new Error("Gemini API key is invalid or request was malformed.");
    if (status === 403) throw new Error("Gemini API key is unauthorized or the API is not enabled.");
    if (status === 429) throw new Error("Gemini rate limit exceeded. Please try again later.");
    throw new Error(`Gemini API error ${status}: request failed`);
  }

  const data = await response.json() as {
    candidates: { content: { parts: { text: string }[] }; finishReason?: string }[];
    usageMetadata?: { promptTokenCount: number; candidatesTokenCount: number };
  };

  const text = data.candidates?.[0]?.content?.parts?.map(p => p.text).join("") ?? "";

  return {
    output: text,
    promptTokens: data.usageMetadata?.promptTokenCount ?? 0,
    completionTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
    model,
    finishReason: data.candidates?.[0]?.finishReason ?? "STOP",
  };
}
