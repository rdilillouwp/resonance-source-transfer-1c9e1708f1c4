import { createHash, timingSafeEqual } from "node:crypto";
import { assessValidatedCanaryManifest } from "../release-gate-canary-contract";

export const DEPLOYMENT_APPROVAL_SCHEMA_VERSION = 1 as const;
export const DEPLOYMENT_APPROVAL_KIND = "exact_head_deployment_approval" as const;
export const DEPLOYMENT_APPROVAL_DECISION = "APPROVED_FOR_DEPLOY_BUILD" as const;
export const DEFAULT_DEPLOYMENT_APPROVAL_MAX_AGE_MS = 6 * 60 * 60_000;
export const DEFAULT_VALIDATED_CANARY_MAX_AGE_MS = 6 * 60 * 60_000;
export const DEFAULT_DEPLOYMENT_APPROVAL_RECEIPT_PATH =
  "artifacts/readiness/CURRENT_DEPLOYMENT_APPROVAL.json";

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
  readiness: {
    overall_status: "READY_FOR_OWNER_REVIEW";
    static_gates: "PASS";
    release_gate: "PASS";
  };
  validated_canary: {
    manifest_path: string;
    manifest_sha256: string;
    base_url: string;
    max_age_ms: number;
  };
}

export interface DeploymentApprovalReceipt extends DeploymentApprovalReceiptPayload {
  receipt_sha256: string;
}

export interface DeploymentApprovalAssessment {
  valid: boolean;
  errors: string[];
}

interface SourceIdentity {
  head: string;
  tree: string;
  sourceFingerprint: string;
  dirty: boolean;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(",")}}`;
}

function sha256Text(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function isLowerSha256(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function isFullGitObjectId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
}

function safeEqualHex(left: string, right: string): boolean {
  if (!isLowerSha256(left) || !isLowerSha256(right)) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
}

export function isSafeRepoRelativeEvidencePath(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.includes("\0") || value.includes("\\")) return false;
  if (value.startsWith("/") || /^[A-Za-z]:\//.test(value)) return false;
  const segments = value.split("/");
  return segments.every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}

export function isSafeDeploymentApprovalReceiptPath(value: unknown): value is string {
  return isSafeRepoRelativeEvidencePath(value) && (
    value.startsWith("artifacts/readiness/") || value.startsWith(".local/readiness/")
  );
}

export function deploymentApprovalPayloadSha256(payload: unknown): string {
  return sha256Text(stableJson(payload));
}

export function releaseGateOutputIsAuthoritativePass(
  exitCode: number,
  stdout: string,
  stderr: string,
): boolean {
  if (exitCode !== 0) return false;
  const plain = `${stdout}\n${stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
  return /^\s*VERDICT:\s+RELEASE_READY\s*$/m.test(plain)
    && !/^\s*VERDICT:\s+RELEASE_READY_WITH_LIMITATIONS\s*$/m.test(plain);
}

export function createDeploymentApprovalReceipt(input: {
  source: SourceIdentity;
  generatedAtMs: number;
  expiresAtMs: number;
  canaryManifest: unknown;
  canaryManifestPath: string;
  canaryManifestSha256: string;
  canaryBaseUrl: string;
  canaryMaxAgeMs: number;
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
    readiness: {
      overall_status: "READY_FOR_OWNER_REVIEW",
      static_gates: "PASS",
      release_gate: "PASS",
    },
    validated_canary: {
      manifest_path: input.canaryManifestPath,
      manifest_sha256: input.canaryManifestSha256,
      base_url: input.canaryBaseUrl,
      max_age_ms: input.canaryMaxAgeMs,
    },
  };
  const receipt: DeploymentApprovalReceipt = {
    ...payload,
    receipt_sha256: deploymentApprovalPayloadSha256(payload),
  };
  const assessment = assessDeploymentApprovalReceipt({
    receipt,
    canaryManifest: input.canaryManifest,
    actualCanaryManifestSha256: input.canaryManifestSha256,
    currentSource: input.source,
    nowMs: input.generatedAtMs,
    maxApprovalLifetimeMs: input.maxApprovalLifetimeMs,
    expectedCanaryMaxAgeMs: input.canaryMaxAgeMs,
  });
  if (!assessment.valid) {
    throw new Error(`Refusing to mint invalid deployment approval: ${assessment.errors.join("; ")}`);
  }
  return receipt;
}

/**
 * Pure, fail-closed verifier for the non-secret deployment approval receipt.
 *
 * The receipt hash is an integrity checksum rather than an identity signature:
 * it proves that the fields assessed here are the exact fields minted by the
 * readiness orchestrator, while exact source and canary hashes prevent stale
 * evidence from being replayed against different deploy bytes.
 */
export function assessDeploymentApprovalReceipt(input: {
  receipt: unknown;
  canaryManifest: unknown;
  actualCanaryManifestSha256: string | null;
  currentSource: SourceIdentity;
  nowMs: number;
  maxApprovalLifetimeMs: number;
  expectedCanaryMaxAgeMs: number;
}): DeploymentApprovalAssessment {
  const receipt = record(input.receipt);
  if (!receipt) return { valid: false, errors: ["deployment approval receipt is missing or not an object"] };
  const errors: string[] = [];

  if (!exactKeys(receipt, [
    "schema_version", "kind", "decision", "generated_at", "expires_at",
    "git_head", "git_tree", "source_fingerprint", "working_tree_dirty",
    "readiness", "validated_canary", "receipt_sha256",
  ])) errors.push("receipt fields do not exactly match schema version 1");
  if (receipt.schema_version !== DEPLOYMENT_APPROVAL_SCHEMA_VERSION) errors.push(`schema_version=${String(receipt.schema_version)} expected=1`);
  if (receipt.kind !== DEPLOYMENT_APPROVAL_KIND) errors.push(`kind=${String(receipt.kind)} is invalid`);
  if (receipt.decision !== DEPLOYMENT_APPROVAL_DECISION) errors.push(`decision=${String(receipt.decision)} is not approved`);
  if (!isFullGitObjectId(receipt.git_head)) errors.push("git_head is not a lowercase 40-character Git object id");
  if (!isFullGitObjectId(receipt.git_tree)) errors.push("git_tree is not a lowercase 40-character Git object id");
  if (!isLowerSha256(receipt.source_fingerprint)) errors.push("source_fingerprint is not a lowercase SHA-256");
  if (receipt.working_tree_dirty !== false) errors.push("working_tree_dirty must be false");

  if (input.currentSource.dirty) errors.push("current deploy source is dirty");
  if (receipt.git_head !== input.currentSource.head) errors.push(`git_head=${String(receipt.git_head)} expected=${input.currentSource.head}`);
  if (receipt.git_tree !== input.currentSource.tree) errors.push(`git_tree=${String(receipt.git_tree)} expected=${input.currentSource.tree}`);
  if (receipt.source_fingerprint !== input.currentSource.sourceFingerprint) {
    errors.push("source_fingerprint does not match current clean committed source");
  }

  const readiness = record(receipt.readiness);
  if (!readiness || !exactKeys(readiness, ["overall_status", "static_gates", "release_gate"])) {
    errors.push("readiness fields do not exactly match schema version 1");
  }
  if (readiness?.overall_status !== "READY_FOR_OWNER_REVIEW") errors.push("readiness overall_status is not READY_FOR_OWNER_REVIEW");
  if (readiness?.static_gates !== "PASS") errors.push("static gates are not PASS");
  if (readiness?.release_gate !== "PASS") errors.push("release gate is not PASS");

  const generatedAtMs = typeof receipt.generated_at === "string" ? Date.parse(receipt.generated_at) : Number.NaN;
  const expiresAtMs = typeof receipt.expires_at === "string" ? Date.parse(receipt.expires_at) : Number.NaN;
  if (!Number.isFinite(input.maxApprovalLifetimeMs) || input.maxApprovalLifetimeMs <= 0) {
    errors.push("configured deployment approval max age is invalid");
  } else if (input.maxApprovalLifetimeMs > DEFAULT_DEPLOYMENT_APPROVAL_MAX_AGE_MS) {
    errors.push("configured deployment approval max age exceeds the hard six-hour ceiling");
  }
  if (!Number.isFinite(generatedAtMs) || !Number.isFinite(expiresAtMs) || expiresAtMs <= generatedAtMs) {
    errors.push("generated_at/expires_at are invalid or non-increasing");
  } else {
    if (input.nowMs < generatedAtMs) errors.push("deployment approval was generated in the future");
    if (input.nowMs > expiresAtMs) errors.push("deployment approval is expired");
    if (expiresAtMs - generatedAtMs > input.maxApprovalLifetimeMs) {
      errors.push("deployment approval lifetime exceeds configured maximum");
    }
  }

  const suppliedReceiptSha = receipt.receipt_sha256;
  if (!isLowerSha256(suppliedReceiptSha)) {
    errors.push("receipt_sha256 is not a lowercase SHA-256");
  } else {
    const { receipt_sha256: _ignored, ...payload } = receipt;
    const expectedReceiptSha = deploymentApprovalPayloadSha256(payload);
    if (!safeEqualHex(suppliedReceiptSha, expectedReceiptSha)) errors.push("receipt_sha256 does not match receipt payload");
  }

  const canary = record(receipt.validated_canary);
  if (!canary || !exactKeys(canary, ["manifest_path", "manifest_sha256", "base_url", "max_age_ms"])) {
    errors.push("validated_canary fields do not exactly match schema version 1");
  }
  if (!isSafeRepoRelativeEvidencePath(canary?.manifest_path)) errors.push("validated canary manifest_path is not a safe repository-relative path");
  if (!isLowerSha256(canary?.manifest_sha256)) errors.push("validated canary manifest_sha256 is invalid");
  if (typeof canary?.base_url !== "string" || !/^https?:\/\/[^\s]+$/i.test(canary.base_url)) {
    errors.push("validated canary base_url is invalid");
  }
  if (canary?.max_age_ms !== input.expectedCanaryMaxAgeMs || !Number.isFinite(input.expectedCanaryMaxAgeMs) || input.expectedCanaryMaxAgeMs <= 0) {
    errors.push("validated canary max-age policy does not match deployment policy");
  } else if (input.expectedCanaryMaxAgeMs > DEFAULT_VALIDATED_CANARY_MAX_AGE_MS) {
    errors.push("validated canary max-age policy exceeds the hard six-hour ceiling");
  }
  if (!input.actualCanaryManifestSha256 || !isLowerSha256(input.actualCanaryManifestSha256)) {
    errors.push("validated canary manifest bytes are missing or unreadable");
  } else if (isLowerSha256(canary?.manifest_sha256) && !safeEqualHex(canary.manifest_sha256, input.actualCanaryManifestSha256)) {
    errors.push("validated canary manifest hash does not match receipt");
  }

  if (canary && typeof canary.base_url === "string") {
    const canaryAssessment = assessValidatedCanaryManifest({
      manifest: input.canaryManifest,
      expectedHead: input.currentSource.head,
      expectedTree: input.currentSource.tree,
      expectedSourceFingerprint: input.currentSource.sourceFingerprint,
      expectedBaseUrl: canary.base_url,
      nowMs: input.nowMs,
      maxAgeMs: input.expectedCanaryMaxAgeMs,
    });
    errors.push(...canaryAssessment.errors.map((error) => `validated canary: ${error}`));
  } else {
    errors.push("validated canary cannot be assessed without a base_url");
  }

  const canaryRecord = record(input.canaryManifest);
  const canaryFinishedAtMs = typeof canaryRecord?.finished_at === "string"
    ? Date.parse(canaryRecord.finished_at)
    : Number.NaN;
  if (Number.isFinite(generatedAtMs) && Number.isFinite(canaryFinishedAtMs) && generatedAtMs < canaryFinishedAtMs) {
    errors.push("deployment approval predates validated canary completion");
  }

  return { valid: errors.length === 0, errors };
}
