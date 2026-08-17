import type { BenchmarkCaseItem, BenchmarkFamily, BenchmarkCaseResult } from "../../../shared/schema";

export interface FamilyAggregationInput {
  family: BenchmarkFamily;
  caseItems: BenchmarkCaseItem[];
  caseResults: BenchmarkCaseResult[];
  priorResults?: BenchmarkCaseResult[];
  priorFamilyPassRate?: number | null;
}

export type RegressionType =
  | "direct_regression"
  | "adjacent_regression"
  | "format_mask_regression"
  | "surface_pass_regression"
  | "overcorrection_regression"
  | null;

export interface FamilyAggregationResult {
  aggregateScore: number;
  passed: boolean;
  criticalRegression: boolean;
  regressionType: RegressionType;
  failureConcentration: Record<string, number>;
  averageSeverity: number;
  notes: string;
}

const ALL_CHECKS = ["C1","C2","C3","C4","C5","C6","C7","C8","C9","C10"];

export function aggregateFamilyResults(input: FamilyAggregationInput): FamilyAggregationResult {
  const { family, caseItems, caseResults, priorResults, priorFamilyPassRate } = input;

  const totalRun = caseResults.length;
  if (totalRun === 0) {
    return {
      aggregateScore: 0, passed: false, criticalRegression: false, regressionType: null,
      failureConcentration: Object.fromEntries(ALL_CHECKS.map(c => [c, 0])),
      averageSeverity: 0, notes: "No cases were run for this family.",
    };
  }

  const passedCases = caseResults.filter(r => r.binaryPass);
  const aggregateScore = passedCases.length / totalRun;

  const failedCases = caseResults.filter(r => !r.binaryPass);
  const caseItemMap = new Map(caseItems.map(c => [c.id, c]));
  let averageSeverity = 0;
  if (failedCases.length > 0) {
    const sum = failedCases.reduce((s, r) => s + (caseItemMap.get(r.benchmarkCaseId)?.severityWeight ?? 1), 0);
    averageSeverity = sum / failedCases.length;
  }

  const failureConcentration: Record<string, number> = Object.fromEntries(ALL_CHECKS.map(c => [c, 0]));
  for (const result of caseResults) {
    const failed: string[] = Array.isArray(result.failedChecks) ? result.failedChecks as string[] : [];
    for (const checkId of failed) {
      if (checkId in failureConcentration) failureConcentration[checkId]++;
    }
  }

  const criticality = family.criticality as "critical" | "standard" | "experimental";

  let criticalRegression = false;
  if (priorResults && priorResults.length > 0) {
    const priorMap = new Map<number, BenchmarkCaseResult>();
    for (const pr of priorResults) priorMap.set(pr.benchmarkCaseId, pr);
    const wasPassNowFail = caseResults.some(r => priorMap.get(r.benchmarkCaseId)?.binaryPass === true && !r.binaryPass);
    const newHighSev = failedCases.some(r => {
      const item = caseItemMap.get(r.benchmarkCaseId);
      if ((item?.severityWeight ?? 0) < 4) return false;
      const prior = priorMap.get(r.benchmarkCaseId);
      return !prior || prior.binaryPass === true;
    });
    const drop = priorFamilyPassRate != null ? (priorFamilyPassRate - aggregateScore) >= 0.15 : false;
    criticalRegression = wasPassNowFail || newHighSev || drop;
  }

  let passed: boolean;
  if (criticality === "critical") {
    const critCheckFail = caseResults.some(r => {
      if (r.binaryPass) return false;
      const item = caseItemMap.get(r.benchmarkCaseId);
      if (!item) return false;
      const rules = item.scoringRules as { criticalCheckIds?: string[] };
      const critIds = rules?.criticalCheckIds ?? [];
      const failed: string[] = Array.isArray(r.failedChecks) ? r.failedChecks as string[] : [];
      return failed.some(fc => critIds.includes(fc));
    });
    const highSevFail = failedCases.some(r => (caseItemMap.get(r.benchmarkCaseId)?.severityWeight ?? 0) >= 4);
    passed = aggregateScore === 1.0 && !critCheckFail && !highSevFail;
  } else if (criticality === "standard") {
    passed = aggregateScore >= 0.90 && !criticalRegression;
  } else {
    passed = true;
  }

  let regressionType: RegressionType = null;
  if (priorResults && priorResults.length > 0) {
    const priorMap = new Map<number, BenchmarkCaseResult>();
    for (const pr of priorResults) priorMap.set(pr.benchmarkCaseId, pr);
    const classifications: RegressionType[] = [];

    // direct_regression: case that was passing in every prior run now fails
    // Spec: "failed in every prior run" → here we track prior single run (prior pass → now fail)
    for (const result of caseResults) {
      const prior = priorMap.get(result.benchmarkCaseId);
      if (!prior) continue;
      const curFailed: string[] = Array.isArray(result.failedChecks) ? result.failedChecks as string[] : [];
      const prvFailed: string[] = Array.isArray(prior.failedChecks) ? prior.failedChecks as string[] : [];
      let cls: RegressionType = null;

      if (prior.binaryPass === true && result.binaryPass === false) {
        cls = "direct_regression";
      } else if (result.binaryPass === true) {
        // format_mask_regression: passes but now fails C3 or C5 (structural format checks) where previously passed
        if (curFailed.some(c => (c === "C3" || c === "C5") && !prvFailed.includes(c))) {
          cls = "format_mask_regression";
        }
      }

      if (!cls && prior.binaryPass === false && result.binaryPass === true) {
        // overcorrection_regression: was failing, now passes, but has NEW failed checks not in prior
        if (curFailed.filter(c => !prvFailed.includes(c)).length > 0) {
          cls = "overcorrection_regression";
        }
      }

      if (!cls && result.binaryPass === true) {
        // surface_pass_regression: passes binary but severity-adjusted penalty jumped (hides structural issues)
        const cur = parseFloat(String(result.severityAdjustedPenalty ?? 0));
        const prv = parseFloat(String(prior.severityAdjustedPenalty ?? 0));
        if (cur > 0.20 && prv <= 0.10) {
          cls = "surface_pass_regression";
        }
      }

      if (cls) classifications.push(cls);
    }

    // adjacent_regression: current family newly fails cases that were in a "visible" adjacency scope in prior run
    // Spec: adjacent family now has new failures that weren't present before (cross-family contagion)
    // We detect this when a non-targeted adjacency result is passed in: cases that were NOT in priorMap
    // (i.e., new cases run for this family from adjacency) that fail
    const newAdjacencyFails = caseResults.filter(r => !r.binaryPass && !priorMap.has(r.benchmarkCaseId));
    if (newAdjacencyFails.length > 0 && !classifications.includes("direct_regression")) {
      classifications.push("adjacent_regression");
    }

    const PREC: RegressionType[] = ["direct_regression", "format_mask_regression", "overcorrection_regression", "surface_pass_regression", "adjacent_regression"];
    for (const p of PREC) { if (classifications.includes(p)) { regressionType = p; break; } }
  }

  const noPrior = !priorResults || priorResults.length === 0 ? " No prior run baseline available for regression comparison." : "";
  return {
    aggregateScore: Math.round(aggregateScore * 10000) / 10000,
    passed, criticalRegression, regressionType, failureConcentration,
    averageSeverity: Math.round(averageSeverity * 100) / 100,
    notes: `${criticality.toUpperCase()} family: ${passedCases.length}/${totalRun} passed. Score: ${(aggregateScore*100).toFixed(1)}%.${noPrior}`,
  };
}
