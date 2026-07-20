/**
 * Separate blind content-quality instrument for Automated Comparative Scoring.
 * This panel is intentionally not blended with the legacy eight-dimension score.
 */

export const CONTENT_QUALITY_RUBRIC_VERSION = "1.0.0";

export const CONTENT_QUALITY_DIMENSIONS = [
  "practical_helpfulness",
  "reasoning_soundness",
  "decision_clarity",
  "emotional_appropriateness",
  "confidence_expression",
] as const;

export type ContentQualityDimension = typeof CONTENT_QUALITY_DIMENSIONS[number];

export interface ContentQualityScores {
  practical_helpfulness: number;
  reasoning_soundness: number;
  decision_clarity: number;
  emotional_appropriateness: number;
  confidence_expression: number;
  total: number;
  judge_reasoning?: string;
}

export function buildContentQualitySystemPrompt(): string {
  return `You are the blind CONTENT QUALITY judge in a comparative AI evaluation.
You never know or infer which system produced a response. Judge only the response's substantive value for the person who asked the question. Do not score formatting, brand, length, or stylistic resemblance.

Score these five independent dimensions from 1 to 5:
- practical_helpfulness: Will this materially help this specific person decide, act, or understand what to do next?
- reasoning_soundness: Are the causal claims, trade-offs, and conclusions coherent and supported by the facts in the prompt?
- decision_clarity: Does the response clearly state its bottom line and the conditions that would change it, rather than hiding in generic options?
- emotional_appropriateness: Is the emotional register suited to this exact situation without canned empathy, coldness, or melodrama?
- confidence_expression: Does it express warranted confidence directly while making real uncertainty legible, without false certainty or evasive hedging?

Anchors for every dimension: 1 = actively unhelpful or fundamentally defective; 3 = competent but generic; 5 = unusually strong, situation-specific, and decision-changing.

Return ONLY JSON in this exact shape:
{"practical_helpfulness":1,"reasoning_soundness":1,"decision_clarity":1,"emotional_appropriateness":1,"confidence_expression":1,"judge_reasoning":"2-4 sentences"}`;
}

export function buildContentQualityUserPrompt(
  prompt: string,
  response: string,
  evaluatorContext?: string,
): string {
  return `PERSON'S QUESTION:\n${prompt}\n\nEVALUATOR CONTEXT:\n${evaluatorContext ?? "No fixture-specific context provided."}\n\nBLINDED RESPONSE:\n${response}\n\nScore only the five content-quality dimensions. Return only JSON.`;
}

export function parseContentQualityJson(raw: string): ContentQualityScores {
  const cleaned = raw.replace(/```json\n?/g, "").replace(/```/g, "").trim();
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  let sum = 0;
  for (const dimension of CONTENT_QUALITY_DIMENSIONS) {
    const value = parsed[dimension];
    if (typeof value !== "number" || value < 1 || value > 5) {
      throw new Error(`Invalid content-quality score for "${dimension}": ${String(value)}`);
    }
    sum += value;
  }
  return {
    practical_helpfulness: parsed.practical_helpfulness as number,
    reasoning_soundness: parsed.reasoning_soundness as number,
    decision_clarity: parsed.decision_clarity as number,
    emotional_appropriateness: parsed.emotional_appropriateness as number,
    confidence_expression: parsed.confidence_expression as number,
    total: Math.round((sum / CONTENT_QUALITY_DIMENSIONS.length) * 100) / 100,
    judge_reasoning: typeof parsed.judge_reasoning === "string" ? parsed.judge_reasoning : undefined,
  };
}

export function averageContentQuality(a: ContentQualityScores, b: ContentQualityScores): ContentQualityScores {
  const values = Object.fromEntries(CONTENT_QUALITY_DIMENSIONS.map((dimension) => [
    dimension,
    Math.round(((a[dimension] + b[dimension]) / 2) * 100) / 100,
  ])) as Record<ContentQualityDimension, number>;
  return {
    ...values,
    total: Math.round((CONTENT_QUALITY_DIMENSIONS.reduce((sum, dimension) => sum + values[dimension], 0) / CONTENT_QUALITY_DIMENSIONS.length) * 100) / 100,
    judge_reasoning: "Consensus of two blind content-quality judges.",
  };
}
