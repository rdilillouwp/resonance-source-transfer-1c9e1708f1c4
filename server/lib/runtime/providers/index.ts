import { callOpenAI, type ModelMessage, type ModelCallResult, type ContentBlock } from "./openai";
import { callAnthropic } from "./anthropic";
import { callGemini } from "./gemini";
import { inspectOutgoingPrompt } from "../prompt-inspector";

export type ProviderName = "openai" | "anthropic" | "gemini";

const PROVIDER_ENV_KEYS: Record<string, string[]> = {
  anthropic: ["Anthropic_API", "ANTHROPIC_API_KEY"],
  gemini: ["GEMINI_API_KEY", "Gemini_API"],
};

export function resolveServerApiKey(provider: string): string | undefined {
  const envNames = PROVIDER_ENV_KEYS[provider];
  if (!envNames) return undefined;
  for (const name of envNames) {
    const val = process.env[name];
    if (val) return val;
  }
  return undefined;
}

export function resolveAdminApiKey(provider: string, userApiKey?: string): string | undefined {
  return userApiKey ?? resolveServerApiKey(provider);
}

export function getAdminIntegratedProviders(): string[] {
  return Object.keys(PROVIDER_ENV_KEYS).filter(p => !!resolveServerApiKey(p));
}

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
