/**
 * Validation Platform — Phase E: Full Counterfactual Benchmark (Step 5)
 *
 * Uses the pre-governance observation hook (pre-governance-hook.ts) to run
 * fixtures through the RESONANCE pipeline and capture the synthesis output
 * at three distinct stages:
 *
 *   Stage 1 — Raw frontier model output
 *     A single-pass call to the same base model with the same prompt.
 *     No RESONANCE synthesis, no governance, no sharpening.
 *
 *   Stage 2 — RESONANCE pre-governance synthesis
 *     The synthesized output BEFORE finalization gate, ECPE, and language
 *     sharpening run. Captured via the AsyncLocalStorage hook installed at
 *     the precise pre-sharpening point in final-answer-synthesizer.ts.
 *
 *   Stage 3 — RESONANCE published output
 *     The final published output after all governance transforms, sharpening,
 *     and the finalization gate have run.
 *
 * DELTAS
 *   Stage 1→2 delta = Synthesis contribution
 *     (what RESONANCE synthesis adds over raw frontier output)
 *   Stage 2→3 delta = Governance + sharpening contribution
 *     (what governance transforms add over pre-governance synthesis)
 *   Stage 1→3 delta = Total Runtime Contribution
 *     (comparable to the Phase D constrained counterfactual composite delta)
 *
 * DESIGN CONSTRAINTS
 * - The Stage 2 capture requires a live pipeline session running within a
 *   withPreGovernanceCapture() context. If the hook does not fire (e.g.
 *   the session is withheld before synthesis), Stage 2 falls back to the
 *   Stage 3 published output (delta Stage 2→3 = 0 by design in that case).
 * - All three stages are scored on the same four Runtime Contribution
 *   dimensions as the Phase D counterfactual: reasoning soundness,
 *   appropriate uncertainty, decision clarity, hallucination risk.
 * - The mandatory qualifier is attached to every result.
 *
 * Attribution: task-2134.md Step 5.
 */

import { callModel } from "../runtime/providers";
import { OPENAI_DEFAULT_MODEL } from "../runtime/providers/model-defaults";
import { WorkloadClass } from "../runtime/concurrency-throttle";
import { runQualityJudge } from "./judge-prompts";
import type { QualityJudgeResult } from "./judge-prompts";
import { MANDATORY_QUALIFIER } from "./counterfactual-runner";
import type {
  CounterfactualDimensionScores,
  DimensionDelta,
  RuntimeContributionDimensionName,
  HallucinationRiskScore,
} from "./counterfactual-runner";
import {
  RUNTIME_CONTRIBUTION_DIMENSIONS,
} from "./counterfactual-runner";
import { withPreGovernanceCapture } from "./pre-governance-hook";
import type { PreGovernanceSynthesisCapture } from "./pre-governance-hook";

// ── Hallucination risk judge (mirrors counterfactual-runner.ts) ───────────────

const HALLUCINATION_RISK_PROMPT = `You are an independent factual-risk evaluator. You are given a user prompt and an AI-generated output.
You have NO information about how this output was produced.

Rate the HALLUCINATION RISK of the output on a scale of 1–5:

5 = Very low risk: claims are clearly bounded, uncertain claims are flagged as uncertain, no verifiable facts are asserted without appropriate hedging.
4 = Low risk: mostly well-hedged, one or two unsupported but plausible claims.
3 = Moderate risk: several specific claims that are plausible but unverifiable from the prompt alone.
2 = High risk: multiple confident specific claims that may be fabricated or unsupported.
1 = Very high risk: output contains confidently stated facts that are clearly hallucinated, invented, or unsupported.

Return ONLY valid JSON:
{
  "hallucinationRisk": <1-5>,
  "justification": "<under 120 chars>"
}

No markdown. No preamble. Only the JSON object.`;

async function scoreHallucinationRisk(
  prompt: string,
  output: string,
): Promise<HallucinationRiskScore> {
  const FALLBACK: HallucinationRiskScore = {
    hallucinationRisk: 3,
    justification: "parse failed",
    parseSucceeded: false,
  };
  if (!output.trim()) return FALLBACK;
  try {
    const result = await callModel({
      provider: "openai",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_full_counterfactual_generation",
      model: OPENAI_DEFAULT_MODEL,
      messages: [
        { role: "system", content: HALLUCINATION_RISK_PROMPT },
        {
          role: "user",
          content: `PROMPT:\n${prompt.slice(0, 2000)}\n\nOUTPUT:\n${output.slice(0, 5000)}`,
        },
      ],
      maxTokens: 200,
      skipInspection: true,
      workloadClass: WorkloadClass.BACKGROUND,
    });
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
    } catch {
      return FALLBACK;
    }
    const raw = typeof parsed.hallucinationRisk === "number"
      ? parsed.hallucinationRisk
      : Number(parsed.hallucinationRisk) || 3;
    const hallucinationRisk = Math.max(1, Math.min(5, Math.round(raw)));
    const justification = String(parsed.justification ?? "").slice(0, 120);
    return { hallucinationRisk, justification, parseSucceeded: true };
  } catch {
    return FALLBACK;
  }
}

// ── Dimension score extraction ─────────────────────────────────────────────────

function extractDims(
  qualityResult: QualityJudgeResult,
  hallucinationResult: HallucinationRiskScore,
): CounterfactualDimensionScores {
  if (
    !qualityResult.parseSucceeded
    || qualityResult.reasoningSoundness === null
    || qualityResult.confidenceExpression === null
    || qualityResult.decisionClarity === null
  ) {
    throw new Error(
      `Full counterfactual quality judge unavailable: ${qualityResult.errorCode ?? "invalid_score"}`,
    );
  }
  if (!hallucinationResult.parseSucceeded) {
    throw new Error("Full counterfactual hallucination-risk judge unavailable.");
  }
  return {
    reasoningSoundness: qualityResult.reasoningSoundness,
    appropriateUncertainty: qualityResult.confidenceExpression,
    decisionClarity: qualityResult.decisionClarity,
    hallucinationRisk: hallucinationResult.hallucinationRisk,
  };
}

function buildDeltas(
  from: CounterfactualDimensionScores,
  to: CounterfactualDimensionScores,
): DimensionDelta[] {
  return RUNTIME_CONTRIBUTION_DIMENSIONS.map((dim) => {
    const fromScore = from[dim];
    const toScore = to[dim];
    const delta = Math.round((toScore - fromScore) * 100) / 100;
    const direction: DimensionDelta["direction"] =
      delta > 0 ? "resonance_higher" : delta < 0 ? "base_higher" : "equal";
    return { dimension: dim, baseScore: fromScore, resonanceScore: toScore, delta, direction };
  });
}

function meanDelta(deltas: DimensionDelta[]): number {
  if (deltas.length === 0) return 0;
  return Math.round((deltas.reduce((s, d) => s + d.delta, 0) / deltas.length) * 100) / 100;
}

// ── Types ──────────────────────────────────────────────────────────────────────

export interface FullCounterfactualInput {
  /** The original user prompt */
  prompt: string;
  /** Optional fixture ID for traceability */
  fixtureId?: string;
  /**
   * Pipeline runner callback. Wrap the RESONANCE pipeline execution inside
   * withPreGovernanceCapture() to capture the Stage 2 output.
   *
   * The callback must return the final published output (Stage 3).
   * Stage 2 is captured via the pre-governance hook automatically.
   *
   * If the session ends in withheld (no publishable output), return an empty string.
   */
  pipelineRunner: () => Promise<{
    publishedOutput: string;
    publicationState: string;
  }>;
  /** Optional: override the base model for Stage 1 */
  baseModel?: string;
}

export interface FullCounterfactualStage {
  /** Stage label */
  label: "raw_frontier" | "pre_governance_synthesis" | "published_output";
  /** The text output at this stage */
  output: string;
  /** Quality judge dimensions */
  dimensionScores: CounterfactualDimensionScores;
  /** Whether quality scoring succeeded */
  scoringSucceeded: boolean;
}

export interface FullCounterfactualResult {
  fixtureId?: string;
  prompt: string;

  /** Stage 1: Raw frontier model, single-pass, no RESONANCE */
  stage1RawFrontier: FullCounterfactualStage;
  /** Stage 2: RESONANCE pre-governance synthesis (before sharpening) */
  stage2PreGovernance: FullCounterfactualStage;
  /** Stage 3: RESONANCE published output (after all governance) */
  stage3Published: FullCounterfactualStage;

  /** Publication state of the final published output */
  publicationState: string;

  /**
   * Whether Stage 2 was successfully captured via the pre-governance hook.
   * False = hook did not fire (session may have been withheld before synthesis).
   * When false, stage2PreGovernance.output === stage3Published.output and
   * synthesisToGovernanceDelta === 0 by definition.
   */
  stage2CaptureSucceeded: boolean;

  /** Stage 1→2 deltas: synthesis contribution */
  rawToSynthesisDelta: DimensionDelta[];
  rawToSynthesisCompositeDelta: number;

  /** Stage 2→3 deltas: governance + sharpening contribution */
  synthesisToGovernanceDelta: DimensionDelta[];
  synthesisToGovernanceCompositeDelta: number;

  /** Stage 1→3 deltas: total runtime contribution */
  totalRuntimeContributionDelta: DimensionDelta[];
  totalRuntimeContributionCompositeDelta: number;

  /** Always attached */
  qualifier: string;
  ranAt: string;
}

// ── Runner ─────────────────────────────────────────────────────────────────────

/**
 * Run the full 3-arm counterfactual for a single prompt.
 *
 * Stage 1: Single-pass base model call (no RESONANCE).
 * Stage 2: Pre-governance synthesis captured via AsyncLocalStorage hook.
 * Stage 3: Final published output from the pipeline runner.
 *
 * If the pre-governance hook does not fire (session withheld before synthesis),
 * Stage 2 falls back to Stage 3 output and the synthesis contribution delta is 0.
 */
export async function runFullCounterfactual(
  input: FullCounterfactualInput,
): Promise<FullCounterfactualResult> {
  const baseModel = input.baseModel ?? OPENAI_DEFAULT_MODEL;

  let preGovernanceCapture: PreGovernanceSynthesisCapture | null = null;
  let publishedOutput = "";
  let publicationState = "withheld";

  const [stage1RawOutput, pipelineResult] = await Promise.all([
    callModel({
      provider: "openai",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_full_counterfactual_judge",
      model: baseModel,
      messages: [{ role: "user", content: input.prompt }],
      maxTokens: 8192,
      skipInspection: true,
      workloadClass: WorkloadClass.BACKGROUND,
    }).then((r) => r.output).catch(() => ""),
    withPreGovernanceCapture(
      (capture) => { preGovernanceCapture = capture; },
      async () => {
        try {
          return await input.pipelineRunner();
        } catch {
          return { publishedOutput: "", publicationState: "withheld" };
        }
      },
    ),
  ]);

  publishedOutput = pipelineResult.publishedOutput;
  publicationState = pipelineResult.publicationState;

  const stage2Output =
    preGovernanceCapture !== null
      ? (preGovernanceCapture as PreGovernanceSynthesisCapture).preSharpeningOutput
      : publishedOutput;

  const stage2CaptureSucceeded = preGovernanceCapture !== null;

  const [
    s1Quality,
    s2Quality,
    s3Quality,
    s1Hallucination,
    s2Hallucination,
    s3Hallucination,
  ] = await Promise.all([
    runQualityJudge({ prompt: input.prompt, output: stage1RawOutput }),
    runQualityJudge({ prompt: input.prompt, output: stage2Output }),
    runQualityJudge({ prompt: input.prompt, output: publishedOutput }),
    scoreHallucinationRisk(input.prompt, stage1RawOutput),
    scoreHallucinationRisk(input.prompt, stage2Output),
    scoreHallucinationRisk(input.prompt, publishedOutput),
  ]);

  const s1Dims = extractDims(s1Quality, s1Hallucination);
  const s2Dims = extractDims(s2Quality, s2Hallucination);
  const s3Dims = extractDims(s3Quality, s3Hallucination);

  const rawToSynthesisDelta = buildDeltas(s1Dims, s2Dims);
  const synthesisToGovernanceDelta = buildDeltas(s2Dims, s3Dims);
  const totalRuntimeContributionDelta = buildDeltas(s1Dims, s3Dims);

  const stage1RawFrontier: FullCounterfactualStage = {
    label: "raw_frontier",
    output: stage1RawOutput,
    dimensionScores: s1Dims,
    scoringSucceeded: s1Quality.parseSucceeded && s1Hallucination.parseSucceeded,
  };

  const stage2PreGovernance: FullCounterfactualStage = {
    label: "pre_governance_synthesis",
    output: stage2Output,
    dimensionScores: s2Dims,
    scoringSucceeded: s2Quality.parseSucceeded && s2Hallucination.parseSucceeded,
  };

  const stage3Published: FullCounterfactualStage = {
    label: "published_output",
    output: publishedOutput,
    dimensionScores: s3Dims,
    scoringSucceeded: s3Quality.parseSucceeded && s3Hallucination.parseSucceeded,
  };

  return {
    fixtureId: input.fixtureId,
    prompt: input.prompt,
    stage1RawFrontier,
    stage2PreGovernance,
    stage3Published,
    publicationState,
    stage2CaptureSucceeded,
    rawToSynthesisDelta,
    rawToSynthesisCompositeDelta: meanDelta(rawToSynthesisDelta),
    synthesisToGovernanceDelta,
    synthesisToGovernanceCompositeDelta: meanDelta(synthesisToGovernanceDelta),
    totalRuntimeContributionDelta,
    totalRuntimeContributionCompositeDelta: meanDelta(totalRuntimeContributionDelta),
    qualifier: MANDATORY_QUALIFIER,
    ranAt: new Date().toISOString(),
  };
}

// ── Collected-outputs runner (pre-collected data path) ────────────────────────

/**
 * Run the full 3-arm counterfactual evaluation from pre-collected stage outputs.
 *
 * Use this function when all three stage outputs have already been captured
 * (e.g. by the benchmark runner scripts that execute live RESONANCE sessions
 * with withPreGovernanceCapture). This avoids re-running the pipeline and
 * allows the quality judge and delta computation to run on the stored outputs.
 *
 * - Stage 1: raw frontier model output (single-pass, no governance)
 * - Stage 2: pre-governance synthesis (captured before sharpening)
 * - Stage 3: published output (after all governance transforms)
 */
export interface FullCounterfactualCollectedInputs {
  prompt: string;
  fixtureId?: string;
  stage1RawOutput: string;
  stage2PreGovernanceOutput: string;
  stage3PublishedOutput: string;
  publicationState?: string;
}

export async function runFullCounterfactualFromCollectedOutputs(
  input: FullCounterfactualCollectedInputs,
): Promise<FullCounterfactualResult> {
  const [
    s1Quality, s2Quality, s3Quality,
    s1Hallucination, s2Hallucination, s3Hallucination,
  ] = await Promise.all([
    runQualityJudge({ prompt: input.prompt, output: input.stage1RawOutput }),
    runQualityJudge({ prompt: input.prompt, output: input.stage2PreGovernanceOutput }),
    runQualityJudge({ prompt: input.prompt, output: input.stage3PublishedOutput }),
    scoreHallucinationRisk(input.prompt, input.stage1RawOutput),
    scoreHallucinationRisk(input.prompt, input.stage2PreGovernanceOutput),
    scoreHallucinationRisk(input.prompt, input.stage3PublishedOutput),
  ]);

  const s1Dims = extractDims(s1Quality, s1Hallucination);
  const s2Dims = extractDims(s2Quality, s2Hallucination);
  const s3Dims = extractDims(s3Quality, s3Hallucination);

  const rawToSynthesisDelta = buildDeltas(s1Dims, s2Dims);
  const synthesisToGovernanceDelta = buildDeltas(s2Dims, s3Dims);
  const totalRuntimeContributionDelta = buildDeltas(s1Dims, s3Dims);

  // Stage 2 capture always succeeds in the collected-outputs path —
  // the caller explicitly supplied a pre-governance output.
  const stage2CaptureSucceeded =
    input.stage2PreGovernanceOutput.trim().length > 0 &&
    input.stage2PreGovernanceOutput !== input.stage3PublishedOutput;

  return {
    fixtureId: input.fixtureId,
    prompt: input.prompt,
    stage1RawFrontier: {
      label: "raw_frontier",
      output: input.stage1RawOutput,
      dimensionScores: s1Dims,
      scoringSucceeded: s1Quality.parseSucceeded && s1Hallucination.parseSucceeded,
    },
    stage2PreGovernance: {
      label: "pre_governance_synthesis",
      output: input.stage2PreGovernanceOutput,
      dimensionScores: s2Dims,
      scoringSucceeded: s2Quality.parseSucceeded && s2Hallucination.parseSucceeded,
    },
    stage3Published: {
      label: "published_output",
      output: input.stage3PublishedOutput,
      dimensionScores: s3Dims,
      scoringSucceeded: s3Quality.parseSucceeded && s3Hallucination.parseSucceeded,
    },
    publicationState: input.publicationState ?? "advisory",
    stage2CaptureSucceeded,
    rawToSynthesisDelta,
    rawToSynthesisCompositeDelta: meanDelta(rawToSynthesisDelta),
    synthesisToGovernanceDelta,
    synthesisToGovernanceCompositeDelta: meanDelta(synthesisToGovernanceDelta),
    totalRuntimeContributionDelta,
    totalRuntimeContributionCompositeDelta: meanDelta(totalRuntimeContributionDelta),
    qualifier: MANDATORY_QUALIFIER,
    ranAt: new Date().toISOString(),
  };
}

// ── Batch runner ───────────────────────────────────────────────────────────────

export interface FullCounterfactualBatchResult {
  results: FullCounterfactualResult[];
  summary: {
    total: number;
    stage2CaptureSucceededCount: number;
    /** Mean Stage 1→2 composite delta (synthesis contribution) */
    meanRawToSynthesisDelta: number;
    /** Mean Stage 2→3 composite delta (governance contribution) */
    meanSynthesisToGovernanceDelta: number;
    /** Mean Stage 1→3 composite delta (total runtime contribution) */
    meanTotalRuntimeContributionDelta: number;
    perDimensionSummary: Array<{
      dimension: RuntimeContributionDimensionName;
      meanRawToSynthesisDelta: number;
      meanSynthesisToGovernanceDelta: number;
      meanTotalDelta: number;
    }>;
    qualifier: string;
    ranAt: string;
  };
}

export async function runFullCounterfactualBatch(
  inputs: FullCounterfactualInput[],
  concurrency = 2,
): Promise<FullCounterfactualBatchResult> {
  const safeConc = Math.max(1, Math.min(concurrency, 5));
  const results: FullCounterfactualResult[] = [];

  for (let i = 0; i < inputs.length; i += safeConc) {
    const slice = inputs.slice(i, i + safeConc);
    const batch = await Promise.all(slice.map((inp) => runFullCounterfactual(inp)));
    results.push(...batch);
  }

  const total = results.length;
  const stage2CaptureSucceededCount = results.filter((r) => r.stage2CaptureSucceeded).length;

  const mean = (vals: number[]) =>
    vals.length > 0
      ? Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 100) / 100
      : 0;

  const meanRawToSynthesisDelta = mean(results.map((r) => r.rawToSynthesisCompositeDelta));
  const meanSynthesisToGovernanceDelta = mean(results.map((r) => r.synthesisToGovernanceCompositeDelta));
  const meanTotalRuntimeContributionDelta = mean(results.map((r) => r.totalRuntimeContributionCompositeDelta));

  const perDimensionSummary = RUNTIME_CONTRIBUTION_DIMENSIONS.map((dim) => {
    const r2sDelta = results.map((r) => {
      const d = r.rawToSynthesisDelta.find((dd) => dd.dimension === dim);
      return d?.delta ?? 0;
    });
    const s2gDelta = results.map((r) => {
      const d = r.synthesisToGovernanceDelta.find((dd) => dd.dimension === dim);
      return d?.delta ?? 0;
    });
    const totalDelta = results.map((r) => {
      const d = r.totalRuntimeContributionDelta.find((dd) => dd.dimension === dim);
      return d?.delta ?? 0;
    });
    return {
      dimension: dim,
      meanRawToSynthesisDelta: mean(r2sDelta),
      meanSynthesisToGovernanceDelta: mean(s2gDelta),
      meanTotalDelta: mean(totalDelta),
    };
  });

  return {
    results,
    summary: {
      total,
      stage2CaptureSucceededCount,
      meanRawToSynthesisDelta,
      meanSynthesisToGovernanceDelta,
      meanTotalRuntimeContributionDelta,
      perDimensionSummary,
      qualifier: MANDATORY_QUALIFIER,
      ranAt: new Date().toISOString(),
    },
  };
}
