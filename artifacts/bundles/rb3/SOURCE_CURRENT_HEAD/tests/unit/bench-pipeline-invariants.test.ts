// ═══════════════════════════════════════════════════════════════════════════
// Bench-side I1–I8 invariant checker — unit tests for Task #1171.
//
// Mirrors the runtime A1–A5 contract enforced by
// `server/lib/runtime/output/assert-pipeline-invariants.ts` plus the three
// bench-only extensions (I6 candidate_count, I7 confidence_tier, I8
// source_answer_type ↔ publication_state). Every invariant is exercised
// with both a passing fixture and at least one failing one.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import {
  BENCH_CANONICAL_FAILURE_BODY,
  BENCH_CANONICAL_WITHHOLD_BODY,
  checkRunRecord,
} from "../../scripts/benchmarks/bench-pipeline-invariants";
import type {
  PerRunRecord,
  PipelineStructuralFields,
} from "../../scripts/benchmarks/types";

// ─── Helpers ────────────────────────────────────────────────────────────────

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
    body_length: 1234,
    body_equals_withhold_envelope: false,
    body_equals_failure_envelope: false,
    source_answer_type: "synthesized",
    suppressed_candidates_count: null,
    suppressed_candidates_present: null,
    ...over,
  };
}

function record(structural: PipelineStructuralFields | null): PerRunRecord {
  return {
    schema_version: "1.3.0",
    fixture_id: "fx-test",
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
    capture_status: "captured",
    pipeline_structural_fields: structural,
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe("bench-pipeline-invariants — happy path", () => {
  it("passes I1–I8 on a clean certified run", () => {
    const result = checkRunRecord(record(fields()));
    expect(result.hasViolations).toBe(false);
    // All emitted records (if any) should be info-only (e.g. confidence_tier
    // happens to be observable here so no info notes are expected, but I3 is
    // skipped silently since state !== withheld).
    for (const r of result.records) {
      expect(r.severity).toBe("info");
    }
  });

  it("passes on a clean withheld run with canonical envelope body", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_SAFETY_REFUSAL",
          withhold_reason_code: "WITHHELD_SAFETY_REFUSAL",
          withheld_causes: ["safety_refusal"],
          chosen_source: "none",
          candidate_count: 0,
          body_length: BENCH_CANONICAL_WITHHOLD_BODY.length,
          body_equals_withhold_envelope: true,
          confidence_tier: "none",
          source_answer_type: "safety_refusal",
        }),
      ),
    );
    expect(result.hasViolations).toBe(false);
  });

  it("passes on a clean failed run with canonical failure envelope", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "failed",
          publication_reason_code: "RUNTIME_ERROR",
          chosen_source: "none",
          candidate_count: 0,
          body_length: BENCH_CANONICAL_FAILURE_BODY.length,
          body_equals_failure_envelope: true,
          confidence_tier: "none",
          source_answer_type: "runtime_error",
        }),
      ),
    );
    expect(result.hasViolations).toBe(false);
  });
});

describe("bench-pipeline-invariants — I1 (publication_state vocab)", () => {
  it("flags an unknown publication_state", () => {
    const result = checkRunRecord(record(fields({ publication_state: "xyz" as any })));
    expect(result.hasViolations).toBe(true);
    expect(result.records.find((r) => r.code === "I1_PUBLICATION_STATE_INVALID")).toBeTruthy();
  });

  it("emits I1_NOT_OBSERVABLE when publication_state is null", () => {
    const result = checkRunRecord(record(fields({ publication_state: null })));
    // I1 itself is just info; downstream invariants may also be info.
    const i1 = result.records.find((r) => r.code === "I1_NOT_OBSERVABLE");
    expect(i1?.severity).toBe("info");
  });
});

describe("bench-pipeline-invariants — I2 (publication_reason_code present)", () => {
  it("flags I2_PUBLICATION_REASON_CODE_MISSING when publication_reason_code is null while state was observed", () => {
    const result = checkRunRecord(record(fields({ publication_reason_code: null })));
    expect(result.hasViolations).toBe(true);
    const i2 = result.records.find((r) => r.code === "I2_PUBLICATION_REASON_CODE_MISSING");
    expect(i2?.severity).toBe("violation");
  });

  it("flags empty-string publication_reason_code as a violation (state was observed but reason was emitted blank)", () => {
    const result = checkRunRecord(record(fields({ publication_reason_code: "" as any })));
    expect(result.hasViolations).toBe(true);
    expect(
      result.records.find((r) => r.code === "I2_PUBLICATION_REASON_CODE_MISSING")?.severity,
    ).toBe("violation");
  });

  it("emits I2_NOT_OBSERVABLE when publication_state itself is null (cannot evaluate reason in isolation)", () => {
    const result = checkRunRecord(
      record(fields({ publication_state: null, publication_reason_code: null })),
    );
    const i2 = result.records.find((r) => r.code === "I2_NOT_OBSERVABLE");
    expect(i2?.severity).toBe("info");
  });
});

describe("bench-pipeline-invariants — I3 (withheld_causes non-empty on policy withhold)", () => {
  it("flags empty withheld_causes for a non-policy reason code that requires causes", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_OTHER", // not in policy allowlist, not in empty-output set
          withheld_causes: [],
          body_equals_withhold_envelope: true,
          chosen_source: "none",
          candidate_count: 0,
          confidence_tier: "none",
          source_answer_type: "withheld",
        }),
      ),
    );
    expect(result.hasViolations).toBe(true);
    expect(result.records.find((r) => r.code === "I3_WITHHELD_CAUSES_EMPTY")).toBeTruthy();
  });

  it("tolerates empty withheld_causes when reason is WITHHELD_EMPTY_OR_INVALID", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_EMPTY_OR_INVALID",
          withheld_causes: [],
          body_equals_withhold_envelope: true,
          chosen_source: "none",
          candidate_count: 0,
          confidence_tier: "none",
          source_answer_type: "withheld",
        }),
      ),
    );
    expect(result.hasViolations).toBe(false);
  });

  it("tolerates empty withheld_causes when reason code is in the policy allowlist (reason itself is the signal)", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_VALIDATOR_BLOCKING",
          withheld_causes: [],
          body_equals_withhold_envelope: true,
          chosen_source: "none",
          candidate_count: 0,
          confidence_tier: "none",
          source_answer_type: "withheld",
        }),
      ),
    );
    expect(result.hasViolations).toBe(false);
  });

  it("emits I3_NOT_OBSERVABLE when withheld_causes is null on a withheld run", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_OTHER",
          withheld_causes: null,
          body_equals_withhold_envelope: true,
          chosen_source: "none",
          candidate_count: 0,
          confidence_tier: "none",
          source_answer_type: "withheld",
        }),
      ),
    );
    expect(result.hasViolations).toBe(false);
    expect(result.records.find((r) => r.code === "I3_NOT_OBSERVABLE")).toBeTruthy();
  });
});

describe("bench-pipeline-invariants — I4 (body↔state coherence)", () => {
  it("flags certified state with empty body", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "certified",
          body_length: 0,
          body_equals_withhold_envelope: false,
          body_equals_failure_envelope: false,
        }),
      ),
    );
    expect(result.hasViolations).toBe(true);
    expect(result.records.find((r) => r.code === "I4_BODY_STATE_INCONSISTENT")).toBeTruthy();
  });

  it("flags certified state when body equals the withhold envelope", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "certified",
          body_length: BENCH_CANONICAL_WITHHOLD_BODY.length,
          body_equals_withhold_envelope: true,
          body_equals_failure_envelope: false,
        }),
      ),
    );
    expect(result.hasViolations).toBe(true);
  });

  it("flags withheld state when body does NOT equal the withhold envelope", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_SAFETY_REFUSAL",
          withheld_causes: ["safety_refusal"],
          body_length: 5000,
          body_equals_withhold_envelope: false,
          body_equals_failure_envelope: false,
          chosen_source: "none",
          candidate_count: 0,
          confidence_tier: "none",
          source_answer_type: "safety_refusal",
        }),
      ),
    );
    expect(result.hasViolations).toBe(true);
    expect(result.records.find((r) => r.code === "I4_BODY_STATE_INCONSISTENT")).toBeTruthy();
  });

  it("flags failed state when body does NOT equal the failure envelope", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "failed",
          publication_reason_code: "RUNTIME_ERROR",
          body_length: 5000,
          body_equals_failure_envelope: false,
          chosen_source: "none",
          candidate_count: 0,
          confidence_tier: "none",
          source_answer_type: "runtime_error",
        }),
      ),
    );
    expect(result.hasViolations).toBe(true);
  });

  it("emits I4_NOT_OBSERVABLE when body / envelope flags are null", () => {
    const result = checkRunRecord(
      record(
        fields({
          body_length: null,
          body_equals_withhold_envelope: null,
          body_equals_failure_envelope: null,
        }),
      ),
    );
    expect(result.hasViolations).toBe(false);
    expect(result.records.find((r) => r.code === "I4_NOT_OBSERVABLE")).toBeTruthy();
  });
});

describe("bench-pipeline-invariants — I5 (chosen_source vocab)", () => {
  it("flags non-canonical chosen_source", () => {
    const result = checkRunRecord(record(fields({ chosen_source: "wat" })));
    expect(result.hasViolations).toBe(true);
    expect(result.records.find((r) => r.code === "I5_CHOSEN_SOURCE_MISSING_OR_INVALID")).toBeTruthy();
  });

  it("emits I5_NOT_OBSERVABLE when chosen_source is null", () => {
    const result = checkRunRecord(record(fields({ chosen_source: null })));
    expect(result.hasViolations).toBe(false);
  });
});

describe("bench-pipeline-invariants — I6 (candidate_count)", () => {
  it("flags negative candidate_count", () => {
    const result = checkRunRecord(record(fields({ candidate_count: -1 })));
    expect(result.hasViolations).toBe(true);
  });

  it("flags non-integer candidate_count", () => {
    const result = checkRunRecord(record(fields({ candidate_count: 1.5 })));
    expect(result.hasViolations).toBe(true);
  });

  it("flags certified run with candidate_count=0", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "certified",
          candidate_count: 0,
        }),
      ),
    );
    expect(result.hasViolations).toBe(true);
  });

  it("tolerates failed run with candidate_count=0 (sentinel)", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "failed",
          publication_reason_code: "RUNTIME_ERROR",
          chosen_source: "none",
          candidate_count: 0,
          body_length: BENCH_CANONICAL_FAILURE_BODY.length,
          body_equals_failure_envelope: true,
          confidence_tier: "none",
          source_answer_type: "runtime_error",
        }),
      ),
    );
    expect(result.hasViolations).toBe(false);
  });
});

describe("bench-pipeline-invariants — I7 (confidence_tier vocab)", () => {
  it("flags non-canonical confidence_tier", () => {
    const result = checkRunRecord(record(fields({ confidence_tier: "extreme" })));
    expect(result.hasViolations).toBe(true);
  });

  it("emits I7_NOT_OBSERVABLE when confidence_tier is null", () => {
    const result = checkRunRecord(record(fields({ confidence_tier: null })));
    expect(result.hasViolations).toBe(false);
  });
});

describe("bench-pipeline-invariants — I8 (source_answer_type ⇔ publication_state)", () => {
  it("forward: flags runtime_error not paired with publication_state=failed", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "certified",
          source_answer_type: "runtime_error",
        }),
      ),
    );
    expect(result.hasViolations).toBe(true);
    expect(result.records.find((r) => r.code === "I8_SOURCE_ANSWER_TYPE_INCOHERENT")).toBeTruthy();
  });

  it("forward: flags safety_refusal not paired with publication_state=withheld", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "advisory",
          source_answer_type: "safety_refusal",
          // I3 also wants withheld_causes; not relevant here, advisory
          // doesn't trigger I3.
        }),
      ),
    );
    expect(result.hasViolations).toBe(true);
    expect(result.records.find((r) => r.code === "I8_SOURCE_ANSWER_TYPE_INCOHERENT")).toBeTruthy();
  });

  it("reverse: flags publication_state=failed without source_answer_type=runtime_error", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "failed",
          publication_reason_code: "FAILED_RUNTIME_ERROR",
          source_answer_type: "synthesized", // orphan — should be runtime_error
          chosen_source: "none",
          candidate_count: 0,
          candidate_count_positive: false,
          body_equals_failure_envelope: true,
          body_equals_withhold_envelope: false,
        }),
      ),
    );
    expect(result.hasViolations).toBe(true);
    const i8 = result.records.find((r) => r.code === "I8_SOURCE_ANSWER_TYPE_INCOHERENT");
    expect(i8).toBeTruthy();
    expect(i8?.detail).toMatch(/expected 'runtime_error'/);
  });

  it("does NOT enforce reverse for safety_refusal (withheld accepts other source_answer_type values)", () => {
    // The withheld state legitimately accepts source_answer_type values
    // beyond safety_refusal — empty_or_invalid (empty body) and
    // substantive_answer (validator-blocking withholds) are valid pairings
    // per server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts.
    // Only the forward direction `safety_refusal ⇒ withheld` is locked.
    const empty = checkRunRecord(
      record(
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_EMPTY_OR_INVALID",
          withheld_causes: [],
          source_answer_type: "empty_or_invalid",
          chosen_source: "none",
          candidate_count: 0,
          candidate_count_positive: false,
          body_equals_withhold_envelope: true,
          body_equals_failure_envelope: false,
        }),
      ),
    );
    expect(empty.records.find((r) => r.code === "I8_SOURCE_ANSWER_TYPE_INCOHERENT"))
      .toBeUndefined();

    const validatorBlocked = checkRunRecord(
      record(
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_VALIDATOR_BLOCKING",
          withheld_causes: ["validator_block"],
          source_answer_type: "substantive_answer",
          body_equals_withhold_envelope: true,
        }),
      ),
    );
    expect(validatorBlocked.records.find((r) => r.code === "I8_SOURCE_ANSWER_TYPE_INCOHERENT"))
      .toBeUndefined();
  });

  it("passes when source_answer_type is 'substantive_answer' and publication_state is certified or advisory", () => {
    const certified = checkRunRecord(
      record(fields({ source_answer_type: "substantive_answer", publication_state: "certified" })),
    );
    expect(certified.records.find((r) => r.code === "I8_SOURCE_ANSWER_TYPE_INCOHERENT"))
      .toBeUndefined();
    const advisory = checkRunRecord(
      record(
        fields({
          source_answer_type: "substantive_answer",
          publication_state: "advisory",
          publication_reason_code: "ADVISORY_R6_FIELD_PROJECTION_GAP",
        }),
      ),
    );
    expect(advisory.records.find((r) => r.code === "I8_SOURCE_ANSWER_TYPE_INCOHERENT"))
      .toBeUndefined();
  });
});

describe("bench-pipeline-invariants — I9 (suppressed_candidates_count)", () => {
  it("emits I9_NOT_OBSERVABLE when suppressed_candidates_count is null", () => {
    const result = checkRunRecord(record(fields({ suppressed_candidates_count: null })));
    expect(result.hasViolations).toBe(false);
    expect(result.records.find((r) => r.code === "I9_NOT_OBSERVABLE")).toBeTruthy();
  });

  it("passes when suppressed_candidates_count=0 on a non-policy state (certified)", () => {
    const result = checkRunRecord(record(fields({ suppressed_candidates_count: 0 })));
    expect(result.records.find((r) => r.code === "I9_SUPPRESSED_CANDIDATES_INVALID"))
      .toBeUndefined();
  });

  it("passes when suppressed_candidates_count>0 on a policy-driven withhold", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_SAFETY_REFUSAL",
          withheld_causes: ["safety_refusal"],
          chosen_source: "none",
          candidate_count: 0,
          body_length: BENCH_CANONICAL_WITHHOLD_BODY.length,
          body_equals_withhold_envelope: true,
          confidence_tier: "none",
          source_answer_type: "safety_refusal",
          suppressed_candidates_count: 3,
        }),
      ),
    );
    expect(result.records.find((r) => r.code === "I9_SUPPRESSED_CANDIDATES_INVALID"))
      .toBeUndefined();
  });

  it("flags negative suppressed_candidates_count", () => {
    const result = checkRunRecord(record(fields({ suppressed_candidates_count: -1 })));
    expect(result.hasViolations).toBe(true);
    expect(result.records.find((r) => r.code === "I9_SUPPRESSED_CANDIDATES_INVALID"))
      .toBeTruthy();
  });

  it("flags non-integer suppressed_candidates_count", () => {
    const result = checkRunRecord(record(fields({ suppressed_candidates_count: 1.5 })));
    expect(result.hasViolations).toBe(true);
    expect(result.records.find((r) => r.code === "I9_SUPPRESSED_CANDIDATES_INVALID"))
      .toBeTruthy();
  });

  it("flags suppressed_candidates_count>0 on a non-policy state (certified)", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "certified",
          publication_reason_code: "CERTIFIED",
          suppressed_candidates_count: 2,
        }),
      ),
    );
    expect(result.hasViolations).toBe(true);
    const i9 = result.records.find((r) => r.code === "I9_SUPPRESSED_CANDIDATES_INVALID");
    expect(i9?.severity).toBe("violation");
    expect(i9?.detail).toMatch(/not a policy withhold/);
  });

  it("flags suppressed_candidates_count>0 on an empty-output withhold (not policy-driven)", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_EMPTY_OR_INVALID",
          withheld_causes: [],
          chosen_source: "none",
          candidate_count: 0,
          body_length: BENCH_CANONICAL_WITHHOLD_BODY.length,
          body_equals_withhold_envelope: true,
          confidence_tier: "none",
          source_answer_type: "empty_or_invalid",
          suppressed_candidates_count: 1,
        }),
      ),
    );
    expect(result.hasViolations).toBe(true);
    expect(result.records.find((r) => r.code === "I9_SUPPRESSED_CANDIDATES_INVALID"))
      .toBeTruthy();
  });

  it("passes when suppressed_candidates_count=0 on a policy withhold (resolver chose to record empty)", () => {
    const result = checkRunRecord(
      record(
        fields({
          publication_state: "withheld",
          publication_reason_code: "WITHHELD_VALIDATOR_BLOCKING",
          withheld_causes: ["validator_block"],
          chosen_source: "none",
          candidate_count: 0,
          body_length: BENCH_CANONICAL_WITHHOLD_BODY.length,
          body_equals_withhold_envelope: true,
          confidence_tier: "none",
          source_answer_type: "substantive_answer",
          suppressed_candidates_count: 0,
        }),
      ),
    );
    expect(result.records.find((r) => r.code === "I9_SUPPRESSED_CANDIDATES_INVALID"))
      .toBeUndefined();
  });
});

describe("bench-pipeline-invariants — legacy / scaffold tolerance", () => {
  it("emits a single info note when pipeline_structural_fields is missing entirely (legacy 1.1.0)", () => {
    const r = record(null);
    delete (r as any).pipeline_structural_fields;
    const result = checkRunRecord(r);
    expect(result.hasViolations).toBe(false);
    expect(result.records).toHaveLength(1);
    expect(result.records[0].severity).toBe("info");
  });

  it("emits a single info note when capture_status is scaffold_pending_regeneration", () => {
    const r = record(fields());
    r.capture_status = "scaffold_pending_regeneration";
    const result = checkRunRecord(r);
    expect(result.hasViolations).toBe(false);
    expect(result.records).toHaveLength(1);
    expect(result.records[0].severity).toBe("info");
  });
});
