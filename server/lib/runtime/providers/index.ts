import { callOpenAI, type ModelMessage, type ModelCallResult, type ContentBlock } from "./openai";
import { callAnthropic } from "./anthropic";
import { callGemini } from "./gemini";
import { inspectOutgoingPrompt } from "../prompt-inspector";

export type ProviderName = "openai" | "anthropic" | "gemini";

export interface ProviderCallOptions {
  provider: ProviderName;
  messages: ModelMessage[];
  model?: string;
  maxTokens?: number;
  userApiKey?: string;
  skipInspection?: boolean;
}

export async function callModel(options: ProviderCallOptions): Promise<ModelCallResult> {
  const { provider, messages, model, maxTokens, userApiKey, skipInspection } = options;

  if (!skipInspection) {
    inspectOutgoingPrompt(messages);
  }

  switch (provider) {
    case "openai":
      return callOpenAI(messages, model, maxTokens);
    case "anthropic":
      if (!userApiKey) throw new Error("Anthropic requires a user-supplied API key.");
      return callAnthropic(messages, userApiKey, model);
    case "gemini":
      if (!userApiKey) throw new Error("Gemini requires a user-supplied API key.");
      return callGemini(messages, userApiKey, model);
    default:
      throw new Error(`Provider not configured: ${provider}`);
  }
}

export const PROVIDER_STATUS = {
  openai: "ACTIVE",
  anthropic: "BYOK",
  gemini: "BYOK",
} as const;

export { type ModelMessage, type ModelCallResult, type ContentBlock };
