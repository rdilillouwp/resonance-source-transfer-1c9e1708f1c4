import { callOpenAI, type ModelMessage, type ModelCallResult } from "./openai";
import { inspectOutgoingPrompt } from "../prompt-inspector";

export type ProviderName = "openai";

export interface ProviderCallOptions {
  provider: ProviderName;
  messages: ModelMessage[];
  model?: string;
  maxTokens?: number;
}

export async function callModel(options: ProviderCallOptions): Promise<ModelCallResult> {
  const { provider, messages, model, maxTokens } = options;

  inspectOutgoingPrompt(messages);

  if (provider === "openai") {
    return callOpenAI(messages, model, maxTokens);
  }

  throw new Error(`Provider not configured: ${provider}`);
}

export const PROVIDER_STATUS = {
  openai: "ACTIVE",
} as const;

export { type ModelMessage, type ModelCallResult };
