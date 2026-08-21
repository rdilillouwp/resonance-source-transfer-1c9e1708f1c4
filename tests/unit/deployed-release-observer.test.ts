import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { observeDeployedRelease } from "../../scripts/readiness/verify-deployed-release";
import { sealOfficialBenchmarkReceipt, sha256OfficialEvidence } from "../../scripts/benchmarks/competitive/official-live-evidence";
import { OFFICIAL_CANARY_FIXTURE_IDS } from "../../scripts/benchmarks/competitive/benchmark-guards";

describe("deployed release observer", () => {
  it("fails closed when the deployed witness cannot be observed", async () => {
    const source = readFileSync(join(process.cwd(), "scripts/readiness/verify-deployed-release.ts"), "utf8");
    expect(source).toContain("observeDeployedRelease");
    expect(source).toContain("/api/admin/sessions/${witness.session_id}/output-provenance");
    const hash = sha256OfficialEvidence("body");
    const receipt = sealOfficialBenchmarkReceipt({ schema_version: "official-benchmark-receipt/v1", kind: "official_control_benchmark_receipt", cohort: "control-v1", fixture_version: "1", evaluator_version: "1", evidence_role: "structural_release_evidence", claim_scope: "structural release evidence only; not ordinary-user-quality proof", run_id: "r", started_at: new Date(Date.now() - 1_000).toISOString(), completed_at: new Date().toISOString(), source_runtime_provenance: { git_head: "a", git_tree: "b", source_fingerprint: "c", working_tree_dirty: false, base_url: "https://x.test", deployed_commit: "a" }, run_state: { fresh: true, resumed: false, skipped_collection: false, cached_artifacts: false, complete: true }, canary: { fixture_ids: [...OFFICIAL_CANARY_FIXTURE_IDS], required_fixture_ids: [...OFFICIAL_CANARY_FIXTURE_IDS], passed: true, report_sha256: hash, release_evidence_witness: { fixture_id: "fac-dev-03", session_id: 1, endpoint_state: "published", terminal_status: "completed", publication_state: "advisory", public_answer_sha256: hash, public_answer_length: 4, frozen_publication_sha256: hash, frozen_publication_length: 4, publication_id: "p", finalization_ledger: { publication_id: "p", final_public_body_sha256: hash, final_public_body_len: 4, publication_state: "advisory" }, observability: { audit_trace: true, output_provenance: true, phase_models: true, phase_timing: true, model_attribution: true }, phase_executor_passed_count: 1, attributed_phase_record_count: 1, timing_record_count: 1, observed_at: new Date().toISOString() } }, collection: { status: "completed", scoring_status: "completed", publishable: true, publishability_reason: "complete" }, cleanup: { status: "complete", attempts: [] } });
    await expect(observeDeployedRelease({ receipt, baseUrl: "https://x.test", adminEmail: "a", adminPassword: "b", fetcher: async () => { throw new Error("unreachable"); } })).rejects.toThrow("unreachable");
  });
});