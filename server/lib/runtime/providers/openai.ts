import OpenAI from "openai";

const directKey = process.env.OpenAI;

export const openai = directKey
  ? new OpenAI({ apiKey: directKey })
  : new OpenAI({
      apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
      baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
    });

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

export async function callOpenAI(
  messages: ModelMessage[],
  model: string = "gpt-5.1-2025-11-13",
  maxTokens: number = 8192
): Promise<ModelCallResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);

  try {
    const response = await openai.chat.completions.create(
      {
        model,
        messages: messages as any,
        max_completion_tokens: maxTokens,
      },
      { signal: controller.signal }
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
  } catch (error: any) {
    if (controller.signal.aborted || error?.name === "AbortError") {
      throw new Error("Phase execution timed out after 480s");
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
