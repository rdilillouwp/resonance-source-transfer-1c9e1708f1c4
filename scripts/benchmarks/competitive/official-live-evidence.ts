/**
 * Immutable live evidence used by the one authorized official benchmark.
 *
 * This module deliberately owns no runtime writes. It validates the evidence
 * collected by the benchmark owner and seals/validates the receipt that a
 * release gate may consume. Session cleanup is exposed as an injected public
 * stop call so callers cannot replace canonical terminal closure with a
 * database write.
 */
import { createHash, timingSafeEqual } from "node:crypto";

export const OFFICIAL_BENCHMARK_RECEIPT_SCHEMA_VERSION = "official-benchmark-receipt/v1" as const;
export const OFFICIAL_BENCHMARK_RECEIPT_KIND = "official_control_benchmark_receipt" as const;
export const CONTROL_RELEASE_EVIDENCE_SCOPE =
  "structural release evidence only; not ordinary-user-quality proof" as const;

export interface SourceRuntimeProvenance {
  git_head: string;
  git_tree: string;
  source_fingerprint: string;
  working_tree_dirty: boolean;
  base_url: string;
  deployed_commit: string;
}

export interface ReleaseEvidenceWitness {
  fixture_id: string;
  session_id: number;
  endpoint_state: "published";
  terminal_status: string;
  publication_state: "certified" | "advisory";
  public_answer_sha256: string;
  public_answer_length: number;
  frozen_publication_sha256: string;
  frozen_publication_length: number;
  publication_id: string;
  finalization_ledger: {
    publication_id: string;
    final_public_body_sha256: string;
    final_public_body_len: number;
    publication_state: "certified" | "advisory";
  };
  observability: {
    audit_trace: boolean;
    output_provenance: boolean;
    phase_models: boolean;
    phase_timing: boolean;
    model_attribution: boolean;
  };
  phase_executor_passed_count: number;
  attributed_phase_record_count: number;
  timing_record_count: number;
  observed_at: string;
}

export interface CleanupAttempt {
  session_id: number;
  attempted_at: string;
  reason: string;
  result: "stopped" | "already_terminal" | "failed";
  detail: string | null;
}

export interface CleanupSummary {
  status: "complete" | "incomplete";
  attempts: CleanupAttempt[];
}

export interface OfficialBenchmarkReceiptPayload {
  schema_version: typeof OFFICIAL_BENCHMARK_RECEIPT_SCHEMA_VERSION;
  kind: typeof OFFICIAL_BENCHMARK_RECEIPT_KIND;
  cohort: "control-v1";
  fixture_version: string;
  evaluator_version: string;
  evidence_role: "structural_release_evidence";
  claim_scope: typeof CONTROL_RELEASE_EVIDENCE_SCOPE;
  run_id: string;
  started_at: string;
  completed_at: string;
  source_runtime_provenance: SourceRuntimeProvenance;
  run_state: {
    fresh: true;
    resumed: false;
    skipped_collection: false;
    cached_artifacts: false;
    complete: true;
  };
  canary: {
    fixture_ids: string[];
    required_fixture_ids: string[];
    passed: true;
    report_sha256: string;
    release_evidence_witness: ReleaseEvidenceWitness;
  };
  collection: {
    status: "completed";
    scoring_status: "completed";
    publishable: true;
    publishability_reason: string;
  };
  cleanup: CleanupSummary;
}

export interface OfficialBenchmarkReceipt extends OfficialBenchmarkReceiptPayload {
  receipt_sha256: string;
}

export interface EvidenceAssessment {
  valid: boolean;
  errors: string[];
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

export function sha256OfficialEvidence(value: unknown): string {
  return createHash("sha256").update(typeof value === "string" ? value : stableJson(value)).digest("hex");
}

function isSha(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function equalSha(left: string, right: string): boolean {
  return isSha(left) && isSha(right) && timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

export function assessReleaseEvidenceWitness(value: unknown): EvidenceAssessment {
  const witness = record(value);
  const errors: string[] = [];
  if (!witness) return { valid: false, errors: ["release evidence witness is missing or not an object"] };
  if (typeof witness.fixture_id !== "string" || !witness.fixture_id) errors.push("witness fixture_id is missing");
  if (!Number.isInteger(witness.session_id) || Number(witness.session_id) <= 0) errors.push("witness session_id is invalid");
  if (witness.endpoint_state !== "published") errors.push("witness endpoint_state must be published");
  if (
    typeof witness.terminal_status !== "string" ||
    !["completed", "completed_with_advisory", "completed_with_certification"].includes(witness.terminal_status)
  ) errors.push("witness terminal_status is not a completed terminal state");
  if (witness.publication_state !== "certified" && witness.publication_state !== "advisory") {
    errors.push("witness publication_state is not deliverable");
  }
  if (!isSha(witness.public_answer_sha256) || !isSha(witness.frozen_publication_sha256)) {
    errors.push("witness public/frozen answer hash is invalid");
  } else if (!equalSha(witness.public_answer_sha256, witness.frozen_publication_sha256)) {
    errors.push("witness frozen publication bytes do not match public answer bytes");
  }
  if (!Number.isInteger(witness.public_answer_length) || witness.public_answer_length <= 0 ||
      !Number.isInteger(witness.frozen_publication_length) || witness.frozen_publication_length <= 0 ||
      witness.public_answer_length !== witness.frozen_publication_length) {
    errors.push("witness public/frozen answer lengths are missing or mismatched");
  }
  if (typeof witness.publication_id !== "string" || !witness.publication_id) errors.push("witness publication_id is missing");
  const ledger = record(witness.finalization_ledger);
  if (!ledger) {
    errors.push("witness finalization ledger is missing");
  } else {
    if (ledger.publication_id !== witness.publication_id) errors.push("witness ledger publication_id mismatches publication_id");
    if (ledger.final_public_body_sha256 !== witness.frozen_publication_sha256) errors.push("witness ledger body hash mismatches frozen bytes");
    if (ledger.final_public_body_len !== witness.frozen_publication_length) errors.push("witness ledger body length mismatches frozen bytes");
    if (ledger.publication_state !== witness.publication_state) errors.push("witness ledger publication_state mismatches publication state");
  }
  const observability = record(witness.observability);
  for (const key of ["audit_trace", "output_provenance", "phase_models", "phase_timing", "model_attribution"]) {
    if (observability?.[key] !== true) errors.push(`witness observability.${key} must be true`);
  }
  const phaseCount = witness.phase_executor_passed_count;
  if (!Number.isInteger(phaseCount) || Number(phaseCount) <= 0) errors.push("witness phase_executor_passed_count is invalid");
  if (witness.attributed_phase_record_count !== phaseCount) errors.push("witness model attribution count mismatches phase execution");
  if (witness.timing_record_count !== phaseCount) errors.push("witness timing count mismatches phase execution");
  if (!Number.isFinite(Date.parse(String(witness.observed_at ?? "")))) errors.push("witness observed_at is invalid");
  return { valid: errors.length === 0, errors };
}

export function assessCleanupSummary(value: unknown): EvidenceAssessment {
  const cleanup = record(value);
  const errors: string[] = [];
  if (!cleanup) return { valid: false, errors: ["cleanup summary is missing"] };
  if (cleanup.status !== "complete") errors.push("benchmark cleanup is incomplete");
  if (!Array.isArray(cleanup.attempts)) errors.push("cleanup attempts are missing");
  else if (cleanup.attempts.some((attempt) => record(attempt)?.result === "failed")) errors.push("a benchmark owned-session cleanup failed");
  return { valid: errors.length === 0, errors };
}

export function sealOfficialBenchmarkReceipt(payload: OfficialBenchmarkReceiptPayload): OfficialBenchmarkReceipt {
  const assessment = assessOfficialBenchmarkReceiptPayload(payload);
  if (!assessment.valid) throw new Error(`Cannot seal invalid official benchmark receipt: ${assessment.errors.join("; ")}`);
  return { ...payload, receipt_sha256: sha256OfficialEvidence(payload) };
}

export function assessOfficialBenchmarkReceiptPayload(payload: unknown): EvidenceAssessment {
  const receipt = record(payload);
  const errors: string[] = [];
  if (!receipt) return { valid: false, errors: ["official benchmark receipt is missing or not an object"] };
  if (receipt.schema_version !== OFFICIAL_BENCHMARK_RECEIPT_SCHEMA_VERSION) errors.push("receipt schema_version is invalid");
  if (receipt.kind !== OFFICIAL_BENCHMARK_RECEIPT_KIND) errors.push("receipt kind is invalid");
  if (receipt.cohort !== "control-v1") errors.push("receipt cohort must be control-v1");
  if (receipt.evidence_role !== "structural_release_evidence") errors.push("receipt evidence_role is invalid");
  if (receipt.claim_scope !== CONTROL_RELEASE_EVIDENCE_SCOPE) errors.push("receipt claim_scope must not claim user quality");
  const runState = record(receipt.run_state);
  for (const key of ["fresh", "complete"]) if (runState?.[key] !== true) errors.push(`receipt run_state.${key} must be true`);
  for (const key of ["resumed", "skipped_collection", "cached_artifacts"]) if (runState?.[key] !== false) errors.push(`receipt run_state.${key} must be false`);
  const source = record(receipt.source_runtime_provenance);
  for (const key of ["git_head", "git_tree", "source_fingerprint", "base_url", "deployed_commit"]) {
    if (typeof source?.[key] !== "string" || !String(source[key]).trim()) errors.push(`receipt source_runtime_provenance.${key} is missing`);
  }
  if (source?.working_tree_dirty !== false) errors.push("receipt source provenance is dirty");
  const canary = record(receipt.canary);
  if (canary?.passed !== true) errors.push("official canary did not pass");
  const fixtureIds = Array.isArray(canary?.fixture_ids) ? canary!.fixture_ids : [];
  const requiredFixtureIds = Array.isArray(canary?.required_fixture_ids) ? canary!.required_fixture_ids : [];
  if (fixtureIds.length !== 9 || new Set(fixtureIds).size !== 9) errors.push("official canary must contain exactly nine distinct fixtures");
  if (stableJson([...fixtureIds].sort()) !== stableJson([...requiredFixtureIds].sort())) errors.push("official canary fixture coverage mismatches required scope");
  if (!isSha(canary?.report_sha256)) errors.push("official canary report hash is invalid");
  errors.push(...assessReleaseEvidenceWitness(canary?.release_evidence_witness).errors);
  if (typeof canary?.release_evidence_witness === "object" && canary.release_evidence_witness !== null) {
    const witnessFixture = (canary.release_evidence_witness as Record<string, unknown>).fixture_id;
    if (!fixtureIds.includes(witnessFixture)) errors.push("release evidence witness is not a canary fixture");
  }
  const collection = record(receipt.collection);
  if (collection?.status !== "completed" || collection?.scoring_status !== "completed" || collection?.publishable !== true) {
    errors.push("official collection/scoring is incomplete or non-publishable");
  }
  errors.push(...assessCleanupSummary(receipt.cleanup).errors);
  if (!Number.isFinite(Date.parse(String(receipt.started_at ?? ""))) ||
      !Number.isFinite(Date.parse(String(receipt.completed_at ?? "")))) errors.push("receipt timestamps are invalid");
  return { valid: errors.length === 0, errors };
}

export function assessOfficialBenchmarkReceipt(input: {
  receipt: unknown;
  expectedSource: SourceRuntimeProvenance;
  nowMs: number;
  maxAgeMs: number;
}): EvidenceAssessment {
  const receipt = record(input.receipt);
  const errors = assessOfficialBenchmarkReceiptPayload(receipt).errors;
  if (!receipt) return { valid: false, errors };
  const receiptSha = receipt.receipt_sha256;
  if (!isSha(receiptSha)) errors.push("official receipt_sha256 is invalid");
  else {
    const { receipt_sha256: _ignored, ...payload } = receipt;
    if (!equalSha(receiptSha, sha256OfficialEvidence(payload))) errors.push("official receipt_sha256 does not match receipt payload");
  }
  const source = record(receipt.source_runtime_provenance);
  for (const key of ["git_head", "git_tree", "source_fingerprint", "base_url", "deployed_commit"] as const) {
    if (source?.[key] !== input.expectedSource[key]) errors.push(`official receipt ${key} does not match expected source`);
  }
  if (input.expectedSource.working_tree_dirty) errors.push("current source is dirty");
  const completedAt = Date.parse(String(receipt.completed_at ?? ""));
  if (!Number.isFinite(completedAt) || input.nowMs < completedAt || input.nowMs - completedAt > input.maxAgeMs) {
    errors.push("official receipt is stale or has an invalid completion time");
  }
  return { valid: errors.length === 0, errors };
}

/** Canonical public-stop adapter. Callers provide HTTP only; this module never writes terminal state directly. */
export async function stopOwnedBenchmarkSession(input: {
  sessionId: number;
  reason: string;
  post: (url: string, payload: unknown) => Promise<{ statusCode: number; body: string }>;
  baseUrl: string;
}): Promise<CleanupAttempt> {
  const attempted_at = new Date().toISOString();
  try {
    const response = await input.post(
      `${input.baseUrl.replace(/\/$/, "")}/api/public/sessions/${input.sessionId}/stop`,
      { reason: input.reason },
    );
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return { session_id: input.sessionId, attempted_at, reason: input.reason, result: "stopped", detail: null };
    }
    return { session_id: input.sessionId, attempted_at, reason: input.reason, result: "failed", detail: `HTTP ${response.statusCode}` };
  } catch (error) {
    return { session_id: input.sessionId, attempted_at, reason: input.reason, result: "failed", detail: error instanceof Error ? error.message : String(error) };
  }
}