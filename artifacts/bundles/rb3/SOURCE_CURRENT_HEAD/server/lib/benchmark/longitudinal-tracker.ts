import { storage } from "../../storage";
import type { InsertLongitudinalBenchmarkMetric, BenchmarkCaseItem, BenchmarkCaseResult } from "../../../shared/schema";
import type { FamilyAggregationResult } from "./family-aggregator";

export interface LongitudinalTrackingInput {
  familyKey: string;
  benchmarkRunId: number;
  patchId: string | null;
  caseResults: BenchmarkCaseResult[];
  caseItems: BenchmarkCaseItem[];
  familyResult: FamilyAggregationResult;
}

/**
 * Section I — Longitudinal Tracker
 * Time bucket: YYYY-MM-DD in UTC (not ISO week)
 * Append-only — never update existing records
 */
export async function appendLongitudinalMetric(input: LongitudinalTrackingInput): Promise<void> {
  const { familyKey, benchmarkRunId, patchId, caseResults, caseItems, familyResult } = input;

  // YYYY-MM-DD time bucket in UTC
  const timeBucket = new Date().toISOString().slice(0, 10);

  const passRate = familyResult.aggregateScore;
  const averageSeverity = familyResult.averageSeverity;

  // regressionFrequency: ratio of all known runs (including current) where this family
  // was classified as a regression (regressionType is non-null).
  // Source of truth: benchmark_family_results.regression_type across all runs.
  // NOTE: The current run's family result may already be persisted by the time we call this.
  // We explicitly exclude the current benchmarkRunId to avoid double-counting.
  //
  // NOTE (BUG C7): This calculation (read-compute-write) has a potential race condition
  // if multiple runs for the same familyKey finish simultaneously. For non-critical
  // benchmark metrics, this is acceptable. An atomic DB update would be preferred
  // but would require significant schema/storage changes for this aggregate metric.
  const allFamilyResults = await storage.getAllBenchmarkFamilyResultsByFamilyKey(familyKey);
  const priorFamilyResults = allFamilyResults.filter(r => r.benchmarkRunId !== benchmarkRunId);
  const priorRegressionCount = priorFamilyResults.filter(r => r.regressionType != null).length;
  const currentIsRegression = familyResult.regressionType != null ? 1 : 0;
  const totalRuns = priorFamilyResults.length + 1;
  const regressionFrequency = (priorRegressionCount + currentIsRegression) / totalRuns;

  // unresolvedFailureCount: cases that failed in the CURRENT run AND have NEVER passed
  // in ANY prior run for this family (across all benchmark runs).
  // Source of truth: all benchmark_case_results for this familyKey.
  const allPriorCaseResults = await storage.getAllBenchmarkCaseResultsByFamilyKey(familyKey);
  // Filter to only results before current run
  const priorCaseResults = allPriorCaseResults.filter(r => r.benchmarkRunId !== benchmarkRunId);

  const failedInCurrentRun = new Set(
    caseResults.filter(r => !r.binaryPass).map(r => r.benchmarkCaseId)
  );

  // For each case that failed now, check if it EVER passed in any prior run
  const everPassedInPrior = new Map<number, boolean>();
  for (const pr of priorCaseResults) {
    if (pr.binaryPass) {
      everPassedInPrior.set(pr.benchmarkCaseId, true);
    } else if (!everPassedInPrior.has(pr.benchmarkCaseId)) {
      everPassedInPrior.set(pr.benchmarkCaseId, false);
    }
  }

  let unresolvedFailureCount = 0;
  for (const caseId of failedInCurrentRun) {
    // Unresolved = failed now AND has never passed in any prior run
    // If no prior record exists, treat as first failure (resolved if it passes next time)
    const everPassed = everPassedInPrior.get(caseId) ?? false;
    if (!everPassed) {
      unresolvedFailureCount++;
    }
  }

  // holdoutStability: holdout pass rate for this run
  const holdoutItems = caseItems.filter(c => c.visibility === "holdout");
  let holdoutStability: number | null = null;
  if (holdoutItems.length > 0) {
    const holdoutIds = new Set(holdoutItems.map(c => c.id));
    const holdoutResults = caseResults.filter(r => holdoutIds.has(r.benchmarkCaseId));
    if (holdoutResults.length > 0) {
      holdoutStability = holdoutResults.filter(r => r.binaryPass).length / holdoutResults.length;
    }
  }

  const metric: InsertLongitudinalBenchmarkMetric = {
    familyKey,
    patchId: patchId ?? null,
    timeBucket,
    passRate: String(Math.round(passRate * 10000) / 10000),
    averageSeverity: String(Math.round(averageSeverity * 100) / 100),
    regressionFrequency: String(Math.round(regressionFrequency * 10000) / 10000),
    unresolvedFailureCount,
    holdoutStability: holdoutStability !== null ? String(Math.round(holdoutStability * 10000) / 10000) : null,
    benchmarkRunId,
  };

  await storage.createLongitudinalBenchmarkMetric(metric);
}

export async function getFamilyTrend(familyKey: string) {
  const metrics = await storage.getLongitudinalMetricsByFamily(familyKey);
  // Sort by createdAt ascending (time-ordered)
  metrics.sort((a, b) => new Date(a.createdAt!).getTime() - new Date(b.createdAt!).getTime());

  let health = "Stable";
  if (metrics.length >= 3) {
    const last3 = metrics.slice(-3);
    const rates = last3.map(m => parseFloat(String(m.passRate)));
    const isMonoIncreasing = rates[0] < rates[1] && rates[1] < rates[2];
    const isMonoDecreasing = rates[0] > rates[1] && rates[1] > rates[2];
    if (isMonoIncreasing) health = "Improving";
    else if (isMonoDecreasing) health = "Degrading";
  }

  return { metrics, health };
}
