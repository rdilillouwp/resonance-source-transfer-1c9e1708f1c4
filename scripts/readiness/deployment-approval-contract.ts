import { createHash, timingSafeEqual } from "node:crypto";
import { assessValidatedUnifiedBenchmarkManifest } from "../release-gate-canary-contract";
export { assessValidatedUnifiedBenchmarkManifest };

export const DEPLOYMENT_APPROVAL_SCHEMA_VERSION = 3 as const;
export const DEPLOYMENT_APPROVAL_KIND = "exact_head_deployment_approval" as const;
export const DEPLOYMENT_APPROVAL_DECISION = "APPROVED_FOR_DEPLOY_BUILD" as const;
export const DEFAULT_DEPLOYMENT_APPROVAL_MAX_AGE_MS = 6 * 60 * 60_000;
export const DEFAULT_VALIDATED_UNIFIED_BENCHMARK_MAX_AGE_MS = 6 * 60 * 60_000;
export const DEFAULT_VALIDATED_OFFICIAL_BENCHMARK_MAX_AGE_MS = DEFAULT_VALIDATED_UNIFIED_BENCHMARK_MAX_AGE_MS;
export const DEFAULT_DEPLOYMENT_APPROVAL_RECEIPT_PATH = ".local/readiness/CURRENT_DEPLOYMENT_APPROVAL.json";

export interface DeploymentApprovalReceiptPayload {
  schema_version: typeof DEPLOYMENT_APPROVAL_SCHEMA_VERSION;
  kind: typeof DEPLOYMENT_APPROVAL_KIND;
  decision: typeof DEPLOYMENT_APPROVAL_DECISION;
  generated_at: string;
  expires_at: string;
  git_head: string;
  git_tree: string;
  source_fingerprint: string;
  working_tree_dirty: false;
  readiness: { overall_status: "READY_FOR_OWNER_REVIEW"; static_gates: "PASS"; release_gate: "PASS" };
  validated_unified_benchmark: { manifest_path: string; manifest_sha256: string; base_url: string; max_age_ms: number };
}
export interface DeploymentApprovalReceipt extends DeploymentApprovalReceiptPayload { receipt_sha256: string }
export interface DeploymentApprovalAssessment { valid: boolean; errors: string[] }
interface SourceIdentity { head: string; tree: string; sourceFingerprint: string; dirty: boolean }

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(",")}}`;
}
function sha256Text(value: string): string { return createHash("sha256").update(value).digest("hex") }
function isSha(value: unknown): value is string { return typeof value === "string" && /^[0-9a-f]{64}$/.test(value) }
function equalSha(left: string, right: string): boolean {
  return isSha(left) && isSha(right) && timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}
export function isSafeRepoRelativeEvidencePath(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !value.includes("\0") && !value.includes("\\") &&
    !value.startsWith("/") && !/^[A-Za-z]:\//.test(value) &&
    value.split("/").every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}
export function isSafeDeploymentApprovalReceiptPath(value: unknown): value is string {
  return isSafeRepoRelativeEvidencePath(value) && (value.startsWith("artifacts/readiness/") || value.startsWith(".local/readiness/"));
}
export function deploymentApprovalPayloadSha256(payload: unknown): string { return sha256Text(stableJson(payload)) }
export function releaseGateOutputIsAuthoritativePass(exitCode: number, stdout: string, stderr: string): boolean {
  if (exitCode !== 0) return false;
  const plain = `${stdout}\n${stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
  return /^\s*VERDICT:\s+RELEASE_READY\s*$/m.test(plain) && !/RELEASE_READY_WITH_LIMITATIONS/.test(plain);
}

export function createDeploymentApprovalReceipt(input: {
  source: SourceIdentity;
  generatedAtMs: number;
  expiresAtMs: number;
  unifiedBenchmarkManifest: unknown;
  unifiedBenchmarkManifestPath: string;
  unifiedBenchmarkManifestSha256: string;
  unifiedBenchmarkBaseUrl: string;
  unifiedBenchmarkMaxAgeMs: number;
  maxApprovalLifetimeMs: number;
}): DeploymentApprovalReceipt {
  const payload: DeploymentApprovalReceiptPayload = {
    schema_version: DEPLOYMENT_APPROVAL_SCHEMA_VERSION,
    kind: DEPLOYMENT_APPROVAL_KIND,
    decision: DEPLOYMENT_APPROVAL_DECISION,
    generated_at: new Date(input.generatedAtMs).toISOString(),
    expires_at: new Date(input.expiresAtMs).toISOString(),
    git_head: input.source.head,
    git_tree: input.source.tree,
    source_fingerprint: input.source.sourceFingerprint,
    working_tree_dirty: false,
    readiness: { overall_status: "READY_FOR_OWNER_REVIEW", static_gates: "PASS", release_gate: "PASS" },
    validated_unified_benchmark: {
      manifest_path: input.unifiedBenchmarkManifestPath,
      manifest_sha256: input.unifiedBenchmarkManifestSha256,
      base_url: input.unifiedBenchmarkBaseUrl,
      max_age_ms: input.unifiedBenchmarkMaxAgeMs,
    },
  };
  const receipt = { ...payload, receipt_sha256: deploymentApprovalPayloadSha256(payload) };
  const assessment = assessDeploymentApprovalReceipt({
    receipt,
    unifiedBenchmarkManifest: input.unifiedBenchmarkManifest,
    actualUnifiedBenchmarkManifestSha256: input.unifiedBenchmarkManifestSha256,
    currentSource: input.source,
    nowMs: input.generatedAtMs,
    maxApprovalLifetimeMs: input.maxApprovalLifetimeMs,
    expectedUnifiedBenchmarkMaxAgeMs: input.unifiedBenchmarkMaxAgeMs,
  });
  if (!assessment.valid) throw new Error(`Refusing to mint invalid deployment approval: ${assessment.errors.join("; ")}`);
  return receipt;
}

export function assessDeploymentApprovalReceipt(input: {
  receipt: unknown;
  unifiedBenchmarkManifest: unknown;
  actualUnifiedBenchmarkManifestSha256: string | null;
  currentSource: SourceIdentity;
  nowMs: number;
  maxApprovalLifetimeMs: number;
  expectedUnifiedBenchmarkMaxAgeMs: number;
}): DeploymentApprovalAssessment {
  const receipt = record(input.receipt);
  if (!receipt) return { valid: false, errors: ["deployment approval receipt is missing or not an object"] };
  const errors: string[] = [];
  if (receipt.schema_version !== DEPLOYMENT_APPROVAL_SCHEMA_VERSION) errors.push("deployment approval schema_version is invalid");
  if (receipt.kind !== DEPLOYMENT_APPROVAL_KIND || receipt.decision !== DEPLOYMENT_APPROVAL_DECISION) errors.push("deployment approval kind or decision is invalid");
  if (receipt.working_tree_dirty !== false || input.currentSource.dirty) errors.push("deployment approval source is dirty");
  if (receipt.git_head !== input.currentSource.head || receipt.git_tree !== input.currentSource.tree || receipt.source_fingerprint !== input.currentSource.sourceFingerprint) errors.push("deployment approval source does not match current source");
  const readiness = record(receipt.readiness);
  if (readiness?.overall_status !== "READY_FOR_OWNER_REVIEW" || readiness.static_gates !== "PASS" || readiness.release_gate !== "PASS") errors.push("deployment approval readiness is not fully passed");
  const generated = Date.parse(String(receipt.generated_at ?? ""));
  const expires = Date.parse(String(receipt.expires_at ?? ""));
  if (!Number.isFinite(generated) || !Number.isFinite(expires) || expires <= generated || input.nowMs < generated || input.nowMs > expires || expires - generated > input.maxApprovalLifetimeMs) errors.push("deployment approval lifetime is invalid");
  const supplied = receipt.receipt_sha256;
  if (!isSha(supplied)) errors.push("deployment approval receipt_sha256 is invalid");
  else {
    const { receipt_sha256: _ignored, ...payload } = receipt;
    if (!equalSha(supplied, deploymentApprovalPayloadSha256(payload))) errors.push("deployment approval receipt_sha256 does not match payload");
  }
  const benchmark = record(receipt.validated_unified_benchmark);
  if (!benchmark || !isSafeRepoRelativeEvidencePath(benchmark.manifest_path) || !isSha(benchmark.manifest_sha256) ||
      typeof benchmark.base_url !== "string" || benchmark.max_age_ms !== input.expectedUnifiedBenchmarkMaxAgeMs) {
    errors.push("validated unified benchmark linkage is invalid");
  }
  if (!input.actualUnifiedBenchmarkManifestSha256 || !isSha(input.actualUnifiedBenchmarkManifestSha256) ||
      (isSha(benchmark?.manifest_sha256) && !equalSha(benchmark.manifest_sha256, input.actualUnifiedBenchmarkManifestSha256))) {
    errors.push("validated unified benchmark bytes are missing or hash-mismatched");
  }
  if (benchmark && typeof benchmark.base_url === "string") {
    const assessment = assessValidatedUnifiedBenchmarkManifest({
      receipt: input.unifiedBenchmarkManifest,
      expectedHead: input.currentSource.head,
      expectedTree: input.currentSource.tree,
      expectedSourceFingerprint: input.currentSource.sourceFingerprint,
      expectedBaseUrl: benchmark.base_url,
      nowMs: input.nowMs,
      maxAgeMs: input.expectedUnifiedBenchmarkMaxAgeMs,
    });
    errors.push(...assessment.errors.map((error) => `validated unified benchmark: ${error}`));
  }
  return { valid: errors.length === 0, errors };
}
