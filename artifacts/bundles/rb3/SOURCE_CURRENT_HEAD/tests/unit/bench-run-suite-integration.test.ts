// ═══════════════════════════════════════════════════════════════════════════
// Synthetic end-to-end integration test for the Task #1171 bench gates.
//
// This test exercises the bench-side I-checker + structural-comparator
// together against in-memory synthetic baseline/candidate report bundles
// (no live HTTP server, no fixtures, no DB). It replays the exact gate
// ordering used by `run-suite.ts` to lock both exit-code paths:
//
//   1. Per-run I1–I8 invariant checker → suite-fails when any captured
//      run violates an invariant.
//   2. Structural-equivalence comparator vs baseline → suite-fails when
//      any strict structural diff is detected.
//
// We also lock the "happy path" — clean candidate vs clean baseline
// produces neither violation nor strict diff.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { checkRunRecord } from "../../scripts/benchmarks/bench-pipeline-invariants";
import { compareReportDirectories } from "../../scripts/benchmarks/structural-comparator";
import type { PerRunRecord, PipelineStructuralFields } from "../../scripts/benchmarks/types";

function structural(over: Partial<PipelineStructuralFields> = {}): PipelineStructuralFields {
  return {
    publication_state: "certified",
    publication_reason_code: "CERTIFIED",
    withhold_reason_code: null,
    withhold_reason_detail: null,
    withheld_causes: null,
    advisory_causes: null,
    chosen_source: "synth",
    candidate_count: 1,
    candidate_count_positive: true,
    confidence_tier: "high",
    posture: "strongly_supported",
    fallback_used: false,
    body_length: 1000,
    body_equals_withhold_envelope: false,
    body_equals_failure_envelope: false,
    source_answer_type: "substantive_answer",
    suppressed_candidates_count: null,
    suppressed_candidates_present: null,
    ...over,
  };
}

function record(
  fixtureId: string,
  fields: PipelineStructuralFields | null = null,
): PerRunRecord {
  return {
    schema_version: "1.2.0",
    fixture_id: fixtureId,
    route: "analyze",
    complexity_tier: "light",
    mode: "fast",
    fixtures_version: "test",
    git_sha: "deadbeef",
    captured_at_iso: "2026-04-29T00:00:00.000Z",
    total_duration_ms: 100,
    phase_timings: [],
    retry_count: 0,
    timeout_count: 0,
    continuation_count: 0,
    delivery_tier: null,
    canonical_final_report: {} as any,
    kill_switches_active: {},
    capture_status: "captured",
    pipeline_structural_fields: fields,
  };
}

function writeBundle(dir: string, records: PerRunRecord[]): void {
  fs.mkdirSync(path.join(dir, "runs"), { recursive: true });
  for (const r of records) {
    fs.writeFileSync(
      path.join(dir, "runs", `${r.fixture_id}.json`),
      JSON.stringify(r, null, 2) + "\n",
    );
  }
}

let tmpRoot: string;
beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bench-run-suite-it-"));
});
afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe("bench run-suite gates — synthetic end-to-end", () => {
  it("happy path: clean baseline + clean candidate → no I-violations, no strict diffs", () => {
    const baselineDir = path.join(tmpRoot, "baseline");
    const candidateDir = path.join(tmpRoot, "candidate");
    const cleanRecord = record("fx-clean", structural());
    writeBundle(baselineDir, [cleanRecord]);
    writeBundle(candidateDir, [{ ...cleanRecord }]);

    // Per-run I-checker.
    const inv = checkRunRecord(cleanRecord);
    expect(inv.hasViolations).toBe(false);

    // Structural comparator.
    const cmp = compareReportDirectories(baselineDir, candidateDir);
    expect(cmp.strictFailureCount).toBe(0);
  });

  it("invariant-fail path: candidate that violates I4 makes the I-checker mark the suite as failed", () => {
    // I4 violation: state=withheld but body does NOT equal withhold envelope.
    const broken = record(
      "fx-i4-fail",
      structural({
        publication_state: "withheld",
        publication_reason_code: "WITHHELD_SAFETY_REFUSAL",
        withheld_causes: ["safety_refusal"],
        chosen_source: "none",
        candidate_count: 0,
        candidate_count_positive: false,
        body_equals_withhold_envelope: false, // ← contract violation
        source_answer_type: "safety_refusal",
      }),
    );

    const inv = checkRunRecord(broken);
    expect(inv.hasViolations).toBe(true);
    const i4 = inv.records.find((r) => r.code === "I4_BODY_STATE_INCONSISTENT");
    expect(i4?.severity).toBe("violation");

    // Simulate the run-suite tally that drives exitCode=1.
    const records = [broken];
    const totalViolations = records.reduce(
      (n, r) =>
        n
        + (r.pipeline_invariant_violations ?? checkRunRecord(r).records).filter(
          (v) => v.severity === "violation",
        ).length,
      0,
    );
    expect(totalViolations).toBeGreaterThan(0);
  });

  it("structural-fail path: candidate that flips publication_state forces a strict diff", () => {
    const baselineDir = path.join(tmpRoot, "baseline");
    const candidateDir = path.join(tmpRoot, "candidate");

    const base = record("fx-flip", structural({ publication_state: "certified" }));
    const cand = record(
      "fx-flip",
      structural({
        publication_state: "advisory",
        publication_reason_code: "ADVISORY_R6_FIELD_PROJECTION_GAP",
        // chosen_source/candidate stay aligned so this is purely a state
        // flip (the locked structural regression we want to surface).
      }),
    );
    writeBundle(baselineDir, [base]);
    writeBundle(candidateDir, [cand]);

    const cmp = compareReportDirectories(baselineDir, candidateDir);
    expect(cmp.strictFailureCount).toBeGreaterThan(0);
    const stateDiff = cmp.diffs.find((d) => d.field === "publication_state");
    expect(stateDiff?.severity).toBe("strict");
    expect(stateDiff?.baseline).toBe("certified");
    expect(stateDiff?.candidate).toBe("advisory");
  });

  it("structural-fail path: suppressed_candidates_present flip is strict (audit-presence regression)", () => {
    const baselineDir = path.join(tmpRoot, "baseline");
    const candidateDir = path.join(tmpRoot, "candidate");

    const base = record(
      "fx-supp",
      structural({
        publication_state: "withheld",
        publication_reason_code: "WITHHELD_SAFETY_REFUSAL",
        withheld_causes: ["safety_refusal"],
        chosen_source: "none",
        candidate_count: 0,
        candidate_count_positive: false,
        body_equals_withhold_envelope: true,
        source_answer_type: "safety_refusal",
        suppressed_candidates_present: false,
      }),
    );
    const cand = record(
      "fx-supp",
      structural({
        publication_state: "withheld",
        publication_reason_code: "WITHHELD_SAFETY_REFUSAL",
        withheld_causes: ["safety_refusal"],
        chosen_source: "none",
        candidate_count: 0,
        candidate_count_positive: false,
        body_equals_withhold_envelope: true,
        source_answer_type: "safety_refusal",
        suppressed_candidates_present: true, // ← presence flip
      }),
    );
    writeBundle(baselineDir, [base]);
    writeBundle(candidateDir, [cand]);

    const cmp = compareReportDirectories(baselineDir, candidateDir);
    const supp = cmp.diffs.find((d) => d.field === "suppressed_candidates_present");
    expect(supp?.severity).toBe("strict");
    expect(cmp.strictFailureCount).toBeGreaterThan(0);
  });

  it("structural-tolerated path: raw candidate_count drift while positivity is unchanged is INFO, not strict", () => {
    const baselineDir = path.join(tmpRoot, "baseline");
    const candidateDir = path.join(tmpRoot, "candidate");

    const base = record("fx-cc", structural({ candidate_count: 3, candidate_count_positive: true }));
    const cand = record("fx-cc", structural({ candidate_count: 7, candidate_count_positive: true }));
    writeBundle(baselineDir, [base]);
    writeBundle(candidateDir, [cand]);

    const cmp = compareReportDirectories(baselineDir, candidateDir);
    expect(cmp.strictFailureCount).toBe(0);
    const cc = cmp.diffs.find((d) => d.field === "candidate_count");
    expect(cc?.severity).toBe("info");
  });
});
