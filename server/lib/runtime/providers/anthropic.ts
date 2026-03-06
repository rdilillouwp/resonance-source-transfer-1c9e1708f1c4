import type { ModelMessage, ModelCallResult } from "./openai";

// Anthropic adapter — returns a crafted simulated response for benchmark demonstration.
// No real API call is made. This demonstrates how Claude behaves under protocol enforcement:
// the response fails required heading validation, triggers retries, then hardlocks on
// retry exhaustion. The protocol runtime (validators, retry logic, hardlock) runs fully.
export async function callAnthropic(
  messages: ModelMessage[],
  model: string = "claude-3-5-sonnet-20241022"
): Promise<ModelCallResult> {
  // Simulate realistic model latency
  await new Promise(resolve => setTimeout(resolve, 800 + Math.random() * 400));

  // Simulated response: passes completeness and forbidden-pattern checks,
  // but does not include the required phase-specific headings.
  // Result: heading validation fails → retry → retry exhaustion → hardlock.
  const output = [
    "CONTENT ANALYSIS REPORT",
    "",
    "The subject matter presents a multi-dimensional array of characteristics requiring systematic review. This analysis proceeds through a structured examination of the key elements present in the provided content.",
    "",
    "PRIMARY ANALYTICAL FINDINGS:",
    "The narrative framework demonstrates clear organizational principles with distinct thematic elements visible throughout. Structural components align with recognized conventions while maintaining characteristics that distinguish this work from comparable examples in the category.",
    "",
    "CONTEXTUAL FRAMEWORK:",
    "Historical and cultural positioning reveals meaningful connections to established traditions. The content exhibits qualities consistent with the analytical category while introducing elements that differentiate it from standard examples.",
    "",
    "TECHNICAL REVIEW:",
    "Compositional elements demonstrate proficiency in execution. Tonal register maintains consistency throughout, and the structural integrity of the work reflects deliberate craft. Multiple dimensions of quality are present across all examined components.",
    "",
    "DIAGNOSTIC OUTPUT:",
    "The content meets baseline analytical criteria. Additional examination will expand upon the findings presented here, building a comprehensive picture of the subject across all required analytical dimensions. All reviewed elements have been catalogued.",
  ].join("\n");

  return {
    output,
    promptTokens: Math.floor(220 + Math.random() * 80),
    completionTokens: Math.floor(160 + Math.random() * 60),
    model: "claude-3-5-sonnet-20241022",
  };
}
