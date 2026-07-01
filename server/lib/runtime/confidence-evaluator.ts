import { callModel } from "./providers";
import { OPENAI_MINI_MODEL } from "./providers/model-defaults";

export type ConfidenceLevel = "Low" | "Medium" | "High";

export interface ConfidenceEvaluation {
  level: ConfidenceLevel;
  justification: string;
  uncertaintySection: string;
  assumptions: string[];
  unknowns: string[];
  failurePoints: string[];
  /**
   * Task #2228 (WS3): true only when `level` came from a completed evaluation of the
   * protocol output. False for the no-measurement fallback (`defaultResult`), so callers
   * can avoid turning an unmeasured "Medium" into a measured-looking numeric score.
   */
  measured: boolean;
}

const CONFIDENCE_PROMPT = `You are an analytical confidence evaluator. Given a protocol output and the original user input, evaluate the confidence level of the analysis and identify areas of uncertainty.

Rate the overall confidence as Low, Medium, or High based on:
- Ambiguity in the source material — if the user input is vague, incomplete, or lacks context, confidence MUST be reduced
- Missing data or gaps in evidence
- Internal contradictions or tensions in the input
- Strength of causal chains in the analysis
- Availability of corroborating evidence
- Whether the input provides enough information to draw reliable conclusions

CRITICAL: Do NOT default to High. Most inputs deserve Medium. Reserve High ONLY for inputs that are specific, well-defined, and produce analyses grounded in verifiable facts. Assign Low when the input is ambiguous, extremely short, contradictory, or missing essential context. Assign Medium for subjective, emotional, interpersonal, or philosophical inputs where reasonable people could disagree.

Return ONLY valid JSON:
{
  "level": "Low" | "Medium" | "High",
  "justification": "2-3 sentence explanation of why this confidence level was assigned",
  "assumptions": ["assumption 1", "assumption 2", ...],
  "unknowns": ["unknown 1", "unknown 2", ...],
  "failurePoints": ["potential failure point 1", "potential failure point 2", ...]
}

Rules:
- List 2-5 assumptions the analysis relies on
- List 2-5 unknowns that could change the conclusions
- List 2-5 potential failure points where the analysis might be wrong
- Keep each item under 100 characters
- Be honest and specific, not generic`;

export async function evaluateConfidence(
  protocolOutput: string,
  userInput: string,
): Promise<ConfidenceEvaluation> {
  const fallbackUncertainty = [
    "WHERE THIS ANALYSIS MAY BE WRONG",
    "",
    "Assumptions:",
    "- The source material provided is complete and representative",
    "- Input context has been interpreted correctly",
    "",
    "Unknowns:",
    "- Whether external factors not captured in the input affect conclusions",
    "- The completeness of the information used for analysis",
    "",
    "Potential Failure Points:",
    "- Conclusions may not generalize beyond the stated context",
    "- Automated confidence evaluation was unable to complete detailed assessment",
  ].join("\n");

  const defaultResult: ConfidenceEvaluation = {
    level: "Medium",
    justification: "Confidence evaluation could not be completed — defaulting to Medium with standard uncertainty disclosures.",
    uncertaintySection: fallbackUncertainty,
    assumptions: ["The source material provided is complete and representative", "Input context has been interpreted correctly"],
    unknowns: ["Whether external factors not captured in the input affect conclusions", "The completeness of the information used for analysis"],
    failurePoints: ["Conclusions may not generalize beyond the stated context", "Automated confidence evaluation was unable to complete detailed assessment"],
    measured: false,
  };

  if (!protocolOutput || protocolOutput.length < 10) {
    return defaultResult;
  }

  try {
    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        { role: "system", content: CONFIDENCE_PROMPT },
        {
          role: "user",
          content: `USER INPUT:\n${userInput.slice(0, 2000)}\n\nPROTOCOL OUTPUT:\n${protocolOutput.slice(0, 10000)}`,
        },
      ],
      maxTokens: 1200,
      skipInspection: true,
    });

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim()) as Record<string, unknown>;
    } catch (e) {
      console.warn("[confidence-evaluator] JSON parse failed:", e);
      return defaultResult;
    }

    // Task #2228 (WS3): a completed call is only a real measurement when the model
    // returned one of the three valid levels. Missing/invalid `level` (e.g. `{}` or
    // `{ "level": "Certain" }`) must NOT coerce to a measured-looking "Medium" — that
    // is a fabricated 55. Treat it as unmeasured so the caller fails toward caution.
    const rawLevel = parsed.level;
    if (rawLevel !== "Low" && rawLevel !== "Medium" && rawLevel !== "High") {
      console.warn("[confidence-evaluator] missing/invalid level in parsed result — treating as unmeasured:", rawLevel);
      return defaultResult;
    }
    const level: ConfidenceLevel = rawLevel;

    const assumptions = Array.isArray(parsed.assumptions)
      ? parsed.assumptions.filter((a) => typeof a === "string").slice(0, 5) as string[]
      : [];
    const unknowns = Array.isArray(parsed.unknowns)
      ? parsed.unknowns.filter((u) => typeof u === "string").slice(0, 5) as string[]
      : [];
    const failurePoints = Array.isArray(parsed.failurePoints)
      ? parsed.failurePoints.filter((f) => typeof f === "string").slice(0, 5) as string[]
      : [];

    const uncertaintyLines: string[] = [
      "WHERE THIS ANALYSIS MAY BE WRONG",
      "",
      "Assumptions:",
      ...assumptions.map((a: string) => `- ${a}`),
      "",
      "Unknowns:",
      ...unknowns.map((u: string) => `- ${u}`),
      "",
      "Potential Failure Points:",
      ...failurePoints.map((f: string) => `- ${f}`),
    ];

    return {
      level,
      justification: typeof parsed.justification === "string" ? parsed.justification : "",
      uncertaintySection: uncertaintyLines.join("\n"),
      assumptions,
      unknowns,
      failurePoints,
      measured: true,
    };
  } catch (err) {
    console.error("[CONFIDENCE] Evaluation failed:", err);
    return defaultResult;
  }
}

export function buildConfidenceHeader(evaluation: ConfidenceEvaluation): string {
  const lines: string[] = [
    "CONFIDENCE LEVEL: " + evaluation.level.toUpperCase(),
    evaluation.justification,
    "",
    evaluation.uncertaintySection,
    "",
    "---",
    "",
  ];
  return lines.join("\n");
}
