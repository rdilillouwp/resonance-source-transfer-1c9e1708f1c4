import { storage } from "../../storage";
import { aggregateFamilyResults, type RegressionType } from "./family-aggregator";
import { generatePatchImpactReport } from "./patch-impact-reporter";
import { appendLongitudinalMetric } from "./longitudinal-tracker";
import type { BenchmarkFamily, BenchmarkCaseItem, BenchmarkCaseResult } from "../../../shared/schema";

export type DeploymentRecommendation = "APPROVE" | "APPROVE_WITH_WARNING" | "BLOCK" | "ESCALATE";

export interface PreDeployGateResult {
  blocked: boolean;
  recommendation: DeploymentRecommendation;
  reportId: number | null;
  summary: string;
}

export interface PreDeployGateInput {
  runId: number;
  patchId?: string | null;
  targetedFamilyKeys: string[];
  includeAdjacency?: boolean;
  includeHoldouts?: boolean;
}

interface FamilyRunContext {
  family: BenchmarkFamily;
  caseItems: BenchmarkCaseItem[];
  caseResults: BenchmarkCaseResult[];
  priorResults: BenchmarkCaseResult[];
  priorPassRate: number | null;
  isAdjacency: boolean;
}

function holdoutPassRate(caseItems: BenchmarkCaseItem[], caseResults: BenchmarkCaseResult[]): number | null {
  const holdoutItems = caseItems.filter(c => c.visibility === "holdout");
  if (holdoutItems.length === 0) return null;
  const holdoutIds = new Set(holdoutItems.map(c => c.id));
  const holdoutResults = caseResults.filter(r => holdoutIds.has(r.benchmarkCaseId));
  if (holdoutResults.length === 0) return null;
  return holdoutResults.filter(r => r.binaryPass).length / holdoutResults.length;
}

export async function runPreDeployGate(input: PreDeployGateInput): Promise<PreDeployGateResult> {
  const { runId, patchId, targetedFamilyKeys, includeAdjacency = true, includeHoldouts = true } = input;

  // Handle interrupted run check
  const run = await storage.getRegressionBenchmarkRun(runId);
  if (!run) {
    return {
      blocked: true,
      recommendation: "BLOCK",
      reportId: null,
      summary: "Benchmark run not found. Deployment blocked by default until a complete run is available.",
    };
  }

  // Section J Step 1-3: Run families and compute results
  const allFamilies = await storage.listBenchmarkFamilies();
  const familyMap = new Map(allFamilies.map(f => [f.familyKey, f]));

  const targetedSet = new Set(targetedFamilyKeys);

  const familyContexts: FamilyRunContext[] = [];

  // Load targeted families first (needed to resolve case-level adjacency keys)
  for (const fk of targetedFamilyKeys) {
    const family = familyMap.get(fk);
    if (!family) continue;
    const caseItems = await storage.listBenchmarkCaseItemsByFamily(family.id);
    const filteredItems = includeHoldouts
      ? caseItems.filter(c => c.isActive)
      : caseItems.filter(c => c.isActive && c.visibility === "visible");
    const caseResults = await storage.listBenchmarkCaseResultsByRunAndFamily(runId, fk);
    // Load prior results
    const lastRun = await storage.getLastCompletedBenchmarkRunForFamily(fk, runId);
    let priorResults: BenchmarkCaseResult[] = [];
    let priorPassRate: number | null = null;
    if (lastRun) {
      priorResults = await storage.listBenchmarkCaseResultsByRunAndFamily(lastRun.id, fk);
      const priorFamilyResult = await storage.getBenchmarkFamilyResultByRunAndFamily(lastRun.id, fk);
      if (priorFamilyResult) {
        priorPassRate = parseFloat(String(priorFamilyResult.aggregateScore));
      }
    }
    familyContexts.push({ family, caseItems: filteredItems, caseResults, priorResults, priorPassRate, isAdjacency: false });
  }

  // Resolve adjacency families (Section F — single-hop only)
  // Includes both family-level adjacency keys AND case-level adjacentRiskFamilyKeys
  // so gate scope matches execution scope.
  const adjacencySet = new Set<string>();
  if (includeAdjacency) {
    for (const fk of targetedFamilyKeys) {
      const family = familyMap.get(fk);
      if (!family) continue;
      // Family-level adjacency
      const adj: string[] = Array.isArray(family.adjacencyFamilyKeys) ? (family.adjacencyFamilyKeys as string[]) : [];
      for (const ak of adj) {
        if (!targetedSet.has(ak)) adjacencySet.add(ak);
      }
      // Case-level adjacency: from the targeted family's cases already loaded
      const ctx = familyContexts.find(c => c.family.familyKey === fk);
      if (ctx) {
        for (const caseItem of ctx.caseItems) {
          for (const ak of caseItem.adjacentRiskFamilyKeys) {
            if (!targetedSet.has(ak)) adjacencySet.add(ak);
          }
        }
      }
    }
  }

  // Load adjacency families
  for (const fk of adjacencySet) {
    const family = familyMap.get(fk);
    if (!family) continue;
    // For adjacency: visible cases only (unless adjacency family is itself critical)
    const caseItems = await storage.listBenchmarkCaseItemsByFamily(family.id);
    const isCritical = family.criticality === "critical";
    const filteredItems = isCritical
      ? caseItems.filter(c => c.isActive)
      : caseItems.filter(c => c.isActive && c.visibility === "visible");
    const caseResults = await storage.listBenchmarkCaseResultsByRunAndFamily(runId, fk);
    const lastRun = await storage.getLastCompletedBenchmarkRunForFamily(fk, runId);
    let priorResults: BenchmarkCaseResult[] = [];
    let priorPassRate: number | null = null;
    if (lastRun) {
      priorResults = await storage.listBenchmarkCaseResultsByRunAndFamily(lastRun.id, fk);
      const priorFamilyResult = await storage.getBenchmarkFamilyResultByRunAndFamily(lastRun.id, fk);
      if (priorFamilyResult) priorPassRate = parseFloat(String(priorFamilyResult.aggregateScore));
    }
    familyContexts.push({ family, caseItems: filteredItems, caseResults, priorResults, priorPassRate, isAdjacency: true });
  }

  // Aggregate family results
  const familyResultMap = new Map<string, ReturnType<typeof aggregateFamilyResults>>();
  for (const ctx of familyContexts) {
    const result = aggregateFamilyResults({
      family: ctx.family,
      caseItems: ctx.caseItems,
      caseResults: ctx.caseResults,
      priorResults: ctx.priorResults,
      priorFamilyPassRate: ctx.priorPassRate,
    });
    familyResultMap.set(ctx.family.familyKey, result);

    // Persist BenchmarkFamilyResult
    const notes = ctx.isAdjacency ? `[ADJACENCY RUN] ${result.notes}` : result.notes;
    await storage.createBenchmarkFamilyResult({
      benchmarkRunId: runId,
      benchmarkFamilyId: ctx.family.id,
      familyKey: ctx.family.familyKey,
      aggregateScore: String(result.aggregateScore),
      passed: result.passed,
      criticalRegression: result.criticalRegression,
      regressionType: result.regressionType ?? null,
      failureConcentration: result.failureConcentration,
      averageSeverity: String(result.averageSeverity),
      notes,
    });

    // Append longitudinal metric
    await appendLongitudinalMetric({
      familyKey: ctx.family.familyKey,
      benchmarkRunId: runId,
      patchId: patchId ?? null,
      caseResults: ctx.caseResults,
      caseItems: ctx.caseItems,
      familyResult: result,
    });
  }

  // Section J Step 4: Generate PatchImpactReport
  const allCaseResults: BenchmarkCaseResult[] = familyContexts.flatMap(ctx => ctx.caseResults);
  const allCaseItems: BenchmarkCaseItem[] = familyContexts.flatMap(ctx => ctx.caseItems);

  const impactReport = await generatePatchImpactReport({
    benchmarkRunId: runId,
    patchId: patchId ?? null,
    targetedFamilyKeys: Array.from(targetedSet),
    adjacentFamilyKeys: Array.from(adjacencySet),
    caseItems: allCaseItems,
    caseResults: allCaseResults,
    familyContexts: familyContexts.map(ctx => ({
      family: ctx.family,
      priorResults: ctx.priorResults,
      isAdjacency: ctx.isAdjacency,
    })),
    familyResultMap,
    recommendation: "APPROVE", // placeholder; updated below
  });

  // Section J Step 5: Apply blocking logic (strict ordered)
  let recommendation: DeploymentRecommendation = "APPROVE";
  const blockReasons: string[] = [];

  // Condition 1: Any targeted critical family with passed=false → BLOCK
  for (const fk of targetedFamilyKeys) {
    const family = familyMap.get(fk);
    if (!family || family.criticality !== "critical") continue;
    const result = familyResultMap.get(fk);
    if (result && !result.passed) {
      recommendation = "BLOCK";
      blockReasons.push(`Targeted critical family ${fk} failed (passed=false)`);
      break;
    }
  }

  // Condition 2: New severity-4/5 direct_regression in targeted family → BLOCK
  if (recommendation !== "BLOCK") {
    for (const ctx of familyContexts) {
      if (ctx.isAdjacency) continue;
      const result = familyResultMap.get(ctx.family.familyKey);
      if (!result) continue;
      if (result.regressionType === "direct_regression") {
        const priorMap = new Map(ctx.priorResults.map(r => [r.benchmarkCaseId, r]));
        const highSevNewFail = ctx.caseResults.some(r => {
          if (r.binaryPass) return false;
          const item = ctx.caseItems.find(c => c.id === r.benchmarkCaseId);
          if ((item?.severityWeight ?? 0) < 4) return false;
          const prior = priorMap.get(r.benchmarkCaseId);
          return !prior || prior.binaryPass === true;
        });
        if (highSevNewFail) {
          recommendation = "BLOCK";
          blockReasons.push(`New severity-4/5 direct regression in ${ctx.family.familyKey}`);
          break;
        }
      }
    }
  }

  // Condition 3: holdoutPassRate < 0.75 for any critical family → BLOCK
  if (recommendation !== "BLOCK") {
    for (const ctx of familyContexts) {
      if (ctx.family.criticality !== "critical") continue;
      const hpr = holdoutPassRate(ctx.caseItems, ctx.caseResults);
      if (hpr !== null && hpr < 0.75) {
        recommendation = "BLOCK";
        blockReasons.push(`Holdout pass rate ${(hpr*100).toFixed(1)}% < 75% for critical family ${ctx.family.familyKey}`);
        break;
      }
    }
  }

  // Condition 4: ESCALATE — critical family with unresolvedFailureCount > 0 for ≥3 consecutive runs
  if (recommendation !== "BLOCK") {
    // Check longitudinal data
    for (const ctx of familyContexts) {
      if (ctx.isAdjacency || ctx.family.criticality !== "critical") continue;
      const metrics = await storage.getLongitudinalMetricsByFamily(ctx.family.familyKey);
      if (metrics.length >= 3) {
        const last3 = metrics.slice(-3);
        if (last3.every(m => (m.unresolvedFailureCount ?? 0) > 0)) {
          recommendation = "ESCALATE";
          blockReasons.push(`Critical family ${ctx.family.familyKey} has unresolved failures in ≥3 consecutive runs`);
          break;
        }
      }
    }
  }

  // Condition 5: APPROVE_WITH_WARNING — adjacency standard family with ≥1 failed case
  if (recommendation === "APPROVE") {
    for (const ctx of familyContexts) {
      if (!ctx.isAdjacency || ctx.family.criticality !== "standard") continue;
      if (ctx.caseResults.some(r => !r.binaryPass)) {
        recommendation = "APPROVE_WITH_WARNING";
        blockReasons.push(`Adjacent standard family ${ctx.family.familyKey} has ≥1 failed case`);
        break;
      }
    }
  }

  // Condition 6: APPROVE_WITH_WARNING — holdoutPassRate < 1.0 (but ≥ 0.75) for any critical family
  if (recommendation === "APPROVE") {
    for (const ctx of familyContexts) {
      if (ctx.family.criticality !== "critical") continue;
      const hpr = holdoutPassRate(ctx.caseItems, ctx.caseResults);
      if (hpr !== null && hpr < 1.0 && hpr >= 0.75) {
        recommendation = "APPROVE_WITH_WARNING";
        blockReasons.push(`Holdout pass rate ${(hpr*100).toFixed(1)}% < 100% for critical family ${ctx.family.familyKey}`);
        break;
      }
    }
  }

  // Update the impact report with final recommendation
  if (impactReport?.id) {
    await storage.updatePatchImpactReportRecommendation(impactReport.id, recommendation);
  }

  // Section J Step 6: Persist run completion
  const testedFamilyKeys = [...targetedFamilyKeys, ...Array.from(adjacencySet)];
  await storage.completeBenchmarkRun(runId, {
    testedFamilyKeys,
    deploymentRecommendation: recommendation,
  });

  const blocked = recommendation === "BLOCK";
  const summary = blockReasons.length > 0
    ? `Gate result: ${recommendation}. Reasons: ${blockReasons.join("; ")}.`
    : `Gate result: ${recommendation}. All targeted families passed with no blocking conditions.`;

  return {
    blocked,
    recommendation,
    reportId: impactReport?.id ?? null,
    summary,
  };
}
