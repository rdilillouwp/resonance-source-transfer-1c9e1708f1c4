import { createHash } from "crypto";
import { PROVIDER_DEFAULT_MODELS, type ProviderName } from "./providers";

// Task #754: shared baseline-config builder. Records the exact reproducible
// configuration for the Standard AI ("baseline") leg of the Standard vs Deep
// comparison. This snapshot is persisted in sessions.baselineRequest and is
// what the "Reproduce baseline" feature replays via BYOK.
//
// Fields:
// - provider, model: which provider+model produced the baseline (UI-default model)
// - temperature: "provider_default" — callModel() does not override temperature,
//   so each provider's own default applies. Recorded as a string for honesty.
// - maxTokens: 8192 (BASELINE RULES — see byok-sidecar.ts and routes.ts)
// - systemPromptHash: sha256("") — baseline must not have a system prompt
// - promptHash: sha256(input) — what the user actually sent
// - hasImage, messageCount: shape diagnostics
export type BaselineConfig = {
  provider: ProviderName | string;
  model: string;
  temperature: "provider_default";
  maxTokens: number;
  systemPromptHash: string;
  promptHash: string;
  hasImage: boolean;
  messageCount: number;
};

const EMPTY_SYSTEM_PROMPT_HASH = createHash("sha256").update("").digest("hex");

export function buildBaselineConfig(params: {
  provider: ProviderName | string;
  input: string;
  hasImage?: boolean;
  messageCount?: number;
  model?: string;
}): BaselineConfig {
  const { provider, input, hasImage = false, messageCount = 1 } = params;
  const model = params.model
    ?? PROVIDER_DEFAULT_MODELS[provider as ProviderName]
    ?? String(provider);
  return {
    provider,
    model,
    temperature: "provider_default",
    maxTokens: 8192,
    systemPromptHash: EMPTY_SYSTEM_PROMPT_HASH,
    promptHash: createHash("sha256").update(input || "").digest("hex"),
    hasImage,
    messageCount,
  };
}

// Task #2248 — reads back the model that actually produced a given baseline
// run, from the BaselineConfig snapshot persisted at session.baselineRequest.
// This is the single source of truth for "what model generated this specific
// answer" — callers must NEVER substitute a hardcoded/guessed model string.
// Returns null for legacy sessions recorded before baselineRequest.model
// existed, or when no baseline was recorded at all.
export function getRecordedBaselineModel(baselineRequest: unknown): string | null {
  if (!baselineRequest || typeof baselineRequest !== "object") return null;
  const model = (baselineRequest as { model?: unknown }).model;
  return typeof model === "string" && model.length > 0 ? model : null;
}
