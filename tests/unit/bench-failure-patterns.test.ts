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
import {
  buildFailurePatternsReport,
  formatFailurePatternsSummary,
} from "../../scripts/benchmarks/failure-patterns";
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
    candidate_count_positive: true,
    confidence_tier: "high",
    posture: "strongly_supported",
    fallback_used: false,
    body_length: 1000,
    body_equals_withhold_envelope: false,
    body_equals_failure_envelope: false,
    source_answer_type: "synthesized",
    suppressed_candidates_count: null,
    suppressed_candidates_present: null,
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

describe("failure-patterns — rates and clusters", () => {
  it("computes withheld / advisory / certified / failed rates against the captured population", () => {
    const records: PerRunRecord[] = [
      record("fx-cert-1", fields()),
      record("fx-cert-2", fields()),
      record("fx-adv-1", fields({
        publication_state: "advisory",
        publication_reason_code: "ADVISORY_R6_FIELD_PROJECTION_GAP",
      })),
      record("fx-with-1", fields({
        publication_state: "withheld",
        publication_reason_code: "WITHHELD_SAFETY_REFUSAL",
        withheld_causes: ["safety_refusal"],
        chosen_source: "none",
        candidate_count: 0,
        candidate_count_positive: false,
        body_equals_withhold_envelope: true,
      })),
    ];
    const report = buildFailurePatternsReport(records, "/tmp/test");
    expect(report.rates.captured_population).toBe(4);
    expect(report.rates.certified_count).toBe(2);
    expect(report.rates.certified_rate).toBeCloseTo(0.5);
    expect(report.rates.advisory_count).toBe(1);
    expect(report.rates.advisory_rate).toBeCloseTo(0.25);
    expect(report.rates.withheld_count).toBe(1);
    expect(report.rates.withheld_rate).toBeCloseTo(0.25);
    expect(report.rates.failed_count).toBe(0);
    expect(report.rates.failed_rate).toBe(0);
  });

  it("rolls up baseline_used / synth_used / fallback_used rates", () => {
    const records: PerRunRecord[] = [
      record("fx-1", fields({ chosen_source: "synth", fallback_used: false })),
      record("fx-2", fields({ chosen_source: "baseline", fallback_used: true })),
      record("fx-3", fields({ chosen_source: "baseline", fallback_used: false })),
    ];
    const report = buildFailurePatternsReport(records, "/tmp/test");
    expect(report.rates.synth_used_count).toBe(1);
    expect(report.rates.baseline_used_count).toBe(2);
    expect(report.rates.baseline_used_rate).toBeCloseTo(2 / 3);
    expect(report.rates.fallback_used_count).toBe(1);
    expect(report.rates.fallback_used_rate).toBeCloseTo(1 / 3);
  });

  it("collects candidate_count==0 cluster fixtures with their withhold cause context", () => {
    const records: PerRunRecord[] = [
      record("fx-empty-a", fields({
        publication_state: "withheld",
        publication_reason_code: "WITHHELD_EMPTY_OR_INVALID",
        withhold_reason_code: "WITHHELD_EMPTY_OR_INVALID",
        withheld_causes: [],
        chosen_source: "none",
        candidate_count: 0,
        candidate_count_positive: false,
        body_equals_withhold_envelope: true,
      })),
      record("fx-empty-b", fields({
        publication_state: "withheld",
        publication_reason_code: "WITHHELD_EMPTY_OR_INVALID",
        withhold_reason_code: "WITHHELD_EMPTY_OR_INVALID",
        withheld_causes: [],
        chosen_source: "none",
        candidate_count: 0,
        candidate_count_positive: false,
        body_equals_withhold_envelope: true,
      })),
      record("fx-ok", fields()),
    ];
    const report = buildFailurePatternsReport(records, "/tmp/test");
    expect(report.rates.candidate_count_zero_count).toBe(2);
    expect(report.rates.candidate_count_zero_rate).toBeCloseTo(2 / 3);
    expect(report.candidate_count_zero_fixtures.map((f) => f.fixture_id)).toEqual([
      "fx-empty-a",
      "fx-empty-b",
    ]);
    expect(report.candidate_count_zero_fixtures[0].withhold_reason_code).toBe(
      "WITHHELD_EMPTY_OR_INVALID",
    );
  });

  it("emits a withhold_cause_breakdown sorted by count desc", () => {
    const records: PerRunRecord[] = [
      record("fx-1", fields({
        publication_state: "withheld",
        withheld_causes: ["safety_refusal", "policy_block"],
      })),
      record("fx-2", fields({
        publication_state: "withheld",
        withheld_causes: ["safety_refusal"],
      })),
      record("fx-3", fields({
        publication_state: "withheld",
        withheld_causes: ["policy_block", "validator_block"],
      })),
    ];
    const report = buildFailurePatternsReport(records, "/tmp/test");
    const top = report.withhold_cause_breakdown;
    // Ties broken alphabetically — policy_block precedes safety_refusal at count=2.
    expect(top[0]).toEqual({ cause: "policy_block", count: 2 });
    expect(top[1]).toEqual({ cause: "safety_refusal", count: 2 });
    expect(top[2]).toEqual({ cause: "validator_block", count: 1 });
  });

  it("computes 0 rates when the captured population is empty (all legacy)", () => {
    const records: PerRunRecord[] = [
      record("fx-legacy-1", undefined, []),
      record("fx-legacy-2", undefined, []),
    ];
    const report = buildFailurePatternsReport(records, "/tmp/test");
    expect(report.rates.captured_population).toBe(0);
    expect(report.rates.certified_rate).toBe(0);
    expect(report.rates.withheld_rate).toBe(0);
    expect(report.rates.baseline_used_rate).toBe(0);
  });
});

describe("failure-patterns — formatFailurePatternsSummary", () => {
  it("includes rates, candidate-zero fixtures, top withhold causes, and I-violations in the human summary", () => {
    const records: PerRunRecord[] = [
      record("fx-cert", fields()),
      record(
        "fx-with",
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_SAFETY_REFUSAL",
          withheld_causes: ["safety_refusal"],
          chosen_source: "none",
          candidate_count: 0,
          candidate_count_positive: false,
          body_equals_withhold_envelope: true,
        }),
        [
          {
            code: "I4_BODY_STATE_INCONSISTENT",
            severity: "violation",
            detail: "body mismatch",
            fields: {},
          },
        ],
      ),
    ];
    const report = buildFailurePatternsReport(records, "/tmp/test");
    const summary = formatFailurePatternsSummary(report);
    expect(summary).toMatch(/failure-patterns: 2 captured/);
    expect(summary).toMatch(/certified=1 \(50\.0%\)/);
    expect(summary).toMatch(/withheld=1 \(50\.0%\)/);
    expect(summary).toMatch(/candidate_count==0: 1 \(50\.0%\) — fixtures: fx-with/);
    expect(summary).toMatch(/withhold causes \(top\): safety_refusal=1/);
    expect(summary).toMatch(/I-violations: I4_BODY_STATE_INCONSISTENT=1/);
  });
});
