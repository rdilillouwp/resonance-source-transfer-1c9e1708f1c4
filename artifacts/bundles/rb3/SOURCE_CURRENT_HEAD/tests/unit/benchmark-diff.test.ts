// Smoke test for scripts/benchmarks/diff-reports.ts.
// Verifies the four strict-equality branches the contract names
// (publication flip, missing required field, validator flip, scaffold reject)
// and that an identical-baseline-vs-candidate diff exits 0.
//
// Test layout: writes synthetic captured reports into tmpdirs, invokes the
// diff CLI as a subprocess, asserts on exit code + stdout/stderr.

import { describe, it, expect } from "vitest";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { REPORT_SCHEMA_VERSION, type PerRunRecord } from "../../scripts/benchmarks/types";

function makeRecord(over: Partial<PerRunRecord> = {}): PerRunRecord {
  return {
    schema_version: REPORT_SCHEMA_VERSION,
    fixture_id: "light-analyze",
    route: "focused",
    complexity_tier: "light",
    mode: "Analyze",
    fixtures_version: "v1",
    git_sha: "test",
    captured_at_iso: "2026-01-01T00:00:00.000Z",
    total_duration_ms: 1000,
    phase_timings: [
      { phase_id: "phase_1", cognitive_duration_ms: 0, llm_duration_ms: 100, validation_duration_ms: 0, total_phase_duration_ms: 100 },
    ],
    retry_count: 0,
    timeout_count: 0,
    continuation_count: 0,
    delivery_tier: "standard",
    canonical_final_report: {
      required_fields_present: {
        core_read_or_decision: true,
        reasoning_substance: true,
        confidence_band: true,
        publication_outcome: true,
      },
      validator_outcomes: [{ phase_id: "phase_1", passed: true }],
      delivery_tier: "standard",
      terminal_assessment: {
        delivery_tier: "certified",
        usable_answer_exists: true,
        certification_passed: true,
      },
      publication_outcome: "certified",
      confidence_band: "high",
      core_risk_present: true,
      reasoning_present: true,
      next_action_present: true,
    },
    kill_switches_active: {},
    capture_status: "captured",
    ...over,
  };
}

function writeBundle(dir: string, records: PerRunRecord[]): void {
  fs.mkdirSync(path.join(dir, "runs"), { recursive: true });
  for (const r of records) {
    fs.writeFileSync(path.join(dir, "runs", `${r.fixture_id}.json`), JSON.stringify(r));
  }
}

function runDiff(baseline: string, candidate: string): { code: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(process.execPath, ["--import", "tsx", "scripts/benchmarks/diff-reports.ts", baseline, candidate], { encoding: "utf8" });
    return { code: 0, stdout, stderr: "" };
  } catch (err: any) {
    return { code: err.status ?? 99, stdout: String(err.stdout ?? ""), stderr: String(err.stderr ?? "") };
  }
}

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "bench-diff-"));
}

describe("benchmark diff tool", () => {
  it("exits 0 when baseline and candidate are identical captured records", () => {
    const a = tmp(); const b = tmp();
    writeBundle(a, [makeRecord()]); writeBundle(b, [makeRecord()]);
    const r = runDiff(a, b);
    expect(r.code).toBe(0);
  });

  it("exits 1 when publication outcome flips", () => {
    const a = tmp(); const b = tmp();
    writeBundle(a, [makeRecord()]);
    writeBundle(b, [makeRecord({
      canonical_final_report: { ...makeRecord().canonical_final_report, publication_outcome: "withheld" },
    })]);
    const r = runDiff(a, b);
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/publication_outcome/);
  });

  it("exits 1 when a required canonical field disappears", () => {
    const a = tmp(); const b = tmp();
    writeBundle(a, [makeRecord()]);
    const cand = makeRecord();
    cand.canonical_final_report.required_fields_present.confidence_band = false;
    writeBundle(b, [cand]);
    const r = runDiff(a, b);
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/confidence_band/);
  });

  it("exits 1 when a validator pass/fail flips", () => {
    const a = tmp(); const b = tmp();
    writeBundle(a, [makeRecord()]);
    writeBundle(b, [makeRecord({
      canonical_final_report: {
        ...makeRecord().canonical_final_report,
        validator_outcomes: [{ phase_id: "phase_1", passed: false }],
      },
    })]);
    const r = runDiff(a, b);
    expect(r.code).toBe(1);
  });

  it("exits 1 when terminal_assessment.delivery_tier flips (Task #924 canonical three-tier label)", () => {
    const a = tmp(); const b = tmp();
    writeBundle(a, [makeRecord()]);
    writeBundle(b, [makeRecord({
      canonical_final_report: {
        ...makeRecord().canonical_final_report,
        terminal_assessment: {
          delivery_tier: "advisory",
          usable_answer_exists: true,
          certification_passed: false,
        },
      },
    })]);
    const r = runDiff(a, b);
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/terminal_assessment\.delivery_tier/);
  });

  it("exits 2 when baseline contains scaffold records", () => {
    const a = tmp(); const b = tmp();
    writeBundle(a, [makeRecord({ capture_status: "scaffold_pending_regeneration", capture_error: "test" })]);
    writeBundle(b, [makeRecord()]);
    const r = runDiff(a, b);
    expect(r.code).toBe(2);
  });
});
