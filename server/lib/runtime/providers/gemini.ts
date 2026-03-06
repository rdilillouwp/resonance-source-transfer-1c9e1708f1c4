import type { ModelMessage, ModelCallResult } from "./openai";

// STUB - Gemini adapter not yet implemented
export async function callGemini(
  messages: ModelMessage[],
  model: string = "gemini-1.5-pro"
): Promise<ModelCallResult> {
  throw new Error(
    "Gemini provider is STUBBED. Set GOOGLE_AI_API_KEY and implement this adapter."
  );
}
