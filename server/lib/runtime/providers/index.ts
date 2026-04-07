import { callOpenAI, type ModelMessage, type ModelCallResult, type ContentBlock } from "./openai";
import { callAnthropic } from "./anthropic";
import { callGemini } from "./gemini";
import { inspectOutgoingPrompt } from "../prompt-inspector";
import { withConcurrencyThrottle } from "../concurrency-throttle";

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

  return withConcurrencyThrottle(async () => {
    switch (provider) {
      case "openai":
        return callOpenAI(messages, model, maxTokens);
      case "anthropic": {
        const apiKey = resolveServerApiKey(provider) ?? userApiKey;
        if (!apiKey) throw new Error("Anthropic is not available: no server API key is configured and no user API key was provided.");
        return callAnthropic(messages, apiKey, model);
      }
      case "gemini": {
        const apiKey = resolveServerApiKey(provider) ?? userApiKey;
        if (!apiKey) throw new Error("Gemini is not available: no server API key is configured and no user API key was provided.");
        return callGemini(messages, apiKey, model);
      }
      default:
        throw new Error(`Provider not configured: ${provider}`);
    }
  });
}

export type ProviderStatus = "ACTIVE" | "BYOK" | "UNAVAILABLE";

const BYOK_SUPPORTED_PROVIDERS: Set<ProviderName> = new Set(["anthropic", "gemini"]);

function resolveProviderStatus(provider: ProviderName): ProviderStatus {
  if (provider === "openai") return "ACTIVE";
  if (resolveServerApiKey(provider)) return "ACTIVE";
  if (BYOK_SUPPORTED_PROVIDERS.has(provider)) return "BYOK";
  return "UNAVAILABLE";
}

export function getProviderStatus(): Record<ProviderName, ProviderStatus> {
  return {
    openai: resolveProviderStatus("openai"),
    anthropic: resolveProviderStatus("anthropic"),
    gemini: resolveProviderStatus("gemini"),
  };
}

export const PROVIDER_STATUS = getProviderStatus();

const ALL_PROVIDERS: ProviderName[] = ["openai", "anthropic", "gemini"];

function getConfiguredFailoverPriority(): ProviderName[] {
  const envVal = process.env.FAILOVER_PROVIDER_PRIORITY;
  if (envVal) {
    const parsed = envVal
      .split(",")
      .map(s => s.trim().toLowerCase())
      .filter((s): s is ProviderName => ALL_PROVIDERS.includes(s as ProviderName));
    if (parsed.length > 0) return parsed;
  }
  return ["openai", "anthropic", "gemini"];
}

function isProviderAvailableAsFailover(provider: ProviderName): boolean {
  if (provider === "openai") {
    return resolveProviderStatus(provider) === "ACTIVE";
  }
  return !!resolveServerApiKey(provider);
}

export function getFailoverProviders(
  primaryProvider: ProviderName,
  _userApiKey?: string
): ProviderName[] {
  const priority = getConfiguredFailoverPriority();
  const ordered: ProviderName[] = [primaryProvider];

  for (const candidate of priority) {
    if (candidate === primaryProvider) continue;
    if (isProviderAvailableAsFailover(candidate)) {
      ordered.push(candidate);
    }
  }

  return ordered;
}

export function isRetryableProviderError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : "").toLowerCase();

  if (message.includes("rate limit") || message.includes("429")) return true;

  const e = (error !== null && typeof error === "object") ? error as Record<string, unknown> : {};
  const statusRaw = e["status"] ?? e["statusCode"] ?? (e["response"] as Record<string, unknown> | undefined)?.["status"];
  const status = typeof statusRaw === "number" ? statusRaw : undefined;
  if (typeof status === "number") {
    if (status === 429) return true;
    if (status >= 500 && status < 600) return true;
  }

  if (message.includes("api error 5")) return true;

  if (
    message.includes("econnrefused") ||
    message.includes("etimedout") ||
    message.includes("enotfound") ||
    message.includes("econnreset") ||
    message.includes("fetch failed") ||
    message.includes("network") ||
    message.includes("timed out")
  ) {
    return true;
  }

  if (typeof e["name"] === "string" && e["name"] === "AbortError") return true;
  const code = typeof e["code"] === "string" ? e["code"] : undefined;
  if (code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ENOTFOUND") return true;

  return false;
}

export { type ModelMessage, type ModelCallResult, type ContentBlock };
