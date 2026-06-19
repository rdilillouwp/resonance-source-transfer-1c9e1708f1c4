import { nanoid } from "nanoid";
import { OPENAI_DEFAULT_MODEL } from "../runtime/providers/model-defaults";
import { storage } from "../../storage";
import type { BenchmarkFamily, BenchmarkCaseItem, InsertBenchmarkCaseResult, InsertBenchmarkCaseItem } from "../../../shared/schema";
import { runSingleCase } from "./case-runner";
import { aggregateFamilyResults } from "./family-aggregator";

type SeedCaseItem = Omit<InsertBenchmarkCaseItem, "familyId"> & { familyKey: string };

export interface BenchmarkRunOptions {
  patchId?: string;
  targetedFamilyKeys?: string[];
  model?: string;
  triggerType?: "manual" | "pre_deploy" | "scheduled";
  runAllFamilies?: boolean;
  includeHoldouts?: boolean;
}

export async function ensureBenchmarkDataSeeded(): Promise<void> {
  const existing = await storage.getBenchmarkFamilies();
  if (existing.length > 0) return;

  const { BENCHMARK_FAMILIES } = await import("./seed/families");
  const { SEED_CASES: BENCHMARK_CASE_ITEMS } = await import("./seed/cases");

  const familyKeyToId = new Map<string, number>();

  for (const fam of BENCHMARK_FAMILIES) {
    const created = await storage.createBenchmarkFamily(fam);
    familyKeyToId.set(created.familyKey, created.id);
  }

  for (const rawItem of BENCHMARK_CASE_ITEMS as SeedCaseItem[]) {
    const { familyKey, ...item } = rawItem;
    const resolvedFamilyId = familyKeyToId.get(familyKey);
    if (!resolvedFamilyId) continue;
    await storage.createBenchmarkCaseItem({ ...item, familyId: resolvedFamilyId });
  }
}

/**
 * Execute benchmark cases for a family and persist BenchmarkCaseResult rows.
 * Returns the list of case results (DB rows) after execution.
 */
async function executeFamilyCases(
  runId: number,
  family: BenchmarkFamily,
  caseItems: BenchmarkCaseItem[],
  model: string,
): Promise<void> {
  for (const caseItem of caseItems) {
    try {
      const runOutput = await runSingleCase({ caseItem, model, isBenchmarkRun: true });
      const insertRow: InsertBenchmarkCaseResult = {
        benchmarkRunId: runId,
        benchmarkCaseId: caseItem.id,
        familyKey: family.familyKey,
        rawOutput: runOutput.rawOutput,
        traceData: runOutput.traceData,
        binaryPass: runOutput.binaryPass,
        weightedScore: String(runOutput.weightedScore),
        failedChecks: runOutput.failedChecks,
        matchedFailureCodes: runOutput.matchedFailureCodes,
        severityAdjustedPenalty: String(runOutput.severityAdjustedPenalty),
        notes: runOutput.notes,
      };
      await storage.createBenchmarkCaseResult(insertRow);
    } catch (err) {
      // Persist failed run as a failed case result so aggregation still works.
      // All structural checks fail on execution error; penalty = max severity multiplier.
      const ALL_CHECKS = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10"];
      const insertRow: InsertBenchmarkCaseResult = {
        benchmarkRunId: runId,
        benchmarkCaseId: caseItem.id,
        familyKey: family.familyKey,
        rawOutput: "",
        traceData: { error: String(err) },
        binaryPass: false,
        weightedScore: "0.0000",
        failedChecks: ALL_CHECKS,
        matchedFailureCodes: [],
        severityAdjustedPenalty: "1.0000",
        notes: { error: String(err), executionFailed: true },
      };
      await storage.createBenchmarkCaseResult(insertRow);
    }
  }
}

export async function runBenchmarkHarness(options: BenchmarkRunOptions = {}) {
  await ensureBenchmarkDataSeeded();

  const {
    patchId = null,
    triggerType = "manual",
    runAllFamilies = false,
    includeHoldouts = false,
    model = OPENAI_DEFAULT_MODEL,
  } = options;

  const allFamilies = await storage.getBenchmarkFamilies();
  const allCases = await storage.getBenchmarkCaseItems();

  let targetedFamilyKeys = options.targetedFamilyKeys ?? [];
  if (targetedFamilyKeys.length === 0 || runAllFamilies) {
    targetedFamilyKeys = allFamilies.filter(f => f.isActive).map(f => f.familyKey);
  }

  const runKey = `run-${nanoid(10)}-${Date.now()}`;
  const benchmarkRun = await storage.createRegressionBenchmarkRun({
    runKey,
    patchId: patchId ?? undefined,
    triggerType,
    targetedFamilyKeys,
    startedAt: new Date(),
  });

  const runId = benchmarkRun.id;
  const familyMap = new Map(allFamilies.map(f => [f.familyKey, f]));
  const casesByFamily = new Map<string, BenchmarkCaseItem[]>();
  for (const c of allCases) {
    const fam = allFamilies.find(f => f.id === c.familyId);
    if (!fam) continue;
    const arr = casesByFamily.get(fam.familyKey) ?? [];
    arr.push(c);
    casesByFamily.set(fam.familyKey, arr);
  }

  // Step 1: Execute targeted family cases
  const shouldIncludeHoldouts = triggerType === "pre_deploy" || includeHoldouts;
  for (const fk of targetedFamilyKeys) {
    const family = familyMap.get(fk);
    if (!family) continue;
    const familyCases = (casesByFamily.get(fk) ?? []).filter(c => c.isActive);
    const casesToRun = shouldIncludeHoldouts
      ? familyCases
      : familyCases.filter(c => c.visibility === "visible");
    await executeFamilyCases(runId, family, casesToRun, model);
  }

  // Step 2: Resolve and execute adjacency families (single-hop, visible cases only)
  const adjacencySet = new Set<string>();
  for (const fk of targetedFamilyKeys) {
    const family = familyMap.get(fk);
    if (!family) continue;
    const adj: string[] = Array.isArray(family.adjacencyFamilyKeys) ? family.adjacencyFamilyKeys as string[] : [];
    for (const ak of adj) {
      if (!targetedFamilyKeys.includes(ak)) adjacencySet.add(ak);
    }
    // Also include adjacencies declared at case level
    for (const c of casesByFamily.get(fk) ?? []) {
      for (const ak of c.adjacentRiskFamilyKeys) {
        if (!targetedFamilyKeys.includes(ak)) adjacencySet.add(ak);
      }
    }
  }

  for (const fk of adjacencySet) {
    const family = familyMap.get(fk);
    if (!family) continue;
    const familyCases = (casesByFamily.get(fk) ?? []).filter(c => c.isActive);
    // For critical adjacency families: run all including holdout; for others: visible only
    const isCritical = family.criticality === "critical";
    const casesToRun = isCritical
      ? familyCases
      : familyCases.filter(c => c.visibility === "visible");
    await executeFamilyCases(runId, family, casesToRun, model);
  }

  // Step 3: Delegate to pre-deploy gate for aggregation, gating, and reporting
  const { runPreDeployGate } = await import("./pre-deploy-gate");
  const result = await runPreDeployGate({
    runId,
    patchId,
    targetedFamilyKeys,
    includeAdjacency: true,
    includeHoldouts: shouldIncludeHoldouts,
  });

  return {
    benchmarkRunId: runId,
    runKey,
    ...result,
  };
}

export async function getBenchmarkStatus() {
  const families = await storage.getBenchmarkFamilies();
  const cases = await storage.getBenchmarkCaseItems();
  const runs = await storage.listRegressionBenchmarkRuns();
  const reports = await storage.listPatchImpactReports();
  const promotions = await storage.listFailurePromotionRecords();

  return {
    families: families.length,
    activeFamilies: families.filter(f => f.isActive).length,
    cases: cases.length,
    activeCases: cases.filter(c => c.isActive).length,
    runs: runs.length,
    reports: reports.length,
    promotions: promotions.length,
  };
}
