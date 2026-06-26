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
