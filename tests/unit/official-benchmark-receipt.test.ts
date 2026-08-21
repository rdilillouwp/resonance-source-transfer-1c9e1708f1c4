import { describe, expect, it } from "vitest";
import {
  assessOfficialBenchmarkReceipt,
  sealOfficialBenchmarkReceipt,
  sha256OfficialEvidence,
} from "../../scripts/benchmarks/competitive/official-live-evidence";
import { OFFICIAL_CANARY_FIXTURE_IDS } from "../../scripts/benchmarks/competitive/benchmark-guards";

const now = Date.now();
const source = { git_head: "a".repeat(40), git_tree: "b".repeat(40), source_fingerprint: "c".repeat(64), working_tree_dirty: false as const, base_url: "https://example.test", deployed_commit: "a".repeat(40) };
const answer = "release witness";
const answerHash = sha256OfficialEvidence(answer);
const payload = {
  schema_version: "official-benchmark-receipt/v1" as const, kind: "official_control_benchmark_receipt" as const,
  cohort: "control-v1", fixture_version: "1", evaluator_version: "1", evidence_role: "structural_release_evidence" as const,
  claim_scope: "structural release evidence only; not ordinary-user-quality proof", run_id: "run",
  started_at: new Date(now - 1_000).toISOString(), completed_at: new Date(now).toISOString(), source_runtime_provenance: source,
  run_state: { fresh: true, resumed: false, skipped_collection: false, cached_artifacts: false, complete: true },
  canary: { fixture_ids: [...OFFICIAL_CANARY_FIXTURE_IDS], required_fixture_ids: [...OFFICIAL_CANARY_FIXTURE_IDS], passed: true, report_sha256: answerHash,
    release_evidence_witness: { fixture_id: "fac-dev-03", session_id: 1, endpoint_state: "published" as const, terminal_status: "completed", publication_state: "advisory" as const, public_answer_sha256: answerHash, public_answer_length: answer.length, frozen_publication_sha256: answerHash, frozen_publication_length: answer.length, publication_id: "p", finalization_ledger: { publication_id: "p", final_public_body_sha256: answerHash, final_public_body_len: answer.length, publication_state: "advisory" as const }, observability: { audit_trace: true, output_provenance: true, phase_models: true, phase_timing: true, model_attribution: true }, phase_executor_passed_count: 1, attributed_phase_record_count: 1, timing_record_count: 1, observed_at: new Date(now).toISOString() } },
  collection: { status: "completed" as const, scoring_status: "completed" as const, publishable: true, publishability_reason: "complete" },
  cleanup: { status: "complete" as const, attempts: [] },
};
describe("official benchmark receipt", () => {
  it("seals and validates only a fresh publishable receipt", () => {
    const receipt = sealOfficialBenchmarkReceipt(payload);
    expect(assessOfficialBenchmarkReceipt({ receipt, expectedSource: source, nowMs: now, maxAgeMs: 10_000 }).valid).toBe(true);
    expect(assessOfficialBenchmarkReceipt({ receipt: { ...receipt, cohort: "naturalistic-v1" }, expectedSource: source, nowMs: now, maxAgeMs: 10_000 }).valid).toBe(false);
  });
  it("rejects altered, resumed, limited, and cleanup-incomplete evidence", () => {
    const receipt = sealOfficialBenchmarkReceipt(payload);
    for (const mutation of [
      { ...receipt, receipt_sha256: "0".repeat(64) },
      { ...receipt, run_state: { ...receipt.run_state, resumed: true } },
      { ...receipt, collection: { ...receipt.collection, publishable: false } },
      { ...receipt, cleanup: { status: "incomplete" as const, attempts: [] } },
    ]) expect(assessOfficialBenchmarkReceipt({ receipt: mutation, expectedSource: source, nowMs: now, maxAgeMs: 10_000 }).valid).toBe(false);
  });
});