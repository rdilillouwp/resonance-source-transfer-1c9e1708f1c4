/**
 * Historical filename retained to avoid broad import-path churn.
 * This module validates the unified benchmark report used by the static release gate.
 * It never launches an order or provider call.
 */
export interface ValidatedUnifiedBenchmarkAssessment {
  valid: boolean;
  errors: string[];
}

export function assessValidatedUnifiedBenchmarkManifest(input: {
  receipt: unknown;
  expectedHead: string;
  expectedTree: string;
  expectedSourceFingerprint: string;
  expectedBaseUrl: string;
  nowMs: number;
  maxAgeMs: number;
}): ValidatedUnifiedBenchmarkAssessment {
  const report = record(input.receipt);
  if (!report) return { valid: false, errors: ["unified benchmark report is missing or not an object"] };
  const errors: string[] = [];
  const manifest = record(report.manifest);
  const source = record(manifest?.sourceIdentity);
  const opening = record(manifest?.openingInspection);
  const runtimeContract = record(manifest?.runtimeContract);
  const integrity = record(report.integrity);
  const failures = record(report.failures);
  const judgeSummary = record(report.judgeSummary);
  const historicalComparison = record(report.historicalComparison);
  const config = record(manifest?.config);

  if (manifest?.commitHash !== input.expectedHead) errors.push("benchmark commit does not match release HEAD");
  if (source?.head !== input.expectedHead || source?.tree !== input.expectedTree || source?.sourceFingerprint !== input.expectedSourceFingerprint) {
    errors.push("benchmark source identity does not match the release source");
  }
  if (source?.workingTreeDirty !== false) errors.push("benchmark source was dirty");
  if (opening?.status !== "passed" || opening?.required !== true) errors.push("opening inspection did not pass");
  if (runtimeContract?.sameRuntimePathForEveryResonanceOrder !== true || runtimeContract?.resonanceEntryPoint !== "/api/public/run") {
    errors.push("benchmark did not prove the normal public runtime path");
  }
  if (integrity?.allResonanceOrdersUsedNormalRuntimePath !== true) errors.push("not every RESONANCE order used the normal runtime path");
  if (integrity?.authoritativeJudging !== true) errors.push("benchmark judging was not authoritative dual-judge judging");
  if (Number(judgeSummary?.diagnosticPanels ?? 0) !== 0 || Number(judgeSummary?.failedPanels ?? 0) !== 0) {
    errors.push("benchmark contains diagnostic or failed judge panels");
  }
  for (const stage of ["pre_order", "kitchen", "judging", "reporting"] as const) {
    if (Number(failures?.[stage] ?? 0) !== 0) errors.push(`benchmark contains ${stage} failures`);
  }
  const historicalStatus = historicalComparison?.status;
  if (historicalStatus === "exact_match") {
    // Direct historical deltas are allowed only when methodology identity matches.
  } else if (historicalStatus === "no_baseline" || historicalStatus === "prompt_continuity_only") {
    const deltas = record(historicalComparison?.deltas);
    if (!deltas || Object.values(deltas).some((value) => value !== null)) {
      errors.push("non-comparable historical methodology must expose null deltas");
    }
    if (historicalStatus === "prompt_continuity_only") {
      const mismatches = historicalComparison?.methodologyMismatches;
      if (!Array.isArray(mismatches) || mismatches.length === 0) {
        errors.push("prompt-continuity-only comparison must identify methodology mismatches");
      }
    }
  } else {
    errors.push("historical methodology status is missing or invalid");
  }
  if (typeof config?.baseUrl !== "string" || normalizeBaseUrl(config.baseUrl) !== normalizeBaseUrl(input.expectedBaseUrl)) {
    errors.push("benchmark base URL does not match the release target");
  }

  const generatedAt = Date.parse(String(report.generatedAtIso ?? manifest?.createdAtIso ?? ""));
  if (!Number.isFinite(generatedAt)) errors.push("benchmark generation timestamp is invalid");
  else if (generatedAt > input.nowMs || input.nowMs - generatedAt > input.maxAgeMs) errors.push("benchmark report is stale");

  return { valid: errors.length === 0, errors };
}

/** Compatibility alias for callers not yet renamed. */
export const assessValidatedOfficialBenchmarkReceipt = assessValidatedUnifiedBenchmarkManifest;

function record(value: unknown): Record<string, any> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, any>
    : null;
}

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/$/, "");
}
