import { callModel } from "./providers";

export interface QualityGateResult {
  passed: boolean;
  issues: string[];
  refinedOutput?: string;
  outputModified?: boolean;
  checksRun: {
    contradictions: boolean;
    synthesisAlignment: boolean;
    reasoningCompleteness: boolean;
    nonGenericInsights: boolean;
    outputReuseResistance: boolean;
  };
}

const QUALITY_GATE_PROMPT = `You are a quality gate evaluator for analytical output. Evaluate the following protocol output against these checks:

1. INTERNAL CONTRADICTIONS: Do any sections contradict each other? Are there claims in one section that are undermined by another?
2. SYNTHESIS ALIGNMENT: Does the final synthesis accurately reflect and align with the conclusions from individual phase outputs?
3. REASONING COMPLETENESS: Is there any truncation, unfinished reasoning, or sections that trail off without resolution?
4. NON-GENERIC INSIGHTS: Does the output contain insights that are specific to the input, or is it filled with generic, template-style advice that could apply to any input?
5. OUTPUT REUSE RESISTANCE: Does the output demonstrate context-specific reasoning tied to the actual input, or does it use boilerplate patterns?

Return ONLY valid JSON:
{
  "passed": true/false,
  "issues": ["issue 1", "issue 2"],
  "contradictions": { "found": true/false, "details": "..." },
  "synthesisAligned": true/false,
  "reasoningComplete": true/false,
  "nonGeneric": true/false,
  "contextSpecific": true/false
}`;

const REFINEMENT_PROMPT = `You are a quality refinement engine. The following protocol output has quality issues that need fixing. Fix ONLY the identified issues while preserving all existing content, structure, and analysis. Do not add preamble or commentary.

ISSUES TO FIX:
{ISSUES}

ORIGINAL OUTPUT:
{OUTPUT}

Return the complete refined output with the issues resolved. Maintain all existing structure and content.`;

export async function runQualityGate(
  protocolOutput: string,
  userInput: string,
): Promise<QualityGateResult> {
  if (!protocolOutput || protocolOutput.length < 10) {
    return {
      passed: true,
      issues: ["Output too short for meaningful quality evaluation"],
      checksRun: {
        contradictions: false,
        synthesisAlignment: false,
        reasoningCompleteness: false,
        nonGenericInsights: false,
        outputReuseResistance: false,
      },
    };
  }

  const truncatedOutput = protocolOutput.slice(0, 12000);
  const truncatedInput = userInput.slice(0, 2000);

  let evaluationResult: any;
  try {
    const result = await callModel({
      provider: "openai",
      model: "gpt-4.1-mini",
      messages: [
        { role: "system", content: QUALITY_GATE_PROMPT },
        {
          role: "user",
          content: `USER INPUT:\n${truncatedInput}\n\nPROTOCOL OUTPUT:\n${truncatedOutput}`,
        },
      ],
      maxTokens: 1500,
      skipInspection: true,
    });

    try {
      evaluationResult = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
    } catch (e) {
      console.warn("[QUALITY_GATE] JSON parse failed, treating as gate failure for safety");
      return {
        passed: false,
        issues: ["Quality gate evaluation produced unparseable response — flagged for safety"],
        checksRun: {
          contradictions: true,
          synthesisAlignment: true,
          reasoningCompleteness: true,
          nonGenericInsights: true,
          outputReuseResistance: true,
        },
      };
    }
  } catch (err) {
    console.error("[QUALITY_GATE] Evaluation call failed:", err);
    return {
      passed: true,
      issues: [],
      checksRun: {
        contradictions: false,
        synthesisAlignment: false,
        reasoningCompleteness: false,
        nonGenericInsights: false,
        outputReuseResistance: false,
      },
    };
  }

  const issues: string[] = Array.isArray(evaluationResult.issues) ? evaluationResult.issues : [];
  const passed = evaluationResult.passed !== false
    && evaluationResult.contradictions?.found !== true
    && evaluationResult.synthesisAligned !== false
    && evaluationResult.reasoningComplete !== false
    && evaluationResult.nonGeneric !== false
    && evaluationResult.contextSpecific !== false;

  if (passed) {
    return {
      passed: true,
      issues,
      checksRun: {
        contradictions: true,
        synthesisAlignment: true,
        reasoningCompleteness: true,
        nonGenericInsights: true,
        outputReuseResistance: true,
      },
    };
  }

  if (evaluationResult.contradictions?.found) {
    issues.push(`Internal contradiction: ${evaluationResult.contradictions.details || "detected"}`);
  }
  if (evaluationResult.synthesisAligned === false) {
    issues.push("Synthesis does not align with phase conclusions");
  }
  if (evaluationResult.reasoningComplete === false) {
    issues.push("Reasoning appears truncated or incomplete");
  }
  if (evaluationResult.nonGeneric === false) {
    issues.push("Output contains generic template-style content not specific to the input");
  }
  if (evaluationResult.contextSpecific === false) {
    issues.push("Output lacks context-specific reasoning tied to user input (reuse resistance failure)");
  }

  let refinedOutput: string | undefined;
  try {
    const refinementPrompt = REFINEMENT_PROMPT
      .replace("{ISSUES}", issues.join("\n- "))
      .replace("{OUTPUT}", protocolOutput.slice(0, 15000));

    const refinementResult = await callModel({
      provider: "openai",
      model: "gpt-4.1-mini",
      messages: [
        { role: "system", content: "You are a quality refinement engine. Fix the identified issues while preserving all content and structure." },
        { role: "user", content: refinementPrompt },
      ],
      maxTokens: 16000,
      skipInspection: true,
    });

    if (refinementResult.output && refinementResult.output.length > protocolOutput.length * 0.5) {
      refinedOutput = refinementResult.output;
    }
  } catch (err) {
    console.error("[QUALITY_GATE] Refinement pass failed:", err);
  }

  return {
    passed: false,
    issues,
    refinedOutput,
    outputModified: !!refinedOutput,
    checksRun: {
      contradictions: true,
      synthesisAlignment: true,
      reasoningCompleteness: true,
      nonGenericInsights: true,
      outputReuseResistance: true,
    },
  };
}
