/**
 * Historical filename retained to avoid broad import-path churn.
 * This module validates the unified benchmark report used by the static release gate.
 * It never launches an order or provider call.
 */
import { createHash } from "node:crypto";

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

  const isCurrentUnifiedSchema = report.schemaVersion === "2.1.0" || manifest?.schemaVersion === "2.1.0";
  if (isCurrentUnifiedSchema) {
    validateDurableCompletion({ report, manifest, source, config, errors });
  }

  return { valid: errors.length === 0, errors };
}

function validateDurableCompletion(input: {
  report: Record<string, any>;
  manifest: Record<string, any> | null;
  source: Record<string, any> | null;
  config: Record<string, any> | null;
  errors: string[];
}): void {
  const durable = record(input.report.durability);
  const manifestDurability = record(input.manifest?.durability);
  const artifacts = Array.isArray(durable?.artifacts) ? durable.artifacts : null;
  if (!durable || durable.schemaVersion !== "1.0.0" || durable.status !== "completed") {
    input.errors.push("durable logical run completion receipt is missing or incomplete");
    return;
  }
  if (durable.ownershipState !== "completion_sealed") {
    input.errors.push("durable logical run remains concurrently ownable or unsealed");
  }
  if (durable.runId !== input.report.runId || durable.runId !== input.manifest?.runId) {
    input.errors.push("durable logical run identity does not match the report and manifest");
  }
  if (manifestDurability?.version !== "1.0.0" ||
    manifestDurability?.completionStatus !== "completed" ||
    manifestDurability?.resumed !== durable.resumed) {
    input.errors.push("manifest durable completion/resume state is inconsistent");
  }
  if (input.manifest?.authorityHash !== durable.authorityHash || !isSha(durable.authorityHash)) {
    input.errors.push("durable authority hash is missing or inconsistent");
  }
  if (!input.manifest || sha256(stableJson(input.manifest)) !== durable.manifestHash) {
    input.errors.push("durable manifest hash does not match the embedded manifest");
  }
  const tracked = record(input.manifest?.trackedBenchmarkSourceHashes);
  if (!tracked || Object.keys(tracked).length === 0 ||
    Object.values(tracked).some((value) => !isSha(value))) {
    input.errors.push("tracked benchmark source hashes are missing or invalid");
  } else {
    const expectedAuthorityHash = sha256(stableJson({
      commitHash: input.manifest?.commitHash,
      tree: input.source?.tree,
      sourceFingerprint: input.source?.sourceFingerprint,
      trackedBenchmarkSourceHashes: tracked,
      fixtureCatalogHash: input.manifest?.fixtureCatalogHash,
      methodologyIdentity: input.manifest?.methodologyIdentity,
      judgeAuthority: input.manifest?.judgeAuthority,
      config: input.config,
      logicalRunId: input.manifest?.runId,
    }));
    if (expectedAuthorityHash !== durable.authorityHash) {
      input.errors.push("durable authority-bearing inputs do not match the sealed authority hash");
    }
  }
  if (!artifacts ||
    artifacts.length !== Number(durable.cellCount) ||
    artifacts.some((item) => {
      const artifact = record(item);
      return !artifact ||
        typeof artifact.cellId !== "string" ||
        (artifact.kind !== "order" && artifact.kind !== "judge") ||
        !isSha(artifact.artifactHash);
    })) {
    input.errors.push("durable cell artifact receipts are missing or invalid");
  } else {
    const ids = artifacts.map((item) => String((item as Record<string, unknown>).cellId));
    if (new Set(ids).size !== ids.length) input.errors.push("durable cell artifact receipts contain duplicate identities");
    const orderCount = artifacts.filter((item) => record(item)?.kind === "order").length;
    const judgeCount = artifacts.filter((item) => record(item)?.kind === "judge").length;
    if (orderCount !== Number(durable.completedCellCount) || judgeCount !== Number(durable.judgedPanelCount)) {
      input.errors.push("durable completion counts do not match the sealed cell receipts");
    }
    if (Number(record(input.report.judgeSummary)?.totalPanels) !== judgeCount) {
      input.errors.push("durable judge cell count does not match the benchmark report");
    }
  }
  const canonicalCompletion = { ...durable };
  delete canonicalCompletion.completionHash;
  if (!isSha(durable.completionHash) || sha256(stableJson(canonicalCompletion)) !== durable.completionHash) {
    input.errors.push("durable completion receipt hash is invalid");
  }
  const completedAt = Date.parse(String(durable.completedAtIso ?? ""));
  const generatedAt = Date.parse(String(input.report.generatedAtIso ?? ""));
  if (!Number.isFinite(completedAt) || !Number.isFinite(generatedAt) || completedAt > generatedAt) {
    input.errors.push("durable completion timestamp is invalid");
  }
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

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(",")}}`;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function isSha(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}
