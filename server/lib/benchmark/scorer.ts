import { computeObjectiveScores } from "../../objective-scoring";
import { runQualityJudge } from "./judge-prompts";

export interface CognitiveLayerMetrics {
  cognitiveModelingApplied: boolean;
  cognitiveTier: string | null;
  hypothesisCount: number;
  adversarialSurvived: boolean | null;
  overallCertaintyScore: number | null;
  certificationEligible: boolean | null;
  certificationBlockerCount: number;
  trustPenalty: number;
}

export interface BenchmarkScoreResult {
  scored: true;
  singlePassScore: number | null;
  pipelineScore: number | null;
  contradictionCountSingle: number;
  contradictionCountPipeline: number;
  citationCountSingle: number;
  citationCountPipeline: number;
  structuralScoreSingle: number;
  structuralScorePipeline: number;
  clarityScoreSingle: number;
  clarityScorePipeline: number;
  findingSpecificitySingle: number;
  findingSpecificityPipeline: number;
  verdict: string;
  cognitiveMetrics?: CognitiveLayerMetrics;
  /**
   * Confidence Expression metric (1–5) from the quality judge.
   * Measures how well the output calibrates uncertainty to the complexity
   * and available evidence for the input. null if quality judge not run.
   */
  confidenceExpressionScore: number | null;
  /** Full quality judge result for the pipeline output */
  qualityJudge: {
    reasoningSoundness: number;
    practicalHelpfulness: number;
    decisionClarity: number;
    emotionalAppropriateness: number;
    confidenceExpression: number;
    compositeQualityScore: number;
    justifications: Record<string, string>;
    parseSucceeded: boolean;
  } | null;
}

export interface BenchmarkScoreFailure {
  scored: false;
  error: string;
}

export type BenchmarkScoreOutcome = BenchmarkScoreResult | BenchmarkScoreFailure;

function countContradictionIndicators(text: string): number {
  const patterns = [
    /however/gi, /on the other hand/gi, /conversely/gi, /in contrast/gi,
    /nevertheless/gi, /contradicts?/gi, /inconsisten/gi, /despite/gi,
    /but\s+(?:also|this|that|it|the)/gi,
  ];
  let count = 0;
  for (const p of patterns) {
    const matches = text.match(p);
    if (matches) count += matches.length;
  }
  return count;
}

function countCitations(text: string): number {
  const patterns = [
    /\[\d+\]/g,
    /(?:according to|cited by|per|as noted by|research (?:shows|indicates|suggests|demonstrates))/gi,
    /(?:studies? (?:show|indicate|suggest|demonstrate|find|found))/gi,
    /(?:evidence (?:shows|suggests|indicates))/gi,
    /(?:source:|reference:|cf\.|see also)/gi,
  ];
  let count = 0;
  for (const p of patterns) {
    const matches = text.match(p);
    if (matches) count += matches.length;
  }
  return count;
}

function measureStructuralCompleteness(text: string): number {
  let score = 0;
  const hasHeaders = /^#{1,4}\s/m.test(text) || /^[A-Z][A-Z\s]{2,}:/m.test(text) || /^\*\*[^*]+\*\*/m.test(text);
  if (hasHeaders) score += 25;

  const hasBullets = /^[-•*]\s/m.test(text) || /^\d+\.\s/m.test(text);
  if (hasBullets) score += 20;

  const hasConclusion = /(?:conclusion|summary|in summary|to summarize|final|recommendation|verdict)/i.test(text);
  if (hasConclusion) score += 20;

  const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim().length > 50);
  if (paragraphs.length >= 3) score += 15;
  if (paragraphs.length >= 5) score += 10;

  const wordCount = text.split(/\s+/).length;
  if (wordCount >= 200) score += 5;
  if (wordCount >= 500) score += 5;

  return Math.min(100, score);
}

function measureFindingSpecificity(text: string): number {
  let score = 0;
  const hasNumbers = /\d+%|\$[\d,]+|\d+\.\d+/g.test(text);
  if (hasNumbers) score += 20;

  const hasConditionals = /(?:if\s.+then|when\s.+(?:should|would|could)|assuming|given that|provided that)/gi.test(text);
  if (hasConditionals) score += 15;

  const hasExamples = /(?:for example|for instance|such as|e\.g\.|specifically|in particular)/gi.test(text);
  if (hasExamples) score += 15;

  const hasTradeoffs = /(?:trade-?off|pro(?:s)? and con(?:s)?|advantage.+disadvantage|benefit.+risk|upside.+downside)/gi.test(text);
  if (hasTradeoffs) score += 15;

  const hasActionable = /(?:step \d|first,|second,|third,|should|recommend|consider|action item|next step)/gi.test(text);
  if (hasActionable) score += 15;

  const hasFramework = /(?:framework|model|matrix|dimension|criterion|factor|variable|parameter)/gi.test(text);
  if (hasFramework) score += 10;

  const hasTimeline = /(?:short.term|long.term|immediate|within \d|timeline|phase \d|stage \d)/gi.test(text);
  if (hasTimeline) score += 10;

  return Math.min(100, score);
}

export function extractCognitiveMetrics(adaptiveIntelligence: Record<string, unknown> | null): CognitiveLayerMetrics {
  if (!adaptiveIntelligence) {
    return { cognitiveModelingApplied: false, cognitiveTier: null, hypothesisCount: 0, adversarialSurvived: null, overallCertaintyScore: null, certificationEligible: null, certificationBlockerCount: 0, trustPenalty: 0 };
  }

  const cogResult = adaptiveIntelligence.cognitiveModelingResult as Record<string, unknown> | undefined;
  const trustAssessment = adaptiveIntelligence.cognitiveTrustAssessment as Record<string, unknown> | undefined;

  if (!cogResult || cogResult.cognitiveTier === "bypass") {
    return { cognitiveModelingApplied: false, cognitiveTier: (cogResult?.cognitiveTier as string) || null, hypothesisCount: 0, adversarialSurvived: null, overallCertaintyScore: null, certificationEligible: null, certificationBlockerCount: 0, trustPenalty: 0 };
  }

  const hypotheses = cogResult.hypotheses as { hypotheses?: unknown[] } | null;
  const adversarial = cogResult.adversarialChallenge as { survivesChallenge?: boolean } | null;
  const uncertaintyMap = cogResult.uncertaintyMap as { overallCertaintyScore?: number; certificationEligible?: boolean; certificationBlockers?: string[] } | null;

  return {
    cognitiveModelingApplied: true,
    cognitiveTier: (cogResult.cognitiveTier as string) || null,
    hypothesisCount: Array.isArray(hypotheses?.hypotheses) ? hypotheses!.hypotheses.length : 0,
    adversarialSurvived: adversarial?.survivesChallenge ?? null,
    overallCertaintyScore: uncertaintyMap?.overallCertaintyScore ?? null,
    certificationEligible: uncertaintyMap?.certificationEligible ?? null,
    certificationBlockerCount: uncertaintyMap?.certificationBlockers?.length ?? 0,
    trustPenalty: (trustAssessment?.trustPenalty as number) ?? 0,
  };
}

export async function scoreBenchmark(
  input: string,
  singlePassOutput: string,
  pipelineOutput: string,
  adaptiveIntelligence?: Record<string, unknown> | null,
): Promise<BenchmarkScoreOutcome> {
  try {
    const [objectiveResult, qualityJudgeResult] = await Promise.all([
      computeObjectiveScores(input, singlePassOutput, pipelineOutput),
      pipelineOutput.length > 0
        ? runQualityJudge({ prompt: input, output: pipelineOutput })
        : Promise.resolve(null),
    ]);

    const cogMetrics = adaptiveIntelligence
      ? extractCognitiveMetrics(adaptiveIntelligence)
      : undefined;

    return {
      scored: true,
      singlePassScore: objectiveResult.baseline.composite,
      pipelineScore: objectiveResult.protocol.composite,
      contradictionCountSingle: countContradictionIndicators(singlePassOutput),
      contradictionCountPipeline: countContradictionIndicators(pipelineOutput),
      citationCountSingle: countCitations(singlePassOutput),
      citationCountPipeline: countCitations(pipelineOutput),
      structuralScoreSingle: measureStructuralCompleteness(singlePassOutput),
      structuralScorePipeline: measureStructuralCompleteness(pipelineOutput),
      clarityScoreSingle: objectiveResult.baseline.outcome.clarity,
      clarityScorePipeline: objectiveResult.protocol.outcome.clarity,
      findingSpecificitySingle: measureFindingSpecificity(singlePassOutput),
      findingSpecificityPipeline: measureFindingSpecificity(pipelineOutput),
      verdict: objectiveResult.verdict,
      cognitiveMetrics: cogMetrics,
      confidenceExpressionScore: qualityJudgeResult?.confidenceExpression ?? null,
      qualityJudge: qualityJudgeResult,
    };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error("[BENCHMARK SCORER] Scoring failed:", errorMessage);
    return {
      scored: false,
      error: errorMessage,
    };
  }
}
