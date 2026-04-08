import type { BenchmarkFamily, BenchmarkCaseItem, BenchmarkCaseResult } from "../../../shared/schema";
import type { CaseRunOutput } from "./case-runner";
import { runSingleCase } from "./case-runner";
import { aggregateFamilyResults, type FamilyAggregationResult } from "./family-aggregator";

export interface AdjacencyRunResult {
  adjacentFamilyKey: string;
  familyResult: FamilyAggregationResult;
  caseResults: CaseRunOutput[];
  holdoutPassRate: number;
  adjacencyDamaged: boolean;
}

function caseRunOutputToCaseResult(
  r: CaseRunOutput,
  caseItem: BenchmarkCaseItem,
  familyKey: string,
): BenchmarkCaseResult {
  return {
    id: 0,
    benchmarkRunId: 0,
    benchmarkCaseId: caseItem.id,
    familyKey,
    rawOutput: r.rawOutput,
    traceData: r.traceData as unknown,
    binaryPass: r.binaryPass,
    weightedScore: String(r.weightedScore),
    failedChecks: r.failedChecks,
    matchedFailureCodes: r.matchedFailureCodes,
    severityAdjustedPenalty: String(r.severityAdjustedPenalty),
    notes: r.notes as unknown,
    createdAt: new Date(),
  };
}

export async function runAdjacencyTests(
  targetedFamilyKeys: string[],
  allFamilies: BenchmarkFamily[],
  allCases: BenchmarkCaseItem[],
  model: string = "gpt-4.1",
): Promise<AdjacencyRunResult[]> {
  const familyMap = new Map(allFamilies.map(f => [f.familyKey, f]));
  const casesByFamily = new Map<string, BenchmarkCaseItem[]>();

  for (const c of allCases) {
    const family = allFamilies.find(f => f.id === c.familyId);
    if (!family) continue;
    const arr = casesByFamily.get(family.familyKey) ?? [];
    arr.push(c);
    casesByFamily.set(family.familyKey, arr);
  }

  const adjacentFamilyKeys = new Set<string>();
  for (const key of targetedFamilyKeys) {
    const family = familyMap.get(key);
    if (!family) continue;
    // Family-level adjacency
    for (const adjKey of (family.adjacencyFamilyKeys as string[])) {
      if (!targetedFamilyKeys.includes(adjKey)) {
        adjacentFamilyKeys.add(adjKey);
      }
    }
    // Case-level adjacency
    for (const c of allCases) {
      const cFamily = allFamilies.find(f => f.id === c.familyId);
      if (cFamily?.familyKey !== key) continue;
      for (const adjKey of c.adjacentRiskFamilyKeys) {
        if (!targetedFamilyKeys.includes(adjKey)) {
          adjacentFamilyKeys.add(adjKey);
        }
      }
    }
  }

  const results: AdjacencyRunResult[] = [];

  for (const adjKey of adjacentFamilyKeys) {
    const adjFamily = familyMap.get(adjKey);
    if (!adjFamily) continue;

    const adjCases = (casesByFamily.get(adjKey) ?? []).filter(c => c.isActive);
    if (adjCases.length === 0) continue;

    const holdoutCases = adjCases.filter(c => c.visibility === "holdout");
    const casesToRun = holdoutCases.length > 0 ? holdoutCases : adjCases.slice(0, Math.ceil(adjCases.length * 0.5));
    const caseOutputs: { output: CaseRunOutput; item: BenchmarkCaseItem }[] = [];

    for (const c of casesToRun) {
      const output = await runSingleCase({ caseItem: c, model, isBenchmarkRun: true });
      caseOutputs.push({ output, item: c });
    }

    const dbStyleResults = caseOutputs.map(({ output, item }) =>
      caseRunOutputToCaseResult(output, item, adjKey)
    );
    const familyResult = aggregateFamilyResults({
      family: adjFamily,
      caseItems: casesToRun,
      caseResults: dbStyleResults,
    });
    const caseResults = caseOutputs.map(x => x.output);
    const passCount = caseResults.filter(r => r.binaryPass).length;
    const holdoutPassRate = caseResults.length > 0 ? passCount / caseResults.length : 1.0;

    results.push({
      adjacentFamilyKey: adjKey,
      familyResult,
      caseResults,
      holdoutPassRate,
      adjacencyDamaged: holdoutPassRate < 0.75 || familyResult.criticalRegression,
    });
  }

  return results;
}
