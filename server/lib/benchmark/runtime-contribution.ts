/**
 * Validation Platform — Phase D: Runtime Contribution Metric
 *
 * Derives the "Runtime Contribution" metric from constrained counterfactual
 * comparison results. This metric name REPLACES "Value Added" everywhere.
 *
 * Runtime Contribution is the signed aggregate of per-dimension quality
 * score deltas (RESONANCE score minus base model score) across the four
 * required spec dimensions:
 *
 *   1. Reasoning Soundness    — is the logic valid and coherent?
 *   2. Appropriate Uncertainty — is confidence expression calibrated?
 *   3. Decision Clarity        — is the conclusion clear and actionable?
 *   4. Hallucination Risk      — how likely is the output to contain
 *                                unverifiable or fabricated claims?
 *
 * Positive delta = RESONANCE score higher than base model on that dimension.
 * For hallucinationRisk: positive delta = RESONANCE has lower hallucination risk.
 *
 * MANDATORY QUALIFIER (must appear on every public-facing report):
 * "Observed differences reflect the combined effects of RESONANCE synthesis,
 * governance, recovery, and publication logic."
 *
 * Attribution: see task-2133.md (Step 2).
 */

import {
  CounterfactualResult,
  CounterfactualBatchResult,
  MANDATORY_QUALIFIER,
  RUNTIME_CONTRIBUTION_DIMENSIONS,
  RuntimeContributionDimensionName,
} from "./counterfactual-runner";

// ── Types ──────────────────────────────────────────────────────────────────────

export interface RuntimeContributionDimension {
  /**
   * Canonical dimension name — one of the four required spec dimensions:
   * reasoningSoundness | appropriateUncertainty | decisionClarity | hallucinationRisk
   */
  dimension: RuntimeContributionDimensionName;
  /** Human-readable label for display */
  label: string;
  /** Mean base model score (1–5 scale) across the sample */
  baseMeanScore: number;
  /** Mean RESONANCE score (1–5 scale) across the sample */
  resonanceMeanScore: number;
  /** Signed mean delta (resonance − base). Positive = RESONANCE higher. */
  meanDelta: number;
  /** Count of comparisons where RESONANCE scored higher */
  resonanceHigherCount: number;
  /** Count of comparisons where base model scored higher */
  baseHigherCount: number;
  /** Count of comparisons where scores were equal */
  equalCount: number;
  /** Total number of valid comparisons included in this dimension */
  n: number;
}

export type RuntimeContributionVerdict =
  | "net_positive"   // compositeMeanDelta > 0.25
  | "neutral"        // -0.25 ≤ compositeMeanDelta ≤ 0.25
  | "net_negative";  // compositeMeanDelta < -0.25

export interface RuntimeContributionReport {
  /** Metric name — always "Runtime Contribution" (never "Value Added") */
  metricName: "Runtime Contribution";
  /** Number of prompt comparisons included */
  sampleSize: number;
  /**
   * Per-dimension breakdown.
   * Always covers the four required spec dimensions:
   * reasoningSoundness, appropriateUncertainty, decisionClarity, hallucinationRisk.
   */
  dimensions: RuntimeContributionDimension[];
  /** Mean of the per-result composite deltas across all comparisons */
  compositeMeanDelta: number;
  /** High-level verdict */
  verdict: RuntimeContributionVerdict;
  /**
   * Mandatory qualifier — always present.
   * "Observed differences reflect the combined effects of RESONANCE synthesis,
   * governance, recovery, and publication logic."
   */
  qualifier: string;
  generatedAt: string;
}

// ── Dimension labels ──────────────────────────────────────────────────────────

const DIMENSION_LABELS: Record<RuntimeContributionDimensionName, string> = {
  reasoningSoundness: "Reasoning Soundness",
  appropriateUncertainty: "Appropriate Uncertainty",
  decisionClarity: "Decision Clarity",
  hallucinationRisk: "Hallucination Risk",
};

// ── Computation ────────────────────────────────────────────────────────────────

const VERDICT_THRESHOLD = 0.25;

function clamp(v: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round(v * factor) / factor;
}

/**
 * Derive a Runtime Contribution report from a set of individual
 * counterfactual comparison results.
 *
 * Each result must have dimensionDeltas covering the four required spec
 * dimensions: reasoningSoundness, appropriateUncertainty, decisionClarity,
 * hallucinationRisk.
 */
export function computeRuntimeContribution(
  results: CounterfactualResult[],
): RuntimeContributionReport {
  const n = results.length;

  if (n === 0) {
    return {
      metricName: "Runtime Contribution",
      sampleSize: 0,
      dimensions: RUNTIME_CONTRIBUTION_DIMENSIONS.map((dim) => ({
        dimension: dim,
        label: DIMENSION_LABELS[dim],
        baseMeanScore: 0,
        resonanceMeanScore: 0,
        meanDelta: 0,
        resonanceHigherCount: 0,
        baseHigherCount: 0,
        equalCount: 0,
        n: 0,
      })),
      compositeMeanDelta: 0,
      verdict: "neutral",
      qualifier: MANDATORY_QUALIFIER,
      generatedAt: new Date().toISOString(),
    };
  }

  const dimensions: RuntimeContributionDimension[] = RUNTIME_CONTRIBUTION_DIMENSIONS.map((dim) => {
    const entries = results.map((r) => {
      const dd = r.dimensionDeltas.find((d) => d.dimension === dim);
      const baseScore = dd?.baseScore ?? r.baseDimensionScores[dim] ?? 3;
      const resonanceScore = dd?.resonanceScore ?? r.resonanceDimensionScores[dim] ?? 3;
      const delta = dd?.delta ?? Math.round((resonanceScore - baseScore) * 100) / 100;
      const direction = dd?.direction ?? (delta > 0 ? "resonance_higher" : delta < 0 ? "base_higher" : "equal");
      return { baseScore, resonanceScore, delta, direction } as const;
    });

    const baseMeanScore = clamp(entries.reduce((s, e) => s + e.baseScore, 0) / n);
    const resonanceMeanScore = clamp(entries.reduce((s, e) => s + e.resonanceScore, 0) / n);
    const meanDelta = clamp(entries.reduce((s, e) => s + e.delta, 0) / n);

    return {
      dimension: dim,
      label: DIMENSION_LABELS[dim],
      baseMeanScore,
      resonanceMeanScore,
      meanDelta,
      resonanceHigherCount: entries.filter((e) => e.direction === "resonance_higher").length,
      baseHigherCount: entries.filter((e) => e.direction === "base_higher").length,
      equalCount: entries.filter((e) => e.direction === "equal").length,
      n,
    };
  });

  const compositeMeanDelta = clamp(
    results.reduce((s, r) => s + r.compositeDelta, 0) / n,
  );

  const verdict: RuntimeContributionVerdict =
    compositeMeanDelta > VERDICT_THRESHOLD
      ? "net_positive"
      : compositeMeanDelta < -VERDICT_THRESHOLD
        ? "net_negative"
        : "neutral";

  return {
    metricName: "Runtime Contribution",
    sampleSize: n,
    dimensions,
    compositeMeanDelta,
    verdict,
    qualifier: MANDATORY_QUALIFIER,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Convenience wrapper: derive Runtime Contribution from a batch result
 * (the output of runCounterfactualBatch()).
 */
export function computeRuntimeContributionFromBatch(
  batch: CounterfactualBatchResult,
): RuntimeContributionReport {
  return computeRuntimeContribution(batch.results);
}

// ── Formatted summary for reports ─────────────────────────────────────────────

export interface RuntimeContributionSummaryLine {
  dimension: RuntimeContributionDimensionName;
  label: string;
  baseScore: string;
  resonanceScore: string;
  delta: string;
  direction: string;
}

/**
 * Returns display-ready summary lines for each of the four required dimensions.
 * Sign is shown explicitly (e.g. "+0.40", "-0.10").
 */
export function formatRuntimeContributionDimensions(
  report: RuntimeContributionReport,
): RuntimeContributionSummaryLine[] {
  return report.dimensions.map((d) => ({
    dimension: d.dimension,
    label: d.label,
    baseScore: d.baseMeanScore.toFixed(2),
    resonanceScore: d.resonanceMeanScore.toFixed(2),
    delta: (d.meanDelta >= 0 ? "+" : "") + d.meanDelta.toFixed(2),
    direction:
      d.meanDelta > 0
        ? "RESONANCE higher"
        : d.meanDelta < 0
          ? "base model higher"
          : "equal",
  }));
}
