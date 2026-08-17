import { storage } from "../../storage";
import type { BenchmarkFamily, BenchmarkCaseItem, BenchmarkCaseResult } from "../../../shared/schema";
import type { FamilyAggregationResult, RegressionType } from "./family-aggregator";
import type { DeploymentRecommendation } from "./pre-deploy-gate";

export interface PatchImpactReporterInput {
  benchmarkRunId: number;
  patchId: string | null;
  targetedFamilyKeys: string[];
  adjacentFamilyKeys: string[];
  caseItems: BenchmarkCaseItem[];
  caseResults: BenchmarkCaseResult[];
  familyContexts: Array<{
    family: BenchmarkFamily;
    priorResults: BenchmarkCaseResult[];
    isAdjacency: boolean;
  }>;
  familyResultMap: Map<string, FamilyAggregationResult>;
  recommendation: DeploymentRecommendation;
}

export async function generatePatchImpactReport(input: PatchImpactReporterInput) {
  const {
    benchmarkRunId, patchId, targetedFamilyKeys, adjacentFamilyKeys,
    caseItems, caseResults, familyContexts, familyResultMap, recommendation,
  } = input;

  const caseItemMap = new Map(caseItems.map(c => [c.id, c]));
  const totalCasesRun = caseResults.length;
  const totalCasesPassed = caseResults.filter(r => r.binaryPass).length;
  const totalCasesFailed = totalCasesRun - totalCasesPassed;

  // criticalFailures: [{familyKey, caseKey, checkId, failureCode, severity}]
  const criticalFailures: any[] = [];
  for (const result of caseResults) {
    if (result.binaryPass) continue;
    const item = caseItemMap.get(result.benchmarkCaseId);
    if (!item) continue;
    const rules = item.scoringRules as { criticalCheckIds?: string[] };
    const critIds = rules?.criticalCheckIds ?? [];
    const failedChecks: string[] = Array.isArray(result.failedChecks) ? result.failedChecks as string[] : [];
    for (const checkId of failedChecks) {
      if (critIds.includes(checkId)) {
        const codes: string[] = Array.isArray(result.matchedFailureCodes) ? result.matchedFailureCodes as string[] : [];
        criticalFailures.push({
          familyKey: result.familyKey,
          caseKey: item.caseKey,
          checkId,
          failureCode: codes[0] ?? null,
          severity: item.severityWeight,
        });
      }
    }
  }

  // resolvedFailures: cases that passed this run but failed in previous run
  const resolvedFailures: any[] = [];
  const newRegressions: any[] = [];
  for (const ctx of familyContexts) {
    if (ctx.isAdjacency) continue;
    const priorMap = new Map(ctx.priorResults.map(r => [r.benchmarkCaseId, r]));
    const familyResults = caseResults.filter(r => r.familyKey === ctx.family.familyKey);
    for (const result of familyResults) {
      const item = caseItemMap.get(result.benchmarkCaseId);
      const prior = priorMap.get(result.benchmarkCaseId);
      if (!prior) continue;
      if (result.binaryPass && !prior.binaryPass) {
        resolvedFailures.push({ familyKey: result.familyKey, caseKey: item?.caseKey ?? "?", severity: item?.severityWeight ?? 0 });
      }
      if (!result.binaryPass && prior.binaryPass) {
        const familyResult = familyResultMap.get(result.familyKey);
        newRegressions.push({
          familyKey: result.familyKey,
          caseKey: item?.caseKey ?? "?",
          regressionType: familyResult?.regressionType ?? "direct_regression",
          severity: item?.severityWeight ?? 0,
        });
      }
    }
  }

  // adjacencyDamage: per adjacency family
  const adjacencyDamage: any[] = [];
  for (const ctx of familyContexts) {
    if (!ctx.isAdjacency) continue;
    const familyResults = caseResults.filter(r => r.familyKey === ctx.family.familyKey);
    const casesFailed = familyResults.filter(r => !r.binaryPass).length;
    if (casesFailed > 0) {
      const familyResult = familyResultMap.get(ctx.family.familyKey);
      adjacencyDamage.push({
        familyKey: ctx.family.familyKey,
        casesRun: familyResults.length,
        casesFailed,
        regressionType: familyResult?.regressionType ?? null,
      });
    }
  }

  // unchangedFailures: failed in both this run and prior run
  const unchangedFailures: any[] = [];
  for (const ctx of familyContexts) {
    if (ctx.isAdjacency) continue;
    const priorMap = new Map(ctx.priorResults.map(r => [r.benchmarkCaseId, r]));
    const familyResults = caseResults.filter(r => r.familyKey === ctx.family.familyKey);
    for (const result of familyResults) {
      if (result.binaryPass) continue;
      const prior = priorMap.get(result.benchmarkCaseId);
      if (prior && !prior.binaryPass) {
        const item = caseItemMap.get(result.benchmarkCaseId);
        unchangedFailures.push({ familyKey: result.familyKey, caseKey: item?.caseKey ?? "?", severity: item?.severityWeight ?? 0 });
      }
    }
  }

  // holdoutPassRate (overall)
  const holdoutItems = caseItems.filter(c => c.visibility === "holdout");
  let holdoutPassRate: number | null = null;
  if (holdoutItems.length > 0) {
    const holdoutIds = new Set(holdoutItems.map(c => c.id));
    const holdoutResults = caseResults.filter(r => holdoutIds.has(r.benchmarkCaseId));
    if (holdoutResults.length > 0) {
      holdoutPassRate = holdoutResults.filter(r => r.binaryPass).length / holdoutResults.length;
    }
  }

  const reportBody = {
    summary: `Patch impact report for run ${benchmarkRunId}. ${totalCasesPassed}/${totalCasesRun} cases passed. Recommendation: ${recommendation}.`,
    targetedFamilies: targetedFamilyKeys,
    adjacentFamilies: adjacentFamilyKeys,
    familyResults: Object.fromEntries(Array.from(familyResultMap.entries()).map(([k, v]) => [k, {
      aggregateScore: v.aggregateScore, passed: v.passed, criticalRegression: v.criticalRegression, regressionType: v.regressionType,
    }])),
  };

  const insertData = {
    benchmarkRunId,
    patchId,
    targetedFamilyKeys,
    adjacentFamiliesTested: adjacentFamilyKeys,
    totalCasesRun,
    totalCasesPassed,
    totalCasesFailed,
    criticalFailures,
    resolvedFailures,
    newRegressions,
    adjacencyDamage,
    unchangedFailures,
    holdoutPassRate: holdoutPassRate !== null ? String(Math.round(holdoutPassRate * 100) / 100) : null,
    deploymentRecommendation: recommendation,
    reportBody,
  };

  return await storage.createPatchImpactReport(insertData);
}
