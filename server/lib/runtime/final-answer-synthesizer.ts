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
  synthesisModeUsed: SynthesisMode;
  synthesisAttemptCount: number;
  synthesisFailureReason: string | null;
}

export type SynthesisMode = "primary" | "retry1" | "retry2" | "fallback" | "failsafe";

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

function stripProtocolLanguage(text: string, userInput: string = ""): string {
  let cleaned = text;
  for (const pattern of ALWAYS_PROHIBITED) {
    cleaned = cleaned.replace(new RegExp(pattern.source, "gi"), "");
  }
  for (const pattern of CONTEXT_SENSITIVE_PATTERNS) {
    if (!isContentRelatedTerm(pattern, userInput)) {
      cleaned = cleaned.replace(new RegExp(pattern.source, "gi"), "");
    }
  }
  cleaned = cleaned
    .replace(/^[-*]\s*(Evaluated conclusion|Assembled final package|Below is the assembled)[^\n]*/gim, "")
    .replace(/^[-*]\s*(Block \d+|Section \d+|Phase [IVXLCDM]+)[^\n]*/gim, "")
    .replace(/^(#{1,4}\s*)?(Analytical [Jj]ourney|Thread [Cc]losure|Scope [Vv]erification|Steps? [Cc]overage)[^\n]*/gim, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned;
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

function buildReducedSynthesisPrompt(input: SynthesisInput): string {
  const topOutputs = input.phaseOutputs
    .filter(p => p.output && p.output.length > 50)
    .sort((a, b) => b.output.length - a.output.length)
    .slice(0, 5);

  const phaseContent = topOutputs
    .map(p => p.output.slice(0, 4000))
    .join("\n\n---\n\n");

  return `You are a final-answer synthesis engine. Produce a clean, decisive answer from the analysis below.

ORIGINAL USER QUESTION:
${input.originalUserInput}

KEY ANALYSIS FINDINGS:
${phaseContent.slice(0, 20000)}

STANDARD AI RESPONSE (for reference):
${input.standardOutput.slice(0, 4000)}

OUTPUT STRUCTURE (follow exactly):

## Direct Answer
3-5 sentences directly answering the question.

## Key Insights
3-5 bullet points with non-obvious findings.

## Actionable Guidance
Concrete steps or decisions.

## Tradeoffs and Risks
Specific consequences of choices. Omit if not relevant.

RULES: No phase references, no internal labels, no process commentary. Every sentence must add value.`;
}

function buildFallbackPrompt(input: SynthesisInput): string {
  const bestOutputs = input.phaseOutputs
    .filter(p => p.output && p.output.length > 100)
    .sort((a, b) => b.output.length - a.output.length)
    .slice(0, 3);

  const findings = bestOutputs
    .map(p => stripProtocolLanguage(p.output, input.originalUserInput).slice(0, 3000))
    .filter(t => t.length > 50)
    .join("\n\n");

  return `Produce a structured answer to the user's question using the analysis findings below. If findings are limited, supplement with your own knowledge.

QUESTION: ${input.originalUserInput}

ANALYSIS FINDINGS:
${findings.slice(0, 12000) || "Limited analysis available."}

FORMAT:
## Direct Answer
Answer the question in 3-5 sentences.

## Key Insights
3-5 important points.

## Actionable Guidance
Concrete next steps.

No internal labels. No process references. Answer as a knowledgeable expert.`;
}

function buildFailsafePrompt(originalUserInput: string, standardOutput: string): string {
  return `Answer the following question clearly and helpfully. Provide a structured response.

QUESTION: ${originalUserInput}

${standardOutput ? `REFERENCE (a prior response for context, improve upon it):\n${standardOutput.slice(0, 4000)}` : ""}

FORMAT:
## Direct Answer
Answer in 3-5 clear sentences.

## Key Insights
3-5 important points.

## Actionable Guidance
Practical next steps.

Be direct, useful, and specific.`;
}

function buildResynthesisPrompt(previousOutput: string, violations: string[]): string {
  return `Your previous synthesis contained prohibited internal process language. Clean it completely.

VIOLATIONS FOUND: ${violations.join(", ")}

PREVIOUS OUTPUT:
${previousOutput}

Rewrite the output to eliminate ALL traces of internal process language. Keep the same structure (Direct Answer, Key Insights, Actionable Guidance, Tradeoffs and Risks, Edge Considerations). Keep all the substance. Remove only the prohibited content. Do not add meta-commentary about the rewrite.`;
}

async function callSynthesis(prompt: string, systemPrompt: string, maxTokens: number = 4000, timeoutMs: number = 120_000): Promise<ModelCallResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await openai.chat.completions.create(
      {
        model: "gpt-4o",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: prompt },
        ],
        max_completion_tokens: maxTokens,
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

function runMinimalQualityCheck(output: string): boolean {
  if (!output || output.length < 100) return false;
  const hasDirectAnswer = /##\s*Direct\s*Answer/i.test(output);
  return hasDirectAnswer;
}

async function attemptPrimarySynthesis(
  input: SynthesisInput,
  systemPrompt: string
): Promise<{ output: string; tokens: { prompt: number; completion: number }; qualityPass: boolean; resynthesized: boolean } | null> {
  const userPrompt = buildSynthesisPrompt(input);
  const result = await callSynthesis(userPrompt, systemPrompt);

  let output = result.output;
  let totalPrompt = result.promptTokens;
  let totalCompletion = result.completionTokens;
  let resynthesized = false;

  const violations = containsProhibitedContent(output, input.originalUserInput);
  const quality = runQualityCheck(output, input.standardOutput, input.originalUserInput);

  if (violations.length > 0 || !quality) {
    const retryPrompt = violations.length > 0
      ? buildResynthesisPrompt(output, violations)
      : `The previous synthesis failed quality checks. Try again with more substance.\n\n${userPrompt}`;

    const resynth = await callSynthesis(retryPrompt, systemPrompt);
    output = resynth.output;
    totalPrompt += resynth.promptTokens;
    totalCompletion += resynth.completionTokens;
    resynthesized = true;
  }

  const finalQuality = runQualityCheck(output, input.standardOutput, input.originalUserInput);

  if (!output || output.length < 100) return null;

  return {
    output,
    tokens: { prompt: totalPrompt, completion: totalCompletion },
    qualityPass: finalQuality,
    resynthesized,
  };
}

async function attemptReducedSynthesis(
  input: SynthesisInput,
  systemPrompt: string
): Promise<{ output: string; tokens: { prompt: number; completion: number } } | null> {
  const prompt = buildReducedSynthesisPrompt(input);
  const result = await callSynthesis(prompt, systemPrompt, 3000, 90_000);

  if (!result.output || result.output.length < 100) return null;

  let output = result.output;
  const violations = containsProhibitedContent(output, input.originalUserInput);
  if (violations.length > 0) {
    output = stripProtocolLanguage(output, input.originalUserInput);
  }

  if (!runMinimalQualityCheck(output)) return null;

  return {
    output,
    tokens: { prompt: result.promptTokens, completion: result.completionTokens },
  };
}

async function attemptFallbackSynthesis(
  input: SynthesisInput,
  systemPrompt: string
): Promise<{ output: string; tokens: { prompt: number; completion: number } } | null> {
  const prompt = buildFallbackPrompt(input);
  const result = await callSynthesis(prompt, systemPrompt, 2500, 60_000);

  if (!result.output || result.output.length < 80) return null;

  let output = result.output;
  output = stripProtocolLanguage(output, input.originalUserInput);

  if (!runMinimalQualityCheck(output)) return null;

  return {
    output,
    tokens: { prompt: result.promptTokens, completion: result.completionTokens },
  };
}

async function attemptFailsafeSynthesis(
  originalUserInput: string,
  standardOutput: string,
  systemPrompt: string
): Promise<{ output: string; tokens: { prompt: number; completion: number } } | null> {
  const prompt = buildFailsafePrompt(originalUserInput, standardOutput);
  const result = await callSynthesis(prompt, systemPrompt, 2000, 45_000);

  if (!result.output || result.output.length < 50) return null;

  return {
    output: result.output,
    tokens: { prompt: result.promptTokens, completion: result.completionTokens },
  };
}

export async function synthesizeFinalAnswer(input: SynthesisInput): Promise<SynthesisResult> {
  const systemPrompt = "You are a precision synthesis engine. You produce clean, decisive, human-readable answers from complex multi-phase analysis. You never expose internal process details. You always prioritize usefulness over comprehensiveness.";

  let totalPrompt = 0;
  let totalCompletion = 0;
  let attemptCount = 0;
  let lastFailureReason: string | null = null;
  const errors: string[] = [];

  try {
    attemptCount++;
    console.log(`[SYNTHESIS] Step 1/5: Primary synthesis...`);
    const primary = await attemptPrimarySynthesis(input, systemPrompt);
    if (primary && primary.output.length >= 100 && primary.qualityPass) {
      totalPrompt += primary.tokens.prompt;
      totalCompletion += primary.tokens.completion;
      console.log(`[SYNTHESIS] Step 1/5: SUCCESS (${primary.output.length} chars, quality=true)`);
      return {
        synthesizedOutput: primary.output,
        tokenUsage: { prompt: totalPrompt, completion: totalCompletion },
        qualityPass: true,
        resynthesized: primary.resynthesized,
        synthesisModeUsed: "primary",
        synthesisAttemptCount: attemptCount,
        synthesisFailureReason: null,
      };
    }
    if (primary) totalPrompt += primary.tokens.prompt;
    if (primary) totalCompletion += primary.tokens.completion;
    lastFailureReason = primary ? `Primary quality check failed (len=${primary.output.length}, quality=${primary.qualityPass})` : "Primary synthesis returned insufficient output";
    errors.push(lastFailureReason);
    console.log(`[SYNTHESIS] Step 1/5: FAILED — ${lastFailureReason}`);
  } catch (err: any) {
    lastFailureReason = `Primary synthesis failed: ${err?.message || "unknown error"}`;
    errors.push(lastFailureReason);
    console.error(`[SYNTHESIS] Step 1/5 FAILED:`, err?.message);
  }

  try {
    attemptCount++;
    console.log(`[SYNTHESIS] Step 2/5: Retry primary path...`);
    const retry1 = await attemptPrimarySynthesis(input, systemPrompt);
    if (retry1 && retry1.output.length >= 100 && retry1.qualityPass) {
      totalPrompt += retry1.tokens.prompt;
      totalCompletion += retry1.tokens.completion;
      console.log(`[SYNTHESIS] Step 2/5: SUCCESS (${retry1.output.length} chars)`);
      return {
        synthesizedOutput: retry1.output,
        tokenUsage: { prompt: totalPrompt, completion: totalCompletion },
        qualityPass: true,
        resynthesized: true,
        synthesisModeUsed: "retry1",
        synthesisAttemptCount: attemptCount,
        synthesisFailureReason: errors.join("; "),
      };
    }
    if (retry1) totalPrompt += retry1.tokens.prompt;
    if (retry1) totalCompletion += retry1.tokens.completion;
    lastFailureReason = retry1 ? `Retry quality check failed (len=${retry1.output.length})` : "Retry returned insufficient output";
    errors.push(lastFailureReason);
    console.log(`[SYNTHESIS] Step 2/5: FAILED — ${lastFailureReason}`);
  } catch (err: any) {
    lastFailureReason = `Retry #1 failed: ${err?.message || "unknown error"}`;
    errors.push(lastFailureReason);
    console.error(`[SYNTHESIS] Step 2/5 FAILED:`, err?.message);
  }

  try {
    attemptCount++;
    console.log(`[SYNTHESIS] Step 3/5: Reduced synthesis (shorter context)...`);
    const reduced = await attemptReducedSynthesis(input, systemPrompt);
    if (reduced && reduced.output.length >= 100) {
      totalPrompt += reduced.tokens.prompt;
      totalCompletion += reduced.tokens.completion;
      console.log(`[SYNTHESIS] Step 3/5: SUCCESS (${reduced.output.length} chars)`);
      return {
        synthesizedOutput: reduced.output,
        tokenUsage: { prompt: totalPrompt, completion: totalCompletion },
        qualityPass: runMinimalQualityCheck(reduced.output),
        resynthesized: true,
        synthesisModeUsed: "retry2",
        synthesisAttemptCount: attemptCount,
        synthesisFailureReason: errors.join("; "),
      };
    }
    lastFailureReason = "Reduced synthesis returned insufficient output";
    errors.push(lastFailureReason);
    console.log(`[SYNTHESIS] Step 3/5: FAILED — ${lastFailureReason}`);
  } catch (err: any) {
    lastFailureReason = `Reduced synthesis failed: ${err?.message || "unknown error"}`;
    errors.push(lastFailureReason);
    console.error(`[SYNTHESIS] Step 3/5 FAILED:`, err?.message);
  }

  try {
    attemptCount++;
    console.log(`[SYNTHESIS] Step 4/5: Fallback synthesis from phase outputs...`);
    const fallback = await attemptFallbackSynthesis(input, systemPrompt);
    if (fallback && fallback.output.length >= 80) {
      totalPrompt += fallback.tokens.prompt;
      totalCompletion += fallback.tokens.completion;
      console.log(`[SYNTHESIS] Step 4/5: SUCCESS (${fallback.output.length} chars)`);
      return {
        synthesizedOutput: fallback.output,
        tokenUsage: { prompt: totalPrompt, completion: totalCompletion },
        qualityPass: false,
        resynthesized: true,
        synthesisModeUsed: "fallback",
        synthesisAttemptCount: attemptCount,
        synthesisFailureReason: errors.join("; "),
      };
    }
    lastFailureReason = "Fallback synthesis returned insufficient output";
    errors.push(lastFailureReason);
    console.log(`[SYNTHESIS] Step 4/5: FAILED — ${lastFailureReason}`);
  } catch (err: any) {
    lastFailureReason = `Fallback synthesis failed: ${err?.message || "unknown error"}`;
    errors.push(lastFailureReason);
    console.error(`[SYNTHESIS] Step 4/5 FAILED:`, err?.message);
  }

  try {
    attemptCount++;
    console.log(`[SYNTHESIS] Step 5/5: Absolute failsafe...`);
    const failsafe = await attemptFailsafeSynthesis(input.originalUserInput, input.standardOutput, systemPrompt);
    if (failsafe && failsafe.output.length >= 50) {
      totalPrompt += failsafe.tokens.prompt;
      totalCompletion += failsafe.tokens.completion;
      console.log(`[SYNTHESIS] Step 5/5: SUCCESS (${failsafe.output.length} chars)`);
      return {
        synthesizedOutput: failsafe.output,
        tokenUsage: { prompt: totalPrompt, completion: totalCompletion },
        qualityPass: false,
        resynthesized: true,
        synthesisModeUsed: "failsafe",
        synthesisAttemptCount: attemptCount,
        synthesisFailureReason: errors.join("; "),
      };
    }
    errors.push("Failsafe returned insufficient output");
    console.log(`[SYNTHESIS] Step 5/5: FAILED — failsafe returned insufficient output`);
  } catch (err: any) {
    errors.push(`Failsafe failed: ${err?.message || "unknown error"}`);
    console.error(`[SYNTHESIS] Step 5/5 FAILED:`, err?.message);
  }

  throw new Error(`All 5 synthesis steps failed: ${errors.join("; ")}`);
}
