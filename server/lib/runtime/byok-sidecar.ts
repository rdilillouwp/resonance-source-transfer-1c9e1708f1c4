import { storage } from "../../storage";
import { PROVIDER_DEFAULT_MODELS } from "./providers";
import { withConcurrencyThrottle } from "./concurrency-throttle";

export type ByokProvider = "anthropic" | "gemini";

export type RunByokBaselineResult = {
  status: "ok" | "failed";
  provider: ByokProvider;
  rawText: string | null;
  error: string | null;
  createdAt: string;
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
export async function runByokBaseline(params: {
  provider: ByokProvider;
  apiKey: string;
  userInput: string;
}): Promise<RunByokBaselineResult> {
  const { provider, apiKey, userInput } = params;
  const createdAt = new Date().toISOString();

  try {
    return await withConcurrencyThrottle(async () => {
      if (provider === "anthropic") {
        const model = PROVIDER_DEFAULT_MODELS.anthropic;
        const response = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model,
            max_tokens: 8192,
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
        return { status: "ok" as const, provider, rawText, error: null, createdAt };
      }

      if (provider === "gemini") {
        const model = PROVIDER_DEFAULT_MODELS.gemini;
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: userInput }] }],
            generationConfig: { maxOutputTokens: 8192 },
          }),
          signal: AbortSignal.timeout(30000),
        });

        if (!response.ok) {
          const errText = await response.text().catch(() => "");
          throw new Error(`HTTP ${response.status}: ${errText.slice(0, 200)}`);
        }

        const data = await response.json();
        const rawText: string = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        return { status: "ok" as const, provider, rawText, error: null, createdAt };
      }

      throw new Error(`Unsupported BYOK provider: ${provider}`);
    });
  } catch (err) {
    return {
      status: "failed",
      provider,
      rawText: null,
      error: sanitizeByokError(err),
      createdAt,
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
    const result = await runByokBaseline({ provider, apiKey, userInput });
    await storage.updateSessionAdaptiveIntelligence(sessionId, { byokBaseline: result });
  } catch (err) {
    console.error(`[byok-sidecar] Unhandled error for session ${sessionId}:`, err instanceof Error ? err.message : err);
  }
}
