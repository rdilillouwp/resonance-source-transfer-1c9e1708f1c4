import { openai } from "./providers/openai";
import type { ModelCallResult } from "./providers/openai";

export interface SynthesisInput {
  originalUserInput: string;
  phaseOutputs: Array<{ phaseId: string; output: string }>;
  standardOutput: string;
  routeProfile: string;
  integrityScore: number;
  totalRetries: number;
  completionStatus: string;
  phaseCount: number;
}

export interface SynthesisResult {
  synthesizedOutput: string;
  tokenUsage: { prompt: number; completion: number };
  qualityPass: boolean;
  resynthesized: boolean;
}

const ALWAYS_PROHIBITED = [
  /phase\s*\d+[a-z]?\b/gi,
  /master\s*index/gi,
  /quarantined?\s*material/gi,
  /thread\s*(closure|completion)/gi,
  /\bthe\s+protocol\b/gi,
  /analysis\s+process/gi,
  /modality\s+check/gi,
  /enforcement\s+(reference|section|log)/gi,
  /suppression\s+(log|section)/gi,
  /correction\s+log/gi,
  /step\s+closure/gi,
  /session\s+closure\s+readiness/gi,
  /compiled?\s+(and\s+)?structur/gi,
  /misalignment\s+check/gi,
];

const CONTEXT_SENSITIVE_PATTERNS = [
  /verification/gi,
  /collapse/gi,
  /\bthe\s+system\b/gi,
  /deliverables?/gi,
  /song|artist|album/gi,
  /music[\s-]*(style|analysis|detection|specific|related)/gi,
  /not\s+(a\s+)?suitable?\s+for\s+music/gi,
];

function isContentRelatedTerm(pattern: RegExp, userInput: string): boolean {
  const musicPatterns = [/song|artist|album/gi, /music/gi, /not\s+(a\s+)?suitable/gi];
  const isMusicPattern = musicPatterns.some(mp => mp.source === pattern.source || pattern.source.includes("music") || pattern.source.includes("song"));
  if (isMusicPattern) {
    return /music|song|artist|album|melody|lyric|band|playlist|genre/i.test(userInput);
  }

  if (pattern.source.includes("verification")) {
    return /verif|authenti|validat/i.test(userInput);
  }
  if (pattern.source.includes("collapse")) {
    return /collapse|structural|building|bridge|failure/i.test(userInput);
  }
  if (pattern.source.includes("system")) {
    return /system|software|engineer|architect|design/i.test(userInput);
  }
  if (pattern.source.includes("deliverable")) {
    return /deliverable|project|manage|milestone/i.test(userInput);
  }
  return false;
}

function containsProhibitedContent(text: string, userInput: string = ""): string[] {
  const violations: string[] = [];
  for (const pattern of ALWAYS_PROHIBITED) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) {
      violations.push(pattern.source);
    }
  }
  for (const pattern of CONTEXT_SENSITIVE_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(text) && !isContentRelatedTerm(pattern, userInput)) {
      violations.push(pattern.source);
    }
  }
  return violations;
}

function buildSynthesisPrompt(input: SynthesisInput): string {
  const phaseContent = input.phaseOutputs
    .map(p => p.output)
    .filter(o => o && o.length > 20)
    .join("\n\n---\n\n");

  return `You are a final-answer synthesis engine. Your job is to transform multi-phase verified reasoning into a single, coherent, human-usable answer.

ORIGINAL USER QUESTION:
${input.originalUserInput}

DEEP ANALYSIS CONTENT (from ${input.phaseCount} verification phases):
${phaseContent.slice(0, 60000)}

STANDARD AI RESPONSE (for reference — you must EXCEED this in usefulness):
${input.standardOutput.slice(0, 8000)}

YOUR TASK:
Synthesize ALL the deep analysis into a clean, decisive answer. Extract ONLY signal — truth, insight, decision relevance. Eliminate ALL internal process artifacts.

STRICT OUTPUT STRUCTURE (follow exactly):

## Direct Answer
3-6 sentences. Immediately answer the user's question. No setup, no explanation of process. Must stand alone as a complete answer.

## Key Insights
3-7 bullet points. Each must represent a non-obvious insight or clarified truth derived from deeper reasoning. No generic filler. No repetition of obvious points the user already knows.

## Actionable Guidance
Concrete, executable steps OR decisions. If the question implies a decision, include conditional logic (IF X, THEN Y). Translate reasoning into action.

## Tradeoffs and Risks
Clearly state consequences of choices. What improves, what degrades. No vague warnings — be specific.

## Edge Considerations
Only include if genuinely relevant: hidden risks, second-order effects, timing sensitivities. Omit this section entirely if nothing qualifies.

ABSOLUTE PROHIBITIONS — your output MUST NOT contain ANY of the following:
- Phase references (e.g., "Phase 7", "Phase 9b")
- Internal labels: "Master Index", "Deliverables", "Quarantined material", "Verification", "Thread", "Collapse"
- References to: "the system", "the protocol", "analysis process", "our analysis"
- Music/modality detection language unless the user asked about music
- Meta-commentary about what was done internally
- Taxonomy or categorization for its own sake
- Bullet points that state obvious things anyone already knows
- Empty or partial sections

QUALITY REQUIREMENTS:
- More useful than the standard AI response above
- Readable in under 2 minutes
- Every sentence must add value
- Prioritize conclusions over explanations
- Use simpler language when accuracy is preserved
- If the user needs to make a decision, TELL THEM what to decide and why`;
}

function buildResynthesisPrompt(previousOutput: string, violations: string[]): string {
  return `Your previous synthesis contained prohibited internal process language. Clean it completely.

VIOLATIONS FOUND: ${violations.join(", ")}

PREVIOUS OUTPUT:
${previousOutput}

Rewrite the output to eliminate ALL traces of internal process language. Keep the same structure (Direct Answer, Key Insights, Actionable Guidance, Tradeoffs and Risks, Edge Considerations). Keep all the substance. Remove only the prohibited content. Do not add meta-commentary about the rewrite.`;
}

async function callSynthesis(prompt: string, systemPrompt: string): Promise<ModelCallResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120_000);
  try {
    const response = await openai.chat.completions.create(
      {
        model: "gpt-4o",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: prompt },
        ],
        max_completion_tokens: 4000,
        temperature: 0.3,
      },
      { signal: controller.signal }
    );
    const choice = response.choices[0];
    return {
      output: choice?.message?.content || "",
      promptTokens: response.usage?.prompt_tokens || 0,
      completionTokens: response.usage?.completion_tokens || 0,
      model: response.model,
      finishReason: choice?.finish_reason ?? "stop",
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function synthesizeFinalAnswer(input: SynthesisInput): Promise<SynthesisResult> {
  const systemPrompt = "You are a precision synthesis engine. You produce clean, decisive, human-readable answers from complex multi-phase analysis. You never expose internal process details. You always prioritize usefulness over comprehensiveness.";

  const userPrompt = buildSynthesisPrompt(input);
  const result = await callSynthesis(userPrompt, systemPrompt);

  let output = result.output;
  let totalPrompt = result.promptTokens;
  let totalCompletion = result.completionTokens;
  let resynthesized = false;
  let retryCount = 0;
  const maxRetries = 2;

  while (retryCount < maxRetries) {
    const violations = containsProhibitedContent(output, input.originalUserInput);
    const quality = runQualityCheck(output, input.standardOutput, input.originalUserInput);

    if (violations.length === 0 && quality) break;

    retryCount++;
    const retryReason = violations.length > 0
      ? `Protocol leakage detected (${violations.join(", ")}). Clean ALL internal process language.`
      : `Quality check failed — output was too short, missing required sections, or not useful enough.`;

    console.log(`[SYNTHESIS] Retry ${retryCount}/${maxRetries}: ${retryReason}`);

    const retryPrompt = violations.length > 0
      ? buildResynthesisPrompt(output, violations)
      : `The previous synthesis failed quality checks — it was either too short, missing required sections, or not more useful than the baseline. Try again with more substance.\n\n${userPrompt}`;

    const resynth = await callSynthesis(retryPrompt, systemPrompt);
    output = resynth.output;
    totalPrompt += resynth.promptTokens;
    totalCompletion += resynth.completionTokens;
    resynthesized = true;
  }

  const finalQuality = runQualityCheck(output, input.standardOutput, input.originalUserInput);

  return {
    synthesizedOutput: output,
    tokenUsage: { prompt: totalPrompt, completion: totalCompletion },
    qualityPass: finalQuality,
    resynthesized,
  };
}

function runQualityCheck(output: string, standardOutput: string, userInput: string = ""): boolean {
  if (!output || output.length < 200) return false;

  const hasDirectAnswer = /##\s*Direct\s*Answer/i.test(output);
  const hasKeyInsights = /##\s*Key\s*Insights/i.test(output);
  const hasActionable = /##\s*Actionable\s*Guidance/i.test(output);
  if (!hasDirectAnswer || !hasKeyInsights || !hasActionable) return false;

  const violations = containsProhibitedContent(output, userInput);
  if (violations.length > 0) return false;

  if (output.length < standardOutput.length * 0.3) return false;

  return true;
}
