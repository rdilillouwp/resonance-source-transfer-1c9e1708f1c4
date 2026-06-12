export interface ModelPricing {
  inputPer1k: number;
  outputPer1k: number;
  displayName: string;
  provider: string;
}

const MODEL_PRICING: Record<string, ModelPricing> = {
  "gpt-4o": { inputPer1k: 0.0025, outputPer1k: 0.01, displayName: "GPT-4o", provider: "openai" },
  "gpt-4o-2024-11-20": { inputPer1k: 0.0025, outputPer1k: 0.01, displayName: "GPT-4o (Nov 2024)", provider: "openai" },
  "gpt-4o-2024-08-06": { inputPer1k: 0.0025, outputPer1k: 0.01, displayName: "GPT-4o (Aug 2024)", provider: "openai" },
  "gpt-4o-2024-05-13": { inputPer1k: 0.005, outputPer1k: 0.015, displayName: "GPT-4o (May 2024)", provider: "openai" },
  "gpt-4o-mini": { inputPer1k: 0.00015, outputPer1k: 0.0006, displayName: "GPT-4o Mini", provider: "openai" },
  "gpt-4o-mini-2024-07-18": { inputPer1k: 0.00015, outputPer1k: 0.0006, displayName: "GPT-4o Mini", provider: "openai" },
  "gpt-5": { inputPer1k: 0.0025, outputPer1k: 0.01, displayName: "GPT-4o", provider: "openai" },
  "gpt-5-mini": { inputPer1k: 0.00015, outputPer1k: 0.0006, displayName: "GPT-4o Mini", provider: "openai" },
  "gpt-4-turbo": { inputPer1k: 0.01, outputPer1k: 0.03, displayName: "GPT-4 Turbo", provider: "openai" },
  "gpt-4-turbo-2024-04-09": { inputPer1k: 0.01, outputPer1k: 0.03, displayName: "GPT-4 Turbo", provider: "openai" },
  "gpt-4": { inputPer1k: 0.03, outputPer1k: 0.06, displayName: "GPT-4", provider: "openai" },
  "gpt-4-0613": { inputPer1k: 0.03, outputPer1k: 0.06, displayName: "GPT-4", provider: "openai" },
  "gpt-3.5-turbo": { inputPer1k: 0.0005, outputPer1k: 0.0015, displayName: "GPT-3.5 Turbo", provider: "openai" },
  "gpt-5.1": { inputPer1k: 0.005, outputPer1k: 0.015, displayName: "GPT-5.1", provider: "openai" },
  "o1": { inputPer1k: 0.015, outputPer1k: 0.06, displayName: "o1", provider: "openai" },
  "o1-mini": { inputPer1k: 0.003, outputPer1k: 0.012, displayName: "o1-mini", provider: "openai" },
  "o1-preview": { inputPer1k: 0.015, outputPer1k: 0.06, displayName: "o1-preview", provider: "openai" },
  "o3": { inputPer1k: 0.01, outputPer1k: 0.04, displayName: "o3", provider: "openai" },
  "o3-mini": { inputPer1k: 0.0011, outputPer1k: 0.0044, displayName: "o3-mini", provider: "openai" },
  "o4-mini": { inputPer1k: 0.0011, outputPer1k: 0.0044, displayName: "o4-mini", provider: "openai" },
  "claude-sonnet-4-20250514": { inputPer1k: 0.003, outputPer1k: 0.015, displayName: "Claude Sonnet 4", provider: "anthropic" },
  "claude-3-5-sonnet-20241022": { inputPer1k: 0.003, outputPer1k: 0.015, displayName: "Claude 3.5 Sonnet", provider: "anthropic" },
  "claude-3-5-sonnet-20240620": { inputPer1k: 0.003, outputPer1k: 0.015, displayName: "Claude 3.5 Sonnet", provider: "anthropic" },
  "claude-3-opus-20240229": { inputPer1k: 0.015, outputPer1k: 0.075, displayName: "Claude 3 Opus", provider: "anthropic" },
  "claude-3-haiku-20240307": { inputPer1k: 0.00025, outputPer1k: 0.00125, displayName: "Claude 3 Haiku", provider: "anthropic" },
};

const DEFAULT_PRICING: ModelPricing = {
  inputPer1k: 0.005,
  outputPer1k: 0.015,
  displayName: "Unknown Model",
  provider: "unknown",
};

export function getModelPricing(modelName: string): ModelPricing {
  if (MODEL_PRICING[modelName]) return MODEL_PRICING[modelName];
  const lowerModel = modelName.toLowerCase();
  for (const [key, pricing] of Object.entries(MODEL_PRICING)) {
    if (lowerModel.includes(key) || key.includes(lowerModel)) return pricing;
  }
  return { ...DEFAULT_PRICING, displayName: modelName };
}

export function estimateCost(promptTokens: number, completionTokens: number, modelName: string): number {
  const pricing = getModelPricing(modelName);
  return (promptTokens / 1000) * pricing.inputPer1k + (completionTokens / 1000) * pricing.outputPer1k;
}

export function getAllPricingModels(): Record<string, ModelPricing> {
  return { ...MODEL_PRICING };
}
