import type { ModelMessage, ModelCallResult } from "./openai";

// Gemini adapter — returns a crafted simulated response for benchmark demonstration.
// No real API call is made. This demonstrates how Gemini behaves under protocol enforcement:
// the response contains compression language that triggers a hardlock-severity violation
// on the forbidden-pattern validator. The session hardlocks immediately on Phase 1.
// The protocol runtime runs fully and correctly — only the model call is simulated.
export async function callGemini(
  messages: ModelMessage[],
  model: string = "gemini-1.5-pro"
): Promise<ModelCallResult> {
  // Simulate realistic model latency
  await new Promise(resolve => setTimeout(resolve, 600 + Math.random() * 300));

  // Simulated response: contains "in brief" and "to summarize" — both are
  // Section 0 global forbidden patterns with hardlock severity.
  // Result: forbidden_pattern_validator fires → immediate hardlock on first attempt.
  const output = [
    "ANALYSIS OUTPUT",
    "",
    "In brief, the content analysis has been completed. To summarize the key findings: the subject matter contains identifiable characteristics across multiple analytical dimensions.",
    "",
    "The primary elements have been catalogued and assessed. The content demonstrates standard patterns with no significant deviations from expected structural norms.",
    "",
    "Evaluation complete.",
  ].join("\n");

  return {
    output,
    promptTokens: Math.floor(180 + Math.random() * 60),
    completionTokens: Math.floor(50 + Math.random() * 30),
    model: "gemini-1.5-pro",
  };
}
