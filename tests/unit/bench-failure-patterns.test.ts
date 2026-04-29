// ═══════════════════════════════════════════════════════════════════════════
// Failure-pattern aggregator — unit tests for Task #1171.
//
// Verifies the aggregator histograms publication-state distributions, reason
// codes, withheld/advisory cause tokens, and per-state chosen_source &
// confidence_tier breakdowns. Also verifies that legacy records without a
// pipeline_structural_fields block are counted separately, and that the
// per-fixture summary is sorted alphabetically for reviewer-friendly diffs.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import { buildFailurePatternsReport } from "../../scripts/benchmarks/failure-patterns";
import type {
  PerRunRecord,
  PipelineInvariantViolationRecord,
  PipelineStructuralFields,
} from "../../scripts/benchmarks/types";

function fields(over: Partial<PipelineStructuralFields> = {}): PipelineStructuralFields {
  return {
    publication_state: "certified",
    publication_reason_code: "CERTIFIED",
    withhold_reason_code: null,
    withhold_reason_detail: null,
    withheld_causes: null,
    advisory_causes: null,
    chosen_source: "synth",
    candidate_count: 1,
    confidence_tier: "high",
    fallback_used: false,
    body_length: 1000,
    body_equals_withhold_envelope: false,
    body_equals_failure_envelope: false,
    source_answer_type: "synthesized",
    suppressed_candidates_count: null,
    ...over,
  };
}

function record(
  fixtureId: string,
  structural: PipelineStructuralFields | null | undefined,
  violations: PipelineInvariantViolationRecord[] = [],
  capture_status: PerRunRecord["capture_status"] = "captured",
): PerRunRecord {
  const r: PerRunRecord = {
    schema_version: "1.2.0",
    fixture_id: fixtureId,
    route: "Analyze:DECIDE_OR_DEFER",
    complexity_tier: "light",
    mode: "Analyze",
    fixtures_version: "1",
    git_sha: "test",
    captured_at_iso: "2026-01-01T00:00:00.000Z",
    total_duration_ms: 1000,
    phase_timings: [],
    retry_count: 0,
    timeout_count: 0,
    continuation_count: 0,
    delivery_tier: "CERTIFIED",
    canonical_final_report: {
      required_fields_present: {
        core_read_or_decision: true,
        reasoning_substance: true,
        confidence_band: true,
        publication_outcome: true,
      },
      validator_outcomes: [],
      delivery_tier: "CERTIFIED",
      terminal_assessment: null,
      publication_outcome: "certified",
      confidence_band: "high",
      core_risk_present: true,
      reasoning_present: true,
      next_action_present: true,
    },
    kill_switches_active: {},
    capture_status,
    pipeline_invariant_violations: violations,
  };
  if (structural !== undefined) r.pipeline_structural_fields = structural;
  return r;
}

describe("failure-patterns — buildFailurePatternsReport", () => {
  it("counts publication_state distribution and per-state buckets", () => {
    const records: PerRunRecord[] = [
      record("fx-cert-1", fields()),
      record("fx-cert-2", fields()),
      record(
        "fx-adv-1",
        fields({
          publication_state: "advisory",
          publication_reason_code: "ADVISORY_R6_FIELD_PROJECTION_GAP",
          advisory_causes: ["partial_certification"],
          confidence_tier: "medium",
          chosen_source: "baseline",
        }),
      ),
      record(
        "fx-with-1",
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_SAFETY_REFUSAL",
          withhold_reason_code: "WITHHELD_SAFETY_REFUSAL",
          withheld_causes: ["safety_refusal"],
          chosen_source: "none",
          candidate_count: 0,
          body_equals_withhold_envelope: true,
          confidence_tier: "none",
          source_answer_type: "safety_refusal",
        }),
      ),
    ];

    const report = buildFailurePatternsReport(records, "/tmp/test");
    expect(report.total_runs).toBe(4);
    expect(report.captured_runs).toBe(4);
    expect(report.scaffold_runs).toBe(0);
    expect(report.publication_state_distribution).toEqual({
      certified: 2,
      advisory: 1,
      withheld: 1,
    });
    expect(report.publication_reason_code_histogram.CERTIFIED).toBe(2);
    expect(report.publication_reason_code_histogram.WITHHELD_SAFETY_REFUSAL).toBe(1);
    expect(report.withheld_causes_token_histogram.safety_refusal).toBe(1);
    expect(report.advisory_causes_token_histogram.partial_certification).toBe(1);
    expect(report.chosen_source_by_state.certified.synth).toBe(2);
    expect(report.chosen_source_by_state.advisory.baseline).toBe(1);
    expect(report.chosen_source_by_state.withheld.none).toBe(1);
    expect(report.confidence_tier_by_state.certified.high).toBe(2);
    expect(report.source_answer_type_histogram.safety_refusal).toBe(1);
    expect(report.source_answer_type_histogram.synthesized).toBe(3);
  });

  it("counts scaffold and legacy records into their dedicated buckets", () => {
    const records: PerRunRecord[] = [
      record("fx-legacy", undefined, []),
      record("fx-scaffold", fields(), [], "scaffold_pending_regeneration"),
      record("fx-clean", fields()),
    ];
    const report = buildFailurePatternsReport(records, "/tmp/test");
    expect(report.total_runs).toBe(3);
    expect(report.scaffold_runs).toBe(1);
    expect(report.captured_runs).toBe(2);
    expect(report.legacy_runs_without_structural_block).toBe(1);
  });

  it("rolls up I-violation codes from per-run violation lists", () => {
    const violations: PipelineInvariantViolationRecord[] = [
      { code: "I4_BODY_STATE_INCONSISTENT", severity: "violation", detail: "x", fields: {} },
      { code: "I3_NOT_OBSERVABLE", severity: "info", detail: "y", fields: {} },
    ];
    const records: PerRunRecord[] = [
      record("fx-1", fields(), violations),
      record("fx-2", fields(), [
        { code: "I4_BODY_STATE_INCONSISTENT", severity: "violation", detail: "x", fields: {} },
      ]),
      record("fx-3", fields()),
    ];
    const report = buildFailurePatternsReport(records, "/tmp/test");
    expect(report.invariant_violation_histogram.I4_BODY_STATE_INCONSISTENT).toBe(2);
    // info-severity records are NOT counted in the violation histogram.
    expect(report.invariant_violation_histogram.I3_NOT_OBSERVABLE).toBeUndefined();
  });

  it("sorts per_fixture_summary alphabetically for reviewer-friendly diffs", () => {
    const records: PerRunRecord[] = [
      record("fx-c", fields()),
      record("fx-a", fields()),
      record("fx-b", fields()),
    ];
    const report = buildFailurePatternsReport(records, "/tmp/test");
    expect(report.per_fixture_summary.map((s) => s.fixture_id)).toEqual(["fx-a", "fx-b", "fx-c"]);
  });
});
