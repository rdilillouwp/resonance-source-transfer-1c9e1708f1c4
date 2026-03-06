import OpenAI from "openai";

export const openai = new OpenAI({
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
});

export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ModelCallResult {
  output: string;
  promptTokens: number;
  completionTokens: number;
  model: string;
  error?: string;
}

export async function callOpenAI(
  messages: ModelMessage[],
  model: string = "gpt-5.1",
  maxTokens: number = 8192
): Promise<ModelCallResult> {
  const response = await openai.chat.completions.create({
    model,
    messages,
    max_completion_tokens: maxTokens,
  });

  return {
    output: response.choices[0]?.message?.content || "",
    promptTokens: response.usage?.prompt_tokens || 0,
    completionTokens: response.usage?.completion_tokens || 0,
    model: response.model,
  };
}
