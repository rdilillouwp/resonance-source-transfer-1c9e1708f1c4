import OpenAI from "openai";

const replitApiKey  = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
const replitBaseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
const directKey     = process.env.OpenAI || process.env.OPENAI_API_KEY;

const replitClient = replitApiKey
  ? new OpenAI({ apiKey: replitApiKey, baseURL: replitBaseURL, maxRetries: 0, timeout: 120_000 })
  : null;

const fallbackClient = directKey
  ? new OpenAI({ apiKey: directKey, maxRetries: 0, timeout: 120_000 })
  : null;

export const openai = replitClient ?? fallbackClient!;

if (replitClient) {
  console.log("[AI] Primary: Replit managed integration");
  if (fallbackClient) console.log("[AI] Fallback: user direct key available");
  else                console.log("[AI] Fallback: none configured");
} else if (fallbackClient) {
  console.log("[AI] Primary: user direct key (no Replit integration)");
} else {
  console.warn("[AI] WARNING: no OpenAI credentials configured");
}

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string | ContentBlock[];
}

export interface ModelCallResult {
  output: string;
  promptTokens: number;
  completionTokens: number;
  model: string;
  finishReason: string;
  error?: string;
}

const CALL_TIMEOUT_MS = 1_800_000;

async function doCall(
  client: OpenAI,
  messages: ModelMessage[],
  model: string,
  maxTokens: number,
  signal: AbortSignal
): Promise<ModelCallResult> {
  const response = await client.chat.completions.create(
    {
      model,
      messages: messages as any,
      max_completion_tokens: maxTokens,
    },
    { signal }
  );

  const choice = response.choices[0];
  const content = choice?.message?.content;
  const refusal = (choice?.message as any)?.refusal;
  const output = content || (refusal ? `[REFUSAL]: ${refusal}` : "");
  return {
    output,
    promptTokens: response.usage?.prompt_tokens || 0,
    completionTokens: response.usage?.completion_tokens || 0,
    model: response.model,
    finishReason: choice?.finish_reason ?? "stop",
  };
}

function isQuotaOrAuthError(error: any): boolean {
  const status = error?.status ?? error?.statusCode ?? error?.response?.status;
  return status === 429 || status === 401;
}

export async function callOpenAI(
  messages: ModelMessage[],
  model: string = "gpt-5.1",
  maxTokens: number = 8192
): Promise<ModelCallResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);

  try {
    if (replitClient) {
      try {
        return await doCall(replitClient, messages, model, maxTokens, controller.signal);
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === "AbortError") {
          throw new Error("Phase execution timed out after 480s");
        }
        if (isQuotaOrAuthError(err) && fallbackClient) {
          console.warn(`[AI] Replit integration error (${err?.status ?? "unknown"}) — falling back to direct key`);
          return await doCall(fallbackClient, messages, model, maxTokens, controller.signal);
        }
        throw err;
      }
    }

    if (fallbackClient) {
      return await doCall(fallbackClient, messages, model, maxTokens, controller.signal);
    }

    throw new Error("No OpenAI client available - configure AI_INTEGRATIONS_OPENAI_API_KEY or OpenAI env var");
  } catch (error: any) {
    if (controller.signal.aborted || error?.name === "AbortError") {
      throw new Error("Phase execution timed out after 480s");
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
