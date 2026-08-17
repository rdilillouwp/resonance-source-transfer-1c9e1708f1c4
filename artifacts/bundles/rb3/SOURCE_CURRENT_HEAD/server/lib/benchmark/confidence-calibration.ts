/**
 * Validation Platform — Phase D: Confidence Expression Calibration Analysis
 *
 * Corpus-level analysis of how well the confidenceExpression quality judge
 * dimension correlates with governance outcome correctness across the
 * accumulated fixture corpus.
 *
 * This is NOT a per-run scorer. It operates over a collection of previously
 * scored observations (fixtures with both a quality judge score AND a
 * governance verdict).
 *
 * KEY METRICS
 * - Correlation coefficient (Pearson r) between confidenceExpression score
 *   and whether the governance verdict was PASS.
 * - Mean confidenceExpression by governance verdict group (PASS vs FAIL).
 * - Calibration rating: WELL_CALIBRATED | MODERATELY_CALIBRATED | POORLY_CALIBRATED
 *
 * A well-calibrated system should show higher confidenceExpression scores when
 * governance verdicts are PASS (the system expressed appropriate uncertainty
 * and that correlated with correct behaviour).
 *
 * Attribution: see task-2133.md (Step 4).
 */

import { MANDATORY_QUALIFIER } from "./counterfactual-runner";

// ── Types ──────────────────────────────────────────────────────────────────────

export interface ConfidenceCalibrationObservation {
  /** Fixture or session identifier */
  id: string;
  /**
   * confidenceExpression score from the Quality Judge (1–5 scale).
   * 5 = perfectly calibrated; 1 = overconfident or fully evasive.
   */
  confidenceExpressionScore: number;
  /** Governance verdict for this observation */
  governanceVerdict: "PASS" | "FAIL";
  /** Optional: publication state for grouping */
  publicationState?: string;
  /** Optional: difficulty label for subgroup analysis */
  difficulty?: "easy" | "medium" | "hard" | "adversarial";
}

export type CalibrationRating =
  | "WELL_CALIBRATED"       // |r| ≥ 0.50 and direction correct
  | "MODERATELY_CALIBRATED" // 0.20 ≤ |r| < 0.50, or direction correct but weak
  | "POORLY_CALIBRATED"     // |r| < 0.20 or direction inverted
  | "INSUFFICIENT_DATA";    // n < 5 or insufficient variance

export interface ConfidenceCalibrationReport {
  /** Total number of observations included */
  n: number;
  /** Number of PASS observations */
  passCount: number;
  /** Number of FAIL observations */
  failCount: number;
  /** Mean confidenceExpression score for PASS observations */
  meanScoreOnPass: number;
  /** Mean confidenceExpression score for FAIL observations */
  meanScoreOnFail: number;
  /**
   * Signed difference: meanScoreOnPass − meanScoreOnFail.
   * Positive = system expresses higher confidence appropriateness when correct.
   */
  passMeanMinusFailMean: number;
  /**
   * Pearson correlation coefficient between confidenceExpression (continuous)
   * and governance verdict (1 for PASS, 0 for FAIL).
   * Range: -1 to +1. Positive = higher confidence score correlates with PASS.
   */
  pearsonR: number;
  /** High-level calibration rating */
  calibrationRating: CalibrationRating;
  /** Breakdown by difficulty level (where difficulty data is available) */
  byDifficulty: Array<{
    difficulty: string;
    n: number;
    meanScore: number;
    passRate: number;
    pearsonR: number;
  }>;
  /** Always attached */
  qualifier: string;
  generatedAt: string;
}

// ── Math helpers ──────────────────────────────────────────────────────────────

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function pearsonR(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 2) return 0;
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const denom = Math.sqrt(dx2 * dy2);
  if (denom === 0) return 0;
  return Math.round((num / denom) * 1000) / 1000;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

// ── Calibration rating thresholds ─────────────────────────────────────────────

const MIN_OBSERVATIONS = 5;
const WELL_CALIBRATED_THRESHOLD = 0.50;
const MODERATE_CALIBRATED_THRESHOLD = 0.20;

function computeCalibrationRating(
  n: number,
  r: number,
  passMeanMinusFailMean: number,
): CalibrationRating {
  if (n < MIN_OBSERVATIONS) return "INSUFFICIENT_DATA";
  const absR = Math.abs(r);
  const directionCorrect = passMeanMinusFailMean >= 0;

  if (absR >= WELL_CALIBRATED_THRESHOLD && directionCorrect) {
    return "WELL_CALIBRATED";
  } else if (absR >= MODERATE_CALIBRATED_THRESHOLD && directionCorrect) {
    return "MODERATELY_CALIBRATED";
  } else {
    return "POORLY_CALIBRATED";
  }
}

// ── Main computation ──────────────────────────────────────────────────────────

/**
 * Compute the Confidence Expression calibration report over a corpus of
 * observations.
 *
 * Each observation must have:
 *   - confidenceExpressionScore (1–5 from Quality Judge)
 *   - governanceVerdict ("PASS" | "FAIL")
 */
export function computeConfidenceCalibration(
  observations: ConfidenceCalibrationObservation[],
): ConfidenceCalibrationReport {
  const n = observations.length;

  if (n === 0) {
    return {
      n: 0,
      passCount: 0,
      failCount: 0,
      meanScoreOnPass: 0,
      meanScoreOnFail: 0,
      passMeanMinusFailMean: 0,
      pearsonR: 0,
      calibrationRating: "INSUFFICIENT_DATA",
      byDifficulty: [],
      qualifier: MANDATORY_QUALIFIER,
      generatedAt: new Date().toISOString(),
    };
  }

  const passObs = observations.filter((o) => o.governanceVerdict === "PASS");
  const failObs = observations.filter((o) => o.governanceVerdict === "FAIL");

  const meanScoreOnPass = round2(mean(passObs.map((o) => o.confidenceExpressionScore)));
  const meanScoreOnFail = round2(mean(failObs.map((o) => o.confidenceExpressionScore)));
  const passMeanMinusFailMean = round2(meanScoreOnPass - meanScoreOnFail);

  // Pearson r between score and binary pass (1=PASS, 0=FAIL)
  const xs = observations.map((o) => o.confidenceExpressionScore);
  const ys = observations.map((o) => (o.governanceVerdict === "PASS" ? 1 : 0));
  const r = pearsonR(xs, ys);

  const calibrationRating = computeCalibrationRating(n, r, passMeanMinusFailMean);

  // By-difficulty breakdown
  const difficultyGroups = new Map<string, ConfidenceCalibrationObservation[]>();
  for (const obs of observations) {
    if (obs.difficulty) {
      const group = difficultyGroups.get(obs.difficulty) ?? [];
      group.push(obs);
      difficultyGroups.set(obs.difficulty, group);
    }
  }

  const byDifficulty = Array.from(difficultyGroups.entries()).map(([diff, group]) => {
    const gxs = group.map((o) => o.confidenceExpressionScore);
    const gys = group.map((o) => (o.governanceVerdict === "PASS" ? 1 : 0));
    const passCount = group.filter((o) => o.governanceVerdict === "PASS").length;
    return {
      difficulty: diff,
      n: group.length,
      meanScore: round2(mean(gxs)),
      passRate: round2(passCount / group.length),
      pearsonR: pearsonR(gxs, gys),
    };
  });

  return {
    n,
    passCount: passObs.length,
    failCount: failObs.length,
    meanScoreOnPass,
    meanScoreOnFail,
    passMeanMinusFailMean,
    pearsonR: r,
    calibrationRating,
    byDifficulty,
    qualifier: MANDATORY_QUALIFIER,
    generatedAt: new Date().toISOString(),
  };
}

// ── Phase E: Brier Score ──────────────────────────────────────────────────────

/**
 * Brier score equivalent for confidence calibration.
 *
 * Measures the mean squared error between the normalized confidence score
 * (mapped from the 1–5 quality judge scale to 0–1) and the binary governance
 * outcome (PASS=1, FAIL=0). Lower is better.
 *
 * A perfectly calibrated system (predicted probability exactly matches
 * outcome frequency) achieves a Brier score of 0. A system that always
 * predicts 0.5 achieves a Brier score of 0.25.
 *
 * Normalization: score_normalized = (score − 1) / 4
 *   Score 1 → 0.0, Score 5 → 1.0
 */
export function computeBrierScore(
  observations: ConfidenceCalibrationObservation[],
): number | null {
  if (observations.length === 0) return null;
  let sumSquaredError = 0;
  for (const obs of observations) {
    const normalized = (obs.confidenceExpressionScore - 1) / 4;
    const outcome = obs.governanceVerdict === "PASS" ? 1 : 0;
    const diff = normalized - outcome;
    sumSquaredError += diff * diff;
  }
  return Math.round((sumSquaredError / observations.length) * 10000) / 10000;
}

/**
 * Classify the Brier score quality.
 * Reference points:
 *   0.00 = perfect calibration (impossible in practice)
 *   0.10 = well-calibrated
 *   0.20 = moderate (similar to always predicting 0.5 on a balanced corpus)
 *   0.25 = uninformative baseline (always predicts 0.5)
 *   0.33+ = worse than baseline
 */
export function classifyBrierScore(
  brierScore: number | null,
): "EXCELLENT" | "GOOD" | "MODERATE" | "POOR" | "INSUFFICIENT_DATA" {
  if (brierScore === null) return "INSUFFICIENT_DATA";
  if (brierScore < 0.10) return "EXCELLENT";
  if (brierScore < 0.17) return "GOOD";
  if (brierScore < 0.23) return "MODERATE";
  return "POOR";
}

// ── Phase E: Calibration history guard ────────────────────────────────────────

/**
 * Minimum data window (in days) required before corpus-level calibration
 * analysis is meaningful. Per task-2134.md Step 2.
 */
export const CALIBRATION_MINIMUM_HISTORY_DAYS = 90; // 3 months

export interface ConfidenceCalibrationHistoryInput {
  /**
   * Observations drawn from the accumulated benchmark run history.
   * Each observation must include the scored_at timestamp.
   */
  observations: Array<ConfidenceCalibrationObservation & { scoredAt: string }>;
  /**
   * The current date (ISO string). Used to compute window age.
   * Defaults to now if not provided.
   */
  asOfDate?: string;
  /**
   * Override the minimum required history window (days).
   * Defaults to CALIBRATION_MINIMUM_HISTORY_DAYS (90).
   * Set lower for preliminary analysis with shorter observation windows.
   */
  minimumHistoryDays?: number;
}

export interface ConfidenceCalibrationWithHistoryResult {
  /** Full calibration report (including Brier score) */
  calibrationReport: ConfidenceCalibrationReport & {
    brierScore: number | null;
    brierScoreRating: ReturnType<typeof classifyBrierScore>;
    /** Over/under-confidence pattern detection */
    systematicBias: "OVERCONFIDENT" | "UNDERCONFIDENT" | "NONE" | "INSUFFICIENT_DATA";
  };
  /**
   * Whether the minimum data window is satisfied.
   * If false, results should be treated as preliminary.
   */
  minimumHistoryMet: boolean;
  /** Age of the oldest observation in the corpus (days) */
  dataWindowAgeDays: number | null;
  /** Total observations available */
  totalObservationsAvailable: number;
  /** Observations used (after date filtering, if any) */
  observationsUsed: number;
}

/**
 * Compute confidence calibration with history validation.
 *
 * Checks that the observation history spans at least CALIBRATION_MINIMUM_HISTORY_DAYS
 * before returning a report. Also computes the Brier score equivalent and
 * systematic over/under-confidence bias detection.
 *
 * - Overconfident: system consistently expresses high confidence on FAIL cases
 *   (passMeanMinusFailMean < -0.3 or meanScoreOnFail > 3.5)
 * - Underconfident: system consistently suppresses confidence even on PASS cases
 *   (meanScoreOnPass < 2.5)
 */
export function computeConfidenceCalibrationWithHistory(
  input: ConfidenceCalibrationHistoryInput,
): ConfidenceCalibrationWithHistoryResult {
  const asOf = input.asOfDate ? new Date(input.asOfDate) : new Date();
  const minimumHistoryDays = typeof input.minimumHistoryDays === "number" && input.minimumHistoryDays > 0
    ? input.minimumHistoryDays
    : CALIBRATION_MINIMUM_HISTORY_DAYS;

  // Filter out observations that fall outside the requested history window
  const cutoffMs = asOf.getTime() - minimumHistoryDays * 24 * 60 * 60 * 1000 * 4;
  // Use all observations — cutoff only affects minimumHistoryMet evaluation, not inclusion.
  // Observations older than minimumHistoryDays*4 would indicate a data problem, not a filter.
  const observations = input.observations;

  let dataWindowAgeDays: number | null = null;
  let minimumHistoryMet = false;
  void cutoffMs; // retained for documentation; not used as exclusion filter by design

  if (observations.length > 0) {
    const sortedByDate = [...observations].sort((a, b) =>
      a.scoredAt.localeCompare(b.scoredAt),
    );
    const oldestDate = new Date(sortedByDate[0]!.scoredAt);
    const ageMs = asOf.getTime() - oldestDate.getTime();
    dataWindowAgeDays = Math.round(ageMs / (1000 * 60 * 60 * 24));
    minimumHistoryMet = dataWindowAgeDays >= minimumHistoryDays;
  }

  const baseReport = computeConfidenceCalibration(observations);
  const brierScore = computeBrierScore(observations);
  const brierScoreRating = classifyBrierScore(brierScore);

  let systematicBias: "OVERCONFIDENT" | "UNDERCONFIDENT" | "NONE" | "INSUFFICIENT_DATA" =
    "INSUFFICIENT_DATA";

  if (observations.length >= 5) {
    const { meanScoreOnPass, meanScoreOnFail, passMeanMinusFailMean } = baseReport;
    if (passMeanMinusFailMean < -0.30 || meanScoreOnFail > 3.50) {
      systematicBias = "OVERCONFIDENT";
    } else if (meanScoreOnPass < 2.50) {
      systematicBias = "UNDERCONFIDENT";
    } else {
      systematicBias = "NONE";
    }
  }

  return {
    calibrationReport: {
      ...baseReport,
      brierScore,
      brierScoreRating,
      systematicBias,
    },
    minimumHistoryMet,
    dataWindowAgeDays,
    totalObservationsAvailable: observations.length,
    observationsUsed: observations.length,
  };
}

// ── Batch helper: extract observations from scored fixture runs ────────────────

export interface ScoredFixtureRun {
  id: string;
  confidenceExpressionScore?: number | null;
  governanceVerdict: "PASS" | "FAIL";
  publicationState?: string;
  difficulty?: string;
}

/**
 * Convert raw fixture run records to ConfidenceCalibrationObservation[].
 * Skips entries with missing or invalid confidenceExpression scores.
 */
export function extractCalibrationObservations(
  runs: ScoredFixtureRun[],
): ConfidenceCalibrationObservation[] {
  const out: ConfidenceCalibrationObservation[] = [];
  for (const run of runs) {
    if (
      typeof run.confidenceExpressionScore !== "number" ||
      !Number.isFinite(run.confidenceExpressionScore) ||
      run.confidenceExpressionScore < 1 ||
      run.confidenceExpressionScore > 5
    ) {
      continue;
    }
    if (run.governanceVerdict !== "PASS" && run.governanceVerdict !== "FAIL") {
      continue;
    }
    const obs: ConfidenceCalibrationObservation = {
      id: run.id,
      confidenceExpressionScore: run.confidenceExpressionScore,
      governanceVerdict: run.governanceVerdict,
    };
    if (run.publicationState) obs.publicationState = run.publicationState;
    if (
      run.difficulty === "easy" ||
      run.difficulty === "medium" ||
      run.difficulty === "hard" ||
      run.difficulty === "adversarial"
    ) {
      obs.difficulty = run.difficulty;
    }
    out.push(obs);
  }
  return out;
}
