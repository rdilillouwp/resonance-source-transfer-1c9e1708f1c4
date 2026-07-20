import { computeObjectiveScores } from "../../objective-scoring";
import { runQualityJudge, type QualityJudgeResult } from "./judge-prompts";
import type {
  BenchmarkContentQualityResultData,
  BenchmarkContentQualityVerdict,
} from "@shared/schema";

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
  /** Existing objective outcome/process verdict; retained for API compatibility. */
  verdict: string;
  /** Explicit alias which prevents consumers confusing process with content quality. */
  objectiveVerdict: string;
  cognitiveMetrics?: CognitiveLayerMetrics;
  /**
   * Confidence Expression metric (1–5) from the quality judge.
   * Measures how well the output calibrates uncertainty to the complexity
   * and available evidence for the input. null if the quality judge is unavailable.
   */
  confidenceExpressionScore: number | null;
  /** Full quality judge result for the pipeline output (legacy alias). */
  qualityJudge: QualityJudgeResult;
  /** Independent blind judge results for both sides of the comparison. */
  baselineQualityJudge: QualityJudgeResult;
  pipelineQualityJudge: QualityJudgeResult;
  confidenceExpressionScoreBaseline: number | null;
  confidenceExpressionScorePipeline: number | null;
  /** First-class content-quality comparison, separate from objective process scoring. */
  contentQuality: BenchmarkContentQualityResultData;
}

export interface BenchmarkScoreFailure {
  scored: false;
  error: string;
}

export type BenchmarkScoreOutcome = BenchmarkScoreResult | BenchmarkScoreFailure;

export const CONTENT_QUALITY_TIE_MARGIN = 0.2;

function hasUsableQualityScore(result: QualityJudgeResult): boolean {
  if (result.parseSucceeded !== true) return false;
  const values = [
    result.reasoningSoundness,
    result.practicalHelpfulness,
    result.decisionClarity,
    result.emotionalAppropriateness,
    result.confidenceExpression,
    result.compositeQualityScore,
  ];
  return values.every(value =>
    typeof value === "number"
    && Number.isFinite(value)
    && value >= 1
    && value <= 5,
  );
}

/**
 * Compare two independently-scored, role-blind content evaluations. Judge
 * failures make the content verdict inconclusive; they never become neutral 3s.
 */
export function compareContentQualityResults(
  baseline: QualityJudgeResult,
  pipeline: QualityJudgeResult,
): BenchmarkContentQualityResultData {
  const baselineUsable = hasUsableQualityScore(baseline);
  const pipelineUsable = hasUsableQualityScore(pipeline);
  const baselineScore = baselineUsable ? baseline.compositeQualityScore : null;
  const pipelineScore = pipelineUsable ? pipeline.compositeQualityScore : null;

  if (!baselineUsable || !pipelineUsable || baselineScore === null || pipelineScore === null) {
    const inconclusiveReason = !baselineUsable && !pipelineUsable
      ? "both_quality_judges_unavailable"
      : !baselineUsable
        ? "baseline_quality_judge_unavailable"
        : "pipeline_quality_judge_unavailable";
    return {
      baseline,
      pipeline,
      baselineScore,
      pipelineScore,
      margin: null,
      verdict: "INCONCLUSIVE",
      comparable: false,
      inconclusiveReason,
      tieMargin: CONTENT_QUALITY_TIE_MARGIN,
    };
  }

  const margin = Math.round((pipelineScore - baselineScore) * 100) / 100;
  let verdict: BenchmarkContentQualityVerdict = "TRUE_TIE";
  if (margin > CONTENT_QUALITY_TIE_MARGIN) verdict = "PROTOCOL_WIN";
  else if (margin < -CONTENT_QUALITY_TIE_MARGIN) verdict = "BASELINE_WIN";

  return {
    baseline,
    pipeline,
    baselineScore,
    pipelineScore,
    margin,
    verdict,
    comparable: true,
    inconclusiveReason: null,
    tieMargin: CONTENT_QUALITY_TIE_MARGIN,
  };
}

/**
 * Single persistence mapping used by both one-off and batch routes, preventing
 * either route from silently dropping judge scores, parse state, or provenance.
 */
export function buildContentQualityPersistenceFields(
  result: BenchmarkContentQualityResultData,
) {
  return {
    contentQualityResult: result,
    contentQualityScoreBaseline: result.baselineScore,
    contentQualityScorePipeline: result.pipelineScore,
    contentQualityMargin: result.margin,
    contentQualityVerdict: result.verdict,
    contentQualityParseSucceededBaseline: result.baseline.parseSucceeded,
    contentQualityParseSucceededPipeline: result.pipeline.parseSucceeded,
    practicalHelpfulnessScoreBaseline:
      result.baseline.parseSucceeded ? result.baseline.practicalHelpfulness : null,
    practicalHelpfulnessScorePipeline:
      result.pipeline.parseSucceeded ? result.pipeline.practicalHelpfulness : null,
    confidenceExpressionScoreBaseline:
      result.baseline.parseSucceeded ? result.baseline.confidenceExpression : null,
    confidenceExpressionScorePipeline:
      result.pipeline.parseSucceeded ? result.pipeline.confidenceExpression : null,
  };
}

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
  dependencies: {
    computeObjectiveScores?: typeof computeObjectiveScores;
    runQualityJudge?: typeof runQualityJudge;
  } = {},
): Promise<BenchmarkScoreOutcome> {
  try {
    const objectiveScorer = dependencies.computeObjectiveScores ?? computeObjectiveScores;
    const qualityJudge = dependencies.runQualityJudge ?? runQualityJudge;
    const [objectiveResult, baselineQualityJudge, pipelineQualityJudge] = await Promise.all([
      objectiveScorer(input, singlePassOutput, pipelineOutput),
      qualityJudge({
        prompt: input,
        output: singlePassOutput,
        candidateRoleForProvenance: "baseline",
      }),
      qualityJudge({
        prompt: input,
        output: pipelineOutput,
        candidateRoleForProvenance: "pipeline",
      }),
    ]);
    const contentQuality = compareContentQualityResults(
      baselineQualityJudge,
      pipelineQualityJudge,
    );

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
      objectiveVerdict: objectiveResult.verdict,
      cognitiveMetrics: cogMetrics,
      confidenceExpressionScore:
        pipelineQualityJudge.parseSucceeded ? pipelineQualityJudge.confidenceExpression : null,
      qualityJudge: pipelineQualityJudge,
      baselineQualityJudge,
      pipelineQualityJudge,
      confidenceExpressionScoreBaseline:
        baselineQualityJudge.parseSucceeded ? baselineQualityJudge.confidenceExpression : null,
      confidenceExpressionScorePipeline:
        pipelineQualityJudge.parseSucceeded ? pipelineQualityJudge.confidenceExpression : null,
      contentQuality,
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
