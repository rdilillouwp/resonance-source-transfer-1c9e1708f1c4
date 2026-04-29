// ═══════════════════════════════════════════════════════════════════════════
// Bench-side structural comparator — unit tests for Task #1171.
//
// Exercises `compareStructuralFields` (pure) and `compareReportDirectories`
// (filesystem-backed). Validates that strict scalar drift, multiset drift on
// cause arrays, and tolerance behaviour for body_length / fallback_used all
// classify correctly. Filesystem helpers run against a tmp directory so
// tests are hermetic.
// ═══════════════════════════════════════════════════════════════════════════

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  compareReportDirectories,
  compareStructuralFields,
  ScaffoldBaselineError,
} from "../../scripts/benchmarks/structural-comparator";
import type {
  PerRunRecord,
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

describe("structural-comparator — compareStructuralFields", () => {
  it("returns no diffs for identical blocks", () => {
    expect(compareStructuralFields("fx", fields(), fields())).toEqual([]);
  });

  it("flags publication_state drift as strict", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ publication_state: "certified" }),
      fields({ publication_state: "advisory", publication_reason_code: "ADVISORY_R6_FIELD_PROJECTION_GAP" }),
    );
    expect(diffs.find((d) => d.field === "publication_state" && d.severity === "strict")).toBeTruthy();
  });

  it("flags chosen_source drift as strict", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ chosen_source: "synth" }),
      fields({ chosen_source: "baseline" }),
    );
    expect(diffs.find((d) => d.field === "chosen_source" && d.severity === "strict")).toBeTruthy();
  });

  it("skips fields where one side is null (not_observable)", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ confidence_tier: null }),
      fields({ confidence_tier: "low" }),
    );
    expect(diffs.find((d) => d.field === "confidence_tier")).toBeUndefined();
  });

  it("treats withheld_causes as a multiset (order-insensitive)", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({
        publication_state: "withheld",
        withheld_causes: ["safety_refusal", "policy_block"],
      }),
      fields({
        publication_state: "withheld",
        withheld_causes: ["policy_block", "safety_refusal"],
      }),
    );
    expect(diffs.find((d) => d.field === "withheld_causes")).toBeUndefined();
  });

  it("flags multiset inequality in withheld_causes as strict", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ publication_state: "withheld", withheld_causes: ["a", "b"] }),
      fields({ publication_state: "withheld", withheld_causes: ["a", "c"] }),
    );
    expect(diffs.find((d) => d.field === "withheld_causes" && d.severity === "strict")).toBeTruthy();
  });

  it("classifies body_length drift > 20% as info, not strict", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ body_length: 1000 }),
      fields({ body_length: 1300 }), // +30%
    );
    const d = diffs.find((x) => x.field === "body_length");
    expect(d).toBeTruthy();
    expect(d?.severity).toBe("info");
  });

  it("ignores body_length drift within 20%", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ body_length: 1000 }),
      fields({ body_length: 1100 }), // +10%
    );
    expect(diffs.find((x) => x.field === "body_length")).toBeUndefined();
  });

  it("classifies fallback_used flips as info", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ fallback_used: false }),
      fields({ fallback_used: true }),
    );
    const d = diffs.find((x) => x.field === "fallback_used");
    expect(d?.severity).toBe("info");
  });

  it("flags posture drift as strict (locked PublicResponse.confidencePosture)", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ posture: "strongly_supported" }),
      fields({ posture: "useful_but_conditional" }),
    );
    const d = diffs.find((x) => x.field === "posture");
    expect(d?.severity).toBe("strict");
  });

  it("skips posture diff when one side is null (not_observable)", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ posture: null }),
      fields({ posture: "strongly_supported" }),
    );
    expect(diffs.find((d) => d.field === "posture")).toBeUndefined();
  });

  it("flags candidate_count_positive flip as strict (locked-semantic 1+→0)", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ candidate_count: 3, candidate_count_positive: true }),
      fields({ candidate_count: 0, candidate_count_positive: false }),
    );
    expect(
      diffs.find((d) => d.field === "candidate_count_positive" && d.severity === "strict"),
    ).toBeTruthy();
    // Raw candidate_count drift is suppressed when positivity already
    // flipped — the strict candidate_count_positive diff covers the
    // regression and the raw count would be redundant noise.
    expect(diffs.find((d) => d.field === "candidate_count")).toBeUndefined();
  });

  it("does NOT flag raw candidate_count drift as strict when positivity is unchanged", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ candidate_count: 3, candidate_count_positive: true }),
      fields({ candidate_count: 5, candidate_count_positive: true }),
    );
    // No strict candidate_count diff — only positivity is locked.
    expect(
      diffs.find((d) => d.field === "candidate_count" && d.severity === "strict"),
    ).toBeUndefined();
    // But an info diff is emitted so reviewers can see numeric churn.
    const info = diffs.find((d) => d.field === "candidate_count");
    expect(info?.severity).toBe("info");
    expect(info?.baseline).toBe(3);
    expect(info?.candidate).toBe(5);
  });

  it("emits no candidate_count diff when both sides report the same numeric count", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ candidate_count: 4, candidate_count_positive: true }),
      fields({ candidate_count: 4, candidate_count_positive: true }),
    );
    expect(diffs.find((d) => d.field === "candidate_count")).toBeUndefined();
  });

  it("flags suppressed_candidates_present flip as STRICT (audit-presence regression)", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ suppressed_candidates_present: false }),
      fields({ suppressed_candidates_present: true }),
    );
    const d = diffs.find((x) => x.field === "suppressed_candidates_present");
    expect(d?.severity).toBe("strict");
    expect(d?.baseline).toBe(false);
    expect(d?.candidate).toBe(true);
  });

  it("skips suppressed_candidates_present when one side is null", () => {
    const diffs = compareStructuralFields(
      "fx",
      fields({ suppressed_candidates_present: null }),
      fields({ suppressed_candidates_present: true }),
    );
    expect(
      diffs.find((d) => d.field === "suppressed_candidates_present"),
    ).toBeUndefined();
  });

  it("emits info diff when baseline lacks the structural block (legacy capture)", () => {
    const diffs = compareStructuralFields("fx", null, fields());
    expect(diffs).toHaveLength(1);
    expect(diffs[0].severity).toBe("info");
    expect(diffs[0].field).toBe("pipeline_structural_fields");
  });

  it("emits strict diff when candidate dropped the structural block", () => {
    const diffs = compareStructuralFields("fx", fields(), null);
    expect(diffs).toHaveLength(1);
    expect(diffs[0].severity).toBe("strict");
  });
});

// ─── Filesystem-backed comparator ───────────────────────────────────────────

function record(fixtureId: string, structural: PipelineStructuralFields | null): PerRunRecord {
  return {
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
    capture_status: "captured",
    pipeline_structural_fields: structural,
  };
}

describe("structural-comparator — compareReportDirectories", () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bench-structural-"));
  });
  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  function writeReport(name: string, recs: PerRunRecord[]): string {
    const dir = path.join(tmpRoot, name);
    fs.mkdirSync(path.join(dir, "runs"), { recursive: true });
    for (const r of recs) {
      fs.writeFileSync(
        path.join(dir, "runs", `${r.fixture_id}.json`),
        JSON.stringify(r, null, 2) + "\n",
      );
    }
    return dir;
  }

  it("returns no diffs for identical baselines and candidates", () => {
    const baseDir = writeReport("base", [record("fx-1", fields())]);
    const candDir = writeReport("cand", [record("fx-1", fields())]);
    const result = compareReportDirectories(baseDir, candDir);
    expect(result.strictFailureCount).toBe(0);
    expect(result.diffs).toHaveLength(0);
  });

  it("flags missing fixtures in candidate as strict", () => {
    const baseDir = writeReport("base", [record("fx-1", fields()), record("fx-2", fields())]);
    const candDir = writeReport("cand", [record("fx-1", fields())]);
    const result = compareReportDirectories(baseDir, candDir);
    expect(result.strictFailureCount).toBe(1);
    expect(result.diffs.find((d) => d.fixture_id === "fx-2" && d.field === "presence")).toBeTruthy();
  });

  it("throws ScaffoldBaselineError when baseline contains a scaffold record", () => {
    const scaffold = record("fx-1", null);
    scaffold.capture_status = "scaffold_pending_regeneration";
    const baseDir = writeReport("base", [scaffold]);
    const candDir = writeReport("cand", [record("fx-1", fields())]);
    expect(() => compareReportDirectories(baseDir, candDir)).toThrow(ScaffoldBaselineError);
  });

  it("flags candidate scaffold as strict diff", () => {
    const scaffold = record("fx-1", null);
    scaffold.capture_status = "scaffold_pending_regeneration";
    scaffold.capture_error = "test error";
    const baseDir = writeReport("base", [record("fx-1", fields())]);
    const candDir = writeReport("cand", [scaffold]);
    const result = compareReportDirectories(baseDir, candDir);
    expect(result.strictFailureCount).toBe(1);
  });
});
