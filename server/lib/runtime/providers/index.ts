import { callOpenAI, type ModelMessage, type ModelCallResult } from "./openai";
import { callAnthropic } from "./anthropic";
import { callGemini } from "./gemini";
import { inspectOutgoingPrompt } from "../prompt-inspector";

export type ProviderName = "openai" | "anthropic" | "gemini";

export interface ProviderCallOptions {
  provider: ProviderName;
  messages: ModelMessage[];
  model?: string;
  maxTokens?: number;
}

export async function callModel(options: ProviderCallOptions): Promise<ModelCallResult> {
  const { provider, messages, model, maxTokens } = options;

  // Protocol isolation enforcement: inspect every outgoing prompt before it
  // reaches any AI provider. Throws ProtocolLeakageError on violation.
  inspectOutgoingPrompt(messages);

  switch (provider) {
    case "openai":
      return callOpenAI(messages, model, maxTokens);
    case "anthropic":
      return callAnthropic(messages, model);
    case "gemini":
      return callGemini(messages, model);
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}

export const PROVIDER_STATUS = {
  openai: "IMPLEMENTED",
  anthropic: "STUBBED",
  gemini: "STUBBED",
} as const;

export { type ModelMessage, type ModelCallResult };
