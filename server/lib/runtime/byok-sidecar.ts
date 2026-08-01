import { storage } from "../../storage";
import { PROVIDER_DEFAULT_MODELS } from "./providers";
import { withConcurrencyThrottle, WorkloadClass, acquireProviderSlot } from "./concurrency-throttle";
import { buildBaselineConfig, type BaselineConfig } from "./baseline-config";

export type ByokProvider = "anthropic" | "gemini" | "openai";

export type RunByokBaselineResult = {
  status: "ok" | "failed";
  provider: ByokProvider;
  rawText: string | null;
  error: string | null;
  createdAt: string;
  baselineConfig: BaselineConfig;
};

function sanitizeByokError(error: unknown): string {
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    if (msg.includes("401") || msg.includes("unauthorized") || msg.includes("invalid api key"))
      return "Invalid API key.";
    if (msg.includes("429") || msg.includes("rate limit"))
      return "Rate limited by provider.";
    if (msg.includes("timeout"))
      return "Provider request timed out.";
    return "Provider request failed.";
  }
  return "Provider request failed.";
}

// BASELINE RULES (non-negotiable — do NOT revert):
// - NO system prompt: baseline must be raw user message only so the comparison is meaningful
// - NO hardcoded model: use PROVIDER_DEFAULT_MODELS (the user-facing models shown in the UI)
// - maxTokens: 8192 to avoid artificial truncation
// - This is the control group. Touching it invalidates the comparison.
//
// Task #754 strict-replay extension:
// - When `replayConfig` is supplied, runByokBaseline uses the *recorded* model
//   and maxTokens from that config instead of the current PROVIDER_DEFAULT_MODELS.
//   The userInput must hash-match `replayConfig.promptHash` (caller enforces).
//   `temperature: "provider_default"` and `systemPromptHash: sha256("")` are
//   preserved by definition — we never send a system prompt and we never set
//   an explicit temperature. This guarantees that fresh runs replay the same
//   call shape as the original baseline even if defaults drift later.
export async function runByokBaseline(params: {
  provider: ByokProvider;
  apiKey: string;
  userInput: string;
  replayConfig?: BaselineConfig | null;
  /** Task #1358 — optional session id for per-session queue telemetry in adaptiveIntelligence. */
  sessionId?: number;
}): Promise<RunByokBaselineResult> {
  const { provider, apiKey, userInput, replayConfig, sessionId } = params;
  const createdAt = new Date().toISOString();
  // If a replay config is supplied, derive model + maxTokens from it (so future
  // default drift can never silently change what "reproduce baseline" means).
  // Otherwise fall back to the current provider default (sidecar-on-fresh-run path).
  const replayModel = replayConfig && typeof replayConfig.model === "string" && replayConfig.model
    ? replayConfig.model
    : PROVIDER_DEFAULT_MODELS[provider];
  const replayMaxTokens = replayConfig && typeof replayConfig.maxTokens === "number" && replayConfig.maxTokens > 0
    ? replayConfig.maxTokens
    : 8192;
  const baselineConfig = buildBaselineConfig({
    provider,
    input: userInput,
    messageCount: 1,
    model: replayModel,
  });
  // Honor the recorded maxTokens in the returned config so the caller's
  // "configsMatch" check sees the actual replay value, not the default.
  baselineConfig.maxTokens = replayMaxTokens;

  try {
    return await withConcurrencyThrottle(async () => {
      // Enforce the per-provider concurrency ceiling for BYOK baseline calls.
      // The BYOK path uses the user's own API key but must still respect the
      // server-side per-provider cap so simultaneous BYOK sessions for the same
      // provider do not synchronize into a burst that overwhelms the upstream API.
      const _releaseProviderSlot = await acquireProviderSlot(provider);
      try {
      if (provider === "anthropic") {
        const response = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model: replayModel,
            max_tokens: replayMaxTokens,
            messages: [{ role: "user", content: userInput }],
          }),
          signal: AbortSignal.timeout(30000),
        });

        if (!response.ok) {
          const errText = await response.text().catch(() => "");
          throw new Error(`HTTP ${response.status}: ${errText.slice(0, 200)}`);
        }

        const data = await response.json();
        const rawText: string = data?.content?.[0]?.text ?? "";
        return { status: "ok" as const, provider, rawText, error: null, createdAt, baselineConfig };
      }

      if (provider === "openai") {
        // Mirror the production openai provider call shape (server/lib/runtime/providers/openai.ts)
        // which uses `max_completion_tokens`, not `max_tokens`. Using the same field keeps the
        // strict-replay claim honest across API semantic differences.
        const response = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: replayModel,
            max_completion_tokens: replayMaxTokens,
            messages: [{ role: "user", content: userInput }],
          }),
          signal: AbortSignal.timeout(30000),
        });

        if (!response.ok) {
          const errText = await response.text().catch(() => "");
          throw new Error(`HTTP ${response.status}: ${errText.slice(0, 200)}`);
        }

        const data = await response.json();
        const rawText: string = data?.choices?.[0]?.message?.content ?? "";
        return { status: "ok" as const, provider, rawText, error: null, createdAt, baselineConfig };
      }

      if (provider === "gemini") {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${replayModel}:generateContent`;
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [{ parts: [{ text: userInput }] }],
            generationConfig: { maxOutputTokens: replayMaxTokens },
          }),
          signal: AbortSignal.timeout(30000),
        });

        if (!response.ok) {
          const errText = await response.text().catch(() => "");
          throw new Error(`HTTP ${response.status}: ${errText.slice(0, 200)}`);
        }

        const data = await response.json();
        const rawText: string = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        return { status: "ok" as const, provider, rawText, error: null, createdAt, baselineConfig };
      }

      throw new Error(`Unsupported BYOK provider: ${provider}`);
      } finally {
        _releaseProviderSlot();
      }
    }, { sessionId, workloadClass: WorkloadClass.PHASE });
  } catch (err) {
    return {
      status: "failed",
      provider,
      rawText: null,
      error: sanitizeByokError(err),
      createdAt,
      baselineConfig,
    };
  }
}

export async function triggerByokBaselineSidecar(params: {
  sessionId: number;
  provider: ByokProvider;
  apiKey: string;
  userInput: string;
}): Promise<void> {
  const { sessionId, provider, apiKey, userInput } = params;
  try {
    const result = await runByokBaseline({ provider, apiKey, userInput, sessionId });
    // Task #1358 Step 8 — stamp baselineProvider alongside the byok result
    // so the provider fallback observability layer can compare it against
    // the primaryProvider used for the main sequential run.
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      byokBaseline: result,
      baselineProvider: provider,
      baselineProviderStatus: result.status,
    });
    console.log(`[PROVIDER-FALLBACK] Session ${sessionId} baseline: provider=${provider} status=${result.status}`);
  } catch (err) {
    console.error(`[byok-sidecar] Unhandled error for session ${sessionId}:`, err instanceof Error ? err.message : err);
  }
}
