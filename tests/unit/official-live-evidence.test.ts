import { describe, expect, it } from "vitest";
import {
  assessCleanupSummary,
  assessReleaseEvidenceWitness,
  sha256OfficialEvidence,
} from "../../scripts/benchmarks/competitive/official-live-evidence";

const answer = "A sealed advisory answer.";
const hash = sha256OfficialEvidence(answer);
function witness() {
  return {
    fixture_id: "fac-dev-03", session_id: 42, endpoint_state: "published" as const,
    terminal_status: "completed", publication_state: "advisory" as const,
    public_answer_sha256: hash, public_answer_length: answer.length,
    frozen_publication_sha256: hash, frozen_publication_length: answer.length,
    publication_id: "pub-42",
    finalization_ledger: { publication_id: "pub-42", final_public_body_sha256: hash, final_public_body_len: answer.length, publication_state: "advisory" as const },
    observability: { audit_trace: true, output_provenance: true, phase_models: true, phase_timing: true, model_attribution: true },
    phase_executor_passed_count: 2, attributed_phase_record_count: 2, timing_record_count: 2,
    observed_at: new Date().toISOString(),
  };
}
describe("official live evidence", () => {
  it("accepts a complete delivered witness", () => expect(assessReleaseEvidenceWitness(witness())).toEqual({ valid: true, errors: [] }));
  it("rejects byte, publication, timing, and terminal mismatches", () => {
    for (const invalid of [
      { ...witness(), frozen_publication_sha256: "f".repeat(64) },
      { ...witness(), publication_id: null },
      { ...witness(), terminal_status: "in_progress" },
      { ...witness(), timing_record_count: 1 },
    ]) expect(assessReleaseEvidenceWitness(invalid).valid).toBe(false);
  });
  it("blocks unresolved canonical cleanup", () => {
    expect(assessCleanupSummary({ status: "incomplete", attempts: [{ session_id: 1, attempted_at: new Date().toISOString(), route: "/api/public/sessions/1/stop", result: "failed", detail: "HTTP 500" }] }).valid).toBe(false);
  });
});