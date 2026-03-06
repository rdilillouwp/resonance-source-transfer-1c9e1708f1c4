import type { ModelMessage, ModelCallResult } from "./openai";

// STUB - Anthropic adapter not yet implemented
export async function callAnthropic(
  messages: ModelMessage[],
  model: string = "claude-3-5-sonnet-20241022"
): Promise<ModelCallResult> {
  throw new Error(
    "Anthropic provider is STUBBED. Set ANTHROPIC_API_KEY and implement this adapter."
  );
}
