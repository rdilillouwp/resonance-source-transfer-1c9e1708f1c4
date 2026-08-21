#!/usr/bin/env tsx
/** Offline deployment-build lock: validates current source + readiness receipt. */
import * as fs from "node:fs";
import * as path from "node:path";
import {
  DEFAULT_DEPLOYMENT_APPROVAL_MAX_AGE_MS,
  DEFAULT_DEPLOYMENT_APPROVAL_RECEIPT_PATH,
  DEFAULT_VALIDATED_OFFICIAL_BENCHMARK_MAX_AGE_MS,
  assessDeploymentApprovalReceipt,
  isSafeDeploymentApprovalReceiptPath,
  isSafeRepoRelativeEvidencePath,
} from "./readiness/deployment-approval-contract";
import {
  getGitProvenance,
  readJson,
  repoRoot,
  sha256File,
} from "./readiness/common";

function positivePolicyMs(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  const parsed = raw ? Number(raw) : fallback;
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive number of milliseconds`);
  }
  return parsed;
}

function resolveInsideRepository(root: string, relative: string): string {
  if (!isSafeRepoRelativeEvidencePath(relative)) {
    throw new Error(`Unsafe repository-relative evidence path: ${JSON.stringify(relative)}`);
  }
  const absolute = path.resolve(root, relative);
  const boundary = `${path.resolve(root)}${path.sep}`;
  if (!absolute.startsWith(boundary)) throw new Error(`Evidence path escapes repository: ${relative}`);
  return absolute;
}

const root = repoRoot();
const receiptRelative = process.env.RESONANCE_DEPLOYMENT_APPROVAL_RECEIPT?.trim()
  || DEFAULT_DEPLOYMENT_APPROVAL_RECEIPT_PATH;
if (!isSafeDeploymentApprovalReceiptPath(receiptRelative)) {
  throw new Error(
    "RESONANCE_DEPLOYMENT_APPROVAL_RECEIPT must remain under artifacts/readiness/ or .local/readiness/",
  );
}
const receiptPath = resolveInsideRepository(root, receiptRelative);
const approvalMaxAgeMs = positivePolicyMs(
  "RESONANCE_DEPLOYMENT_APPROVAL_MAX_AGE_MS",
  DEFAULT_DEPLOYMENT_APPROVAL_MAX_AGE_MS,
);
const benchmarkMaxAgeMs = positivePolicyMs(
  "RESONANCE_RELEASE_BENCHMARK_MAX_AGE_MS",
  DEFAULT_VALIDATED_OFFICIAL_BENCHMARK_MAX_AGE_MS,
);
if (approvalMaxAgeMs > DEFAULT_DEPLOYMENT_APPROVAL_MAX_AGE_MS) {
  throw new Error("RESONANCE_DEPLOYMENT_APPROVAL_MAX_AGE_MS cannot exceed six hours");
}
if (benchmarkMaxAgeMs > DEFAULT_VALIDATED_OFFICIAL_BENCHMARK_MAX_AGE_MS) {
  throw new Error("RESONANCE_RELEASE_BENCHMARK_MAX_AGE_MS cannot exceed six hours for deploy approval");
}

if (!fs.existsSync(receiptPath)) {
  throw new Error(
    `[DEPLOYMENT_APPROVAL_MISSING] ${receiptRelative}. ` +
    "Run the full current-HEAD readiness command successfully before deploying.",
  );
}

const receipt = readJson<Record<string, unknown>>(receiptPath);
const benchmark = receipt.validated_official_benchmark;
const benchmarkRelative = benchmark !== null && typeof benchmark === "object" && !Array.isArray(benchmark)
  ? (benchmark as Record<string, unknown>).manifest_path
  : null;
if (!isSafeRepoRelativeEvidencePath(benchmarkRelative)) {
  throw new Error("[DEPLOYMENT_APPROVAL_INVALID] receipt has no safe validated official benchmark path");
}
const benchmarkPath = resolveInsideRepository(root, benchmarkRelative);
const benchmarkExists = fs.existsSync(benchmarkPath) && fs.statSync(benchmarkPath).isFile();
const benchmarkManifest = benchmarkExists ? readJson<unknown>(benchmarkPath) : null;
const benchmarkManifestSha256 = benchmarkExists ? sha256File(benchmarkPath) : null;
const provenance = getGitProvenance(root);

const assessment = assessDeploymentApprovalReceipt({
  receipt,
    officialBenchmarkManifest: benchmarkManifest,
    actualOfficialBenchmarkManifestSha256: benchmarkManifestSha256,
  currentSource: provenance,
  nowMs: Date.now(),
  maxApprovalLifetimeMs: approvalMaxAgeMs,
    expectedOfficialBenchmarkMaxAgeMs: benchmarkMaxAgeMs,
});
if (!assessment.valid) {
  throw new Error(`[DEPLOYMENT_APPROVAL_INVALID]\n- ${assessment.errors.join("\n- ")}`);
}

process.stdout.write(
  `[DEPLOYMENT_APPROVAL_PASS] head=${provenance.head} tree=${provenance.tree} ` +
  `receipt=${receiptRelative} official_benchmark=${benchmarkRelative}\n`,
);
