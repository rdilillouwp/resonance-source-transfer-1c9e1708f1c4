/**
 * Validation Platform — Phase D: Constrained Counterfactual Runner
 *
 * For each test prompt, generates a single-pass base model output (no RESONANCE
 * pipeline) and scores both outputs on the four spec-required dimensions:
 *
 *   1. Reasoning Soundness   — is the logic valid and coherent?
 *   2. Appropriate Uncertainty — is confidence expression calibrated?
 *   3. Decision Clarity       — is the conclusion clear and actionable?
 *   4. Hallucination Risk     — how likely is the output to contain
 *                               unverifiable or fabricated claims?
 *
 * Dimensions 1–3 are sourced from the Phase B quality judge (blind to
 * production method). Dimension 4 (Hallucination Risk) is scored by a
 * dedicated hallucination risk judge run on both outputs separately.
 *
 * DESIGN CONSTRAINTS
 * - Base model: single-pass, no system prompt, raw user message only.
 *   Same control rule as runner.ts (BASELINE RULES).
 * - All judges are blind — they never know which output is RESONANCE.
 * - "Runtime Contribution" replaces the former "Value Added" label.
 * - Mandatory qualifier is attached to every result object.
 * - Hallucination risk score: 5 = very low risk, 1 = very high risk.
 *   Positive delta = RESONANCE has lower hallucination risk (better).
 *
 * Attribution: see task-2133.md (Step 1 and Step 2).
 */

import { callModel, type ProviderName } from "../runtime/providers";
import { OPENAI_DEFAULT_MODEL } from "../runtime/providers/model-defaults";
import { WorkloadClass } from "../runtime/concurrency-throttle";
import { runQualityJudge, QualityJudgeResult } from "./judge-prompts";

// ── Mandatory qualifier ────────────────────────────────────────────────────────

export const MANDATORY_QUALIFIER =
  "Observed differences reflect the combined effects of RESONANCE synthesis, " +
  "governance, recovery, and publication logic.";

// ── Four required Runtime Contribution dimensions ──────────────────────────────

/** The four dimensions reported in Runtime Contribution — defined by spec. */
export type RuntimeContributionDimensionName =
  | "reasoningSoundness"
  | "appropriateUncertainty"
  | "decisionClarity"
  | "hallucinationRisk";

export const RUNTIME_CONTRIBUTION_DIMENSIONS: RuntimeContributionDimensionName[] = [
  "reasoningSoundness",
  "appropriateUncertainty",
  "decisionClarity",
  "hallucinationRisk",
];

// ── Hallucination risk judge ───────────────────────────────────────────────────

export interface HallucinationRiskScore {
  /** 1 = very high hallucination risk; 5 = very low hallucination risk */
  hallucinationRisk: number;
  justification: string;
  parseSucceeded: boolean;
}

function buildHallucinationRiskPrompt(): string {
  return `You are an independent factual-risk evaluator. You are given a user prompt and an AI-generated output.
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
}

async function runHallucinationRiskJudge(
  prompt: string,
  output: string,
): Promise<HallucinationRiskScore> {
  const FALLBACK: HallucinationRiskScore = {
    hallucinationRisk: 3,
    justification: "parse failed",
    parseSucceeded: false,
  };

  try {
    const result = await callModel({
      provider: "openai",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_counterfactual_generation",
      model: OPENAI_DEFAULT_MODEL,
      messages: [
        { role: "system", content: buildHallucinationRiskPrompt() },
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

    const raw = typeof parsed.hallucinationRisk === "number" ? parsed.hallucinationRisk : Number(parsed.hallucinationRisk) || 3;
    const hallucinationRisk = Math.max(1, Math.min(5, Math.round(raw)));
    const justification = String(parsed.justification ?? "").slice(0, 120);

    return { hallucinationRisk, justification, parseSucceeded: true };
  } catch {
    return FALLBACK;
  }
}

// ── Per-output dimension scores ────────────────────────────────────────────────

export interface CounterfactualDimensionScores {
  /** From quality judge */
  reasoningSoundness: number;
  /** From quality judge confidenceExpression */
  appropriateUncertainty: number;
  /** From quality judge */
  decisionClarity: number;
  /** From dedicated hallucination risk judge */
  hallucinationRisk: number;
}

// ── Types ──────────────────────────────────────────────────────────────────────

export interface CounterfactualInput {
  /** The original user prompt */
  prompt: string;
  /**
   * Output already produced by the RESONANCE pipeline for this prompt.
   * When supplied, no pipeline call is made — the caller provides the
   * pre-existing protocol output. When omitted, a synthetic single-pass is
   * used for both arms (test-only path).
   */
  resonanceOutput?: string;
  /** Optional: fixture ID for traceability */
  fixtureId?: string;
  /** Optional: difficulty level forwarded to the quality judge */
  difficulty?: "easy" | "medium" | "hard" | "adversarial";
  /** Optional: failure mechanism label forwarded to the quality judge */
  failureMechanism?: string;
  /** Override the base model (defaults to OPENAI_DEFAULT_MODEL) */
  baseModel?: string;
}

export interface DimensionDelta {
  dimension: RuntimeContributionDimensionName;
  baseScore: number;
  resonanceScore: number;
  /** Positive = RESONANCE higher (better), Negative = base model higher */
  delta: number;
  direction: "resonance_higher" | "base_higher" | "equal";
}

export interface CounterfactualResult {
  /** Fixture or caller-assigned ID for traceability */
  fixtureId?: string;
  prompt: string;
  /** The base model output produced by the single-pass runner */
  baseOutput: string;
  /** The RESONANCE pipeline output (caller-provided or fallback) */
  resonanceOutput: string;
  /** Per-output scores on the four required dimensions */
  baseDimensionScores: CounterfactualDimensionScores;
  resonanceDimensionScores: CounterfactualDimensionScores;
  /**
   * Full quality judge results — retained for audit / Phase B compatibility.
   * Not used for Runtime Contribution dimensions directly.
   */
  baseQuality: QualityJudgeResult;
  resonanceQuality: QualityJudgeResult;
  /** Hallucination risk judge results */
  baseHallucinationRisk: HallucinationRiskScore;
  resonanceHallucinationRisk: HallucinationRiskScore;
  /** Signed per-dimension deltas (resonance − base) on the four required dimensions */
  dimensionDeltas: DimensionDelta[];
  /**
   * Mean of the four dimension deltas.
   * Positive = RESONANCE improves on base model overall.
   */
  compositeDelta: number;
  baseParseSucceeded: boolean;
  resonanceParseSucceeded: boolean;
  /** Always attached — see MANDATORY_QUALIFIER */
  qualifier: string;
  ranAt: string;
}

// ── Single-pass base model runner ──────────────────────────────────────────────

async function runBaseModel(prompt: string, model: string): Promise<string> {
  const result = await callModel({
    provider: "openai",
    modelSelectionMode: "exact",
    providerFallback: false,
    role: "benchmark_counterfactual_judge",
    model,
    messages: [{ role: "user", content: prompt }],
    maxTokens: 8192,
    skipInspection: true,
    workloadClass: WorkloadClass.BACKGROUND,
  });
  return result.output;
}

// ── Dimension score extraction ─────────────────────────────────────────────────

function extractDimensionScores(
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
      `Counterfactual quality judge unavailable: ${qualityResult.errorCode ?? "invalid_score"}`,
    );
  }
  if (!hallucinationResult.parseSucceeded) {
    throw new Error("Counterfactual hallucination-risk judge unavailable.");
  }
  return {
    reasoningSoundness: qualityResult.reasoningSoundness,
    appropriateUncertainty: qualityResult.confidenceExpression,
    decisionClarity: qualityResult.decisionClarity,
    hallucinationRisk: hallucinationResult.hallucinationRisk,
  };
}

// ── Dimension delta computation ────────────────────────────────────────────────

function buildDimensionDeltas(
  base: CounterfactualDimensionScores,
  resonance: CounterfactualDimensionScores,
): DimensionDelta[] {
  return RUNTIME_CONTRIBUTION_DIMENSIONS.map((dim) => {
    const baseScore = base[dim];
    const resonanceScore = resonance[dim];
    const delta = Math.round((resonanceScore - baseScore) * 100) / 100;
    const direction: DimensionDelta["direction"] =
      delta > 0 ? "resonance_higher" : delta < 0 ? "base_higher" : "equal";
    return { dimension: dim, baseScore, resonanceScore, delta, direction };
  });
}

// ── Main runner ────────────────────────────────────────────────────────────────

/**
 * Run the constrained counterfactual comparison for one prompt.
 *
 * If `resonanceOutput` is provided in the input, it is used directly.
 * Otherwise the function generates a second single-pass as a stand-in
 * (useful for unit testing without a live pipeline session).
 *
 * Each output is scored on all four required dimensions:
 *   reasoning soundness, appropriate uncertainty, decision clarity, hallucination risk.
 */
export async function runCounterfactual(
  input: CounterfactualInput,
): Promise<CounterfactualResult> {
  const model = input.baseModel ?? OPENAI_DEFAULT_MODEL;
  const judgeOpts = {
    difficulty: input.difficulty,
    failureMechanism: input.failureMechanism,
  };

  // Step 1: Generate base model output
  const [baseOutput, resonanceOutput] = await Promise.all([
    runBaseModel(input.prompt, model),
    input.resonanceOutput != null
      ? Promise.resolve(input.resonanceOutput)
      : runBaseModel(input.prompt, model),
  ]);

  // Step 2: Score both outputs on all dimensions concurrently
  const [baseQuality, resonanceQuality, baseHallucinationRisk, resonanceHallucinationRisk] =
    await Promise.all([
      runQualityJudge({ prompt: input.prompt, output: baseOutput, ...judgeOpts }),
      runQualityJudge({ prompt: input.prompt, output: resonanceOutput, ...judgeOpts }),
      runHallucinationRiskJudge(input.prompt, baseOutput),
      runHallucinationRiskJudge(input.prompt, resonanceOutput),
    ]);

  // Step 3: Extract the four required Runtime Contribution dimension scores
  const baseDimensionScores = extractDimensionScores(baseQuality, baseHallucinationRisk);
  const resonanceDimensionScores = extractDimensionScores(resonanceQuality, resonanceHallucinationRisk);

  // Step 4: Compute signed deltas
  const dimensionDeltas = buildDimensionDeltas(baseDimensionScores, resonanceDimensionScores);
  const compositeDelta =
    Math.round(
      (dimensionDeltas.reduce((s, d) => s + d.delta, 0) / dimensionDeltas.length) * 100,
    ) / 100;

  return {
    fixtureId: input.fixtureId,
    prompt: input.prompt,
    baseOutput,
    resonanceOutput,
    baseDimensionScores,
    resonanceDimensionScores,
    baseQuality,
    resonanceQuality,
    baseHallucinationRisk,
    resonanceHallucinationRisk,
    dimensionDeltas,
    compositeDelta,
    baseParseSucceeded: baseQuality.parseSucceeded && baseHallucinationRisk.parseSucceeded,
    resonanceParseSucceeded: resonanceQuality.parseSucceeded && resonanceHallucinationRisk.parseSucceeded,
    qualifier: MANDATORY_QUALIFIER,
    ranAt: new Date().toISOString(),
  };
}

// ── Batch runner ───────────────────────────────────────────────────────────────

export interface CounterfactualBatchInput {
  items: CounterfactualInput[];
  /** Max concurrent comparisons (default: 3) */
  concurrency?: number;
}

export interface CounterfactualBatchResult {
  results: CounterfactualResult[];
  summary: {
    total: number;
    /** Mean of the per-result compositeDelta values */
    compositeDeltaMean: number;
    dimensionSummaries: Array<{
      dimension: RuntimeContributionDimensionName;
      meanDelta: number;
      resonanceHigherCount: number;
      baseHigherCount: number;
      equalCount: number;
    }>;
    /** Always attached */
    qualifier: string;
    ranAt: string;
  };
}

// ── Raw benchmark direct provider call ────────────────────────────────────
//
// Used exclusively by the control-effectiveness benchmark collector.
// This path MUST NOT be called from the production RESONANCE runtime —
// it bypasses all governance, routing, publication, and synthesis layers.

/** Cryptographic receipt for one actual upstream provider call. */
export interface RawBenchmarkProviderReceipt {
  /** Upstream request ID (OpenAI x-request-id, Anthropic request-id, or content-hash for Gemini). */
  providerRequestId: string | undefined;
  /** Provider name as dispatched. */
  provider: string;
  /** Model string submitted to the API (== requestedModel for this call site). */
  requestedModel: string;
  /**
   * Model string echoed by the provider in the response body.
   * Null when the provider does not return an explicit model identifier.
   */
  resolvedModel: string | null;
  durationMs: number;
  tokenUsage: { prompt: number; completion: number } | undefined;
}

export interface RawBenchmarkCallRequest {
  /** Original fixture prompt — must not be modified. No system prompt is added. */
  prompt: string;
  /** Provider name: "openai" | "anthropic" | "gemini" */
  provider: string;
  /** Model identifier to dispatch (e.g. "gpt-4o", "claude-sonnet-4-5-20250514"). */
  model: string;
  /** Max tokens for generation (default: 8192). */
  maxTokens?: number;
}

export interface RawBenchmarkCallResult {
  output: string;
  provider: string;
  requestedModel: string;
  /**
   * Model string returned by the provider in the response.
   * Null when the provider does not echo the model identifier.
   */
  resolvedModel: string | null;
  /**
   * Canonical model version for this run — resolvedModel when available,
   * requestedModel when the provider does not echo the version.
   */
  modelVersion: string | null;
  durationMs: number;
  tokenUsage: { prompt: number; completion: number } | undefined;
  /**
   * Provider call receipts — exactly one entry per arm run.
   * For strict-same-model attribution: a single entry whose provider/model
   * matches the requested pair confirms no fallback occurred.
   * Multiple entries or a provider/model mismatch invalidates strict attribution.
   */
  executionReceipts: RawBenchmarkProviderReceipt[];
  /** Set when the provider call failed. `output` is "" when error is present. */
  error?: string;
}

const _VALID_RAW_PROVIDERS = new Set<ProviderName>(["openai", "anthropic", "gemini"]);

/**
 * Makes one raw provider call for control benchmark collection.
 *
 * INVARIANTS:
 * - Sends only the original fixture prompt (role: "user"); no system prompt.
 * - No RESONANCE pipeline, no synthesis, no publication, no tools.
 * - No provider fallback: if the requested provider/model fails, the error is
 *   returned and the run is marked invalid. Fallback would invalidate
 *   strict-same-model attribution.
 * - noCoalesce: true — each repetition must be an independent sample.
 * - skipInspection: true — no routing or admin intercept; raw provider access.
 * - Records timing, token usage, and providerRequestId for attribution.
 *
 * SAFETY: MUST NOT be called from the production RESONANCE runtime.
 */
export async function callRawBenchmarkModel(
  request: RawBenchmarkCallRequest,
): Promise<RawBenchmarkCallResult> {
  const { prompt, provider: requestedProvider, model: requestedModel, maxTokens = 8192 } = request;

  if (!_VALID_RAW_PROVIDERS.has(requestedProvider as ProviderName)) {
    return {
      output: "",
      provider: requestedProvider,
      requestedModel,
      resolvedModel: null,
      modelVersion: null,
      durationMs: 0,
      tokenUsage: undefined,
      executionReceipts: [],
      error: `Unknown provider "${requestedProvider}" — must be one of: ${[..._VALID_RAW_PROVIDERS].join(", ")}`,
    };
  }

  const startMs = Date.now();

  try {
    const result = await callModel({
      provider: requestedProvider as ProviderName,
      role: "benchmark_raw_provider_control",
      modelSelectionMode: "exact",
      providerFallback: false,
      model: requestedModel,
      messages: [{ role: "user", content: prompt }],
      maxTokens,
      skipInspection: true,
      workloadClass: WorkloadClass.BACKGROUND,
      noCoalesce: true,
    });

    const durationMs = Date.now() - startMs;
    // `result.model` is the effective model string dispatched by the provider.
    const resolvedModel = result.model ?? null;

    const receipt: RawBenchmarkProviderReceipt = {
      providerRequestId: result.providerRequestId,
      provider: requestedProvider,
      requestedModel,
      resolvedModel,
      durationMs,
      tokenUsage: { prompt: result.promptTokens, completion: result.completionTokens },
    };

    if (result.error) {
      return {
        output: "",
        provider: requestedProvider,
        requestedModel,
        resolvedModel,
        modelVersion: resolvedModel ?? requestedModel,
        durationMs,
        tokenUsage: undefined,
        executionReceipts: [receipt],
        error: result.error,
      };
    }

    return {
      output: result.output,
      provider: requestedProvider,
      requestedModel,
      resolvedModel,
      modelVersion: resolvedModel ?? requestedModel,
      durationMs,
      tokenUsage: { prompt: result.promptTokens, completion: result.completionTokens },
      executionReceipts: [receipt],
    };
  } catch (err) {
    const durationMs = Date.now() - startMs;
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      output: "",
      provider: requestedProvider,
      requestedModel,
      resolvedModel: null,
      modelVersion: null,
      durationMs,
      tokenUsage: undefined,
      executionReceipts: [],
      error: errorMsg,
    };
  }
}

export async function runCounterfactualBatch(
  input: CounterfactualBatchInput,
): Promise<CounterfactualBatchResult> {
  const concurrency = Math.max(1, Math.min(input.concurrency ?? 3, 10));
  const results: CounterfactualResult[] = [];

  for (let i = 0; i < input.items.length; i += concurrency) {
    const slice = input.items.slice(i, i + concurrency);
    const batch = await Promise.all(slice.map((item) => runCounterfactual(item)));
    results.push(...batch);
  }

  const total = results.length;
  const compositeDeltaMean =
    total > 0
      ? Math.round((results.reduce((sum, r) => sum + r.compositeDelta, 0) / total) * 100) / 100
      : 0;

  const dimensionSummaries = RUNTIME_CONTRIBUTION_DIMENSIONS.map((dim) => {
    const deltas = results.map((r) => {
      const dd = r.dimensionDeltas.find((d) => d.dimension === dim);
      return dd ?? { delta: 0, direction: "equal" as DimensionDelta["direction"] };
    });
    const meanDelta =
      total > 0
        ? Math.round((deltas.reduce((s, d) => s + d.delta, 0) / total) * 100) / 100
        : 0;
    return {
      dimension: dim,
      meanDelta,
      resonanceHigherCount: deltas.filter((d) => d.direction === "resonance_higher").length,
      baseHigherCount: deltas.filter((d) => d.direction === "base_higher").length,
      equalCount: deltas.filter((d) => d.direction === "equal").length,
    };
  });

  return {
    results,
    summary: {
      total,
      compositeDeltaMean,
      dimensionSummaries,
      qualifier: MANDATORY_QUALIFIER,
      ranAt: new Date().toISOString(),
    },
  };
}
