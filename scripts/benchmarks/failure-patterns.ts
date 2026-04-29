#!/usr/bin/env tsx
// ═══════════════════════════════════════════════════════════════════════════
// Failure-pattern aggregator — Task #1171.
//
// Walks a captured report directory (e.g. benchmarks/baseline/runs/) and
// emits a single `failure-patterns.json` summary that classifies failure /
// withhold / advisory outcomes by their canonical signal axes:
//
//   - publication_state distribution
//   - publication_reason_code histogram
//   - withhold_reason_code histogram
//   - withheld_causes token histogram (multiset across all withheld runs)
//   - advisory_causes token histogram (multiset across all advisory runs)
//   - chosen_source histogram (per publication_state bucket)
//   - confidence_tier histogram (per publication_state bucket)
//   - source_answer_type histogram
//   - I1–I8 violation histogram (when invariant_violations were recorded)
//
// The reporter is intentionally non-judgmental: it never exits non-zero.
// Operators / dashboards consume the JSON to surface emerging failure
// patterns and to validate that no single reason-code has begun
// monopolising the bench run set after a runtime change. Wire failure
// gating to `bench-pipeline-invariants.ts` and `structural-comparator.ts`,
// not to this reporter.
//
// CLI exit codes:
//   0 = report written successfully (always, even with zero matching runs)
//   3 = harness/CLI error
// ═══════════════════════════════════════════════════════════════════════════

import * as fs from "fs";
import * as path from "path";
import type {
  BenchPipelineInvariantCode,
  PerRunRecord,
  PipelineStructuralFields,
} from "./types";

export interface FailurePatternsReport {
  generated_at_iso: string;
  source_dir: string;
  total_runs: number;
  captured_runs: number;
  scaffold_runs: number;
  legacy_runs_without_structural_block: number;
  publication_state_distribution: Record<string, number>;
  publication_reason_code_histogram: Record<string, number>;
  withhold_reason_code_histogram: Record<string, number>;
  withheld_causes_token_histogram: Record<string, number>;
  advisory_causes_token_histogram: Record<string, number>;
  chosen_source_by_state: Record<string, Record<string, number>>;
  confidence_tier_by_state: Record<string, Record<string, number>>;
  source_answer_type_histogram: Record<string, number>;
  invariant_violation_histogram: Record<string, number>;
  /** Per-fixture summary line: state + reason code, suitable for a CI table.  */
  per_fixture_summary: Array<{
    fixture_id: string;
    publication_state: string | null;
    publication_reason_code: string | null;
    invariant_violation_codes: BenchPipelineInvariantCode[];
  }>;
}

/** Build the failure-pattern report from a list of PerRunRecord values. */
export function buildFailurePatternsReport(
  records: PerRunRecord[],
  sourceDir: string,
): FailurePatternsReport {
  const out: FailurePatternsReport = {
    generated_at_iso: new Date().toISOString(),
    source_dir: sourceDir,
    total_runs: records.length,
    captured_runs: 0,
    scaffold_runs: 0,
    legacy_runs_without_structural_block: 0,
    publication_state_distribution: {},
    publication_reason_code_histogram: {},
    withhold_reason_code_histogram: {},
    withheld_causes_token_histogram: {},
    advisory_causes_token_histogram: {},
    chosen_source_by_state: {},
    confidence_tier_by_state: {},
    source_answer_type_histogram: {},
    invariant_violation_histogram: {},
    per_fixture_summary: [],
  };

  for (const r of records) {
    if (r.capture_status === "scaffold_pending_regeneration") {
      out.scaffold_runs++;
    } else {
      out.captured_runs++;
    }
    const fields: PipelineStructuralFields | null | undefined = r.pipeline_structural_fields;
    const violations = r.pipeline_invariant_violations ?? [];
    const violationCodes = violations
      .filter((v) => v.severity === "violation")
      .map((v) => v.code);

    if (!fields) {
      out.legacy_runs_without_structural_block++;
      out.per_fixture_summary.push({
        fixture_id: r.fixture_id,
        publication_state: null,
        publication_reason_code: null,
        invariant_violation_codes: violationCodes,
      });
      for (const c of violationCodes) bump(out.invariant_violation_histogram, c);
      continue;
    }

    const stateKey = fields.publication_state ?? "unknown";
    bump(out.publication_state_distribution, stateKey);

    if (fields.publication_reason_code) {
      bump(out.publication_reason_code_histogram, fields.publication_reason_code);
    }
    if (fields.withhold_reason_code) {
      bump(out.withhold_reason_code_histogram, fields.withhold_reason_code);
    }
    if (fields.withheld_causes) {
      for (const t of fields.withheld_causes) bump(out.withheld_causes_token_histogram, t);
    }
    if (fields.advisory_causes) {
      for (const t of fields.advisory_causes) bump(out.advisory_causes_token_histogram, t);
    }
    if (fields.chosen_source !== null) {
      const bucket = (out.chosen_source_by_state[stateKey] ??= {});
      bump(bucket, String(fields.chosen_source));
    }
    if (fields.confidence_tier !== null) {
      const bucket = (out.confidence_tier_by_state[stateKey] ??= {});
      bump(bucket, String(fields.confidence_tier));
    }
    if (fields.source_answer_type !== null) {
      bump(out.source_answer_type_histogram, fields.source_answer_type);
    }
    for (const c of violationCodes) bump(out.invariant_violation_histogram, c);

    out.per_fixture_summary.push({
      fixture_id: r.fixture_id,
      publication_state: fields.publication_state,
      publication_reason_code: fields.publication_reason_code,
      invariant_violation_codes: violationCodes,
    });
  }

  // Stable ordering: sort the per-fixture summary alphabetically so diffs of
  // failure-patterns.json are reviewer-friendly across runs.
  out.per_fixture_summary.sort((a, b) => a.fixture_id.localeCompare(b.fixture_id));

  return out;
}

/** Walk a `<reportDir>/runs/` tree and return the summary. */
export function buildFailurePatternsFromDir(reportDir: string): FailurePatternsReport {
  const runsDir = path.join(reportDir, "runs");
  if (!fs.existsSync(runsDir)) {
    throw new Error(`No runs directory at ${runsDir}`);
  }
  const records: PerRunRecord[] = [];
  for (const f of fs.readdirSync(runsDir)) {
    if (!f.endsWith(".json")) continue;
    records.push(JSON.parse(fs.readFileSync(path.join(runsDir, f), "utf8")) as PerRunRecord);
  }
  return buildFailurePatternsReport(records, reportDir);
}

/** Convenience writer used by the bench harness. Writes
 *  `failure-patterns.json` next to `aggregate.json`. */
export function writeFailurePatternsReport(
  reportDir: string,
  report: FailurePatternsReport,
): string {
  const outPath = path.join(reportDir, "failure-patterns.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n");
  return outPath;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function bump(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

// ─── CLI ────────────────────────────────────────────────────────────────────

interface CliArgs {
  inputDir: string;
  json: boolean;
  outFile?: string;
}

function parseArgs(argv: string[]): CliArgs {
  const positional: string[] = [];
  let json = false;
  let outFile: string | undefined;
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") json = true;
    else if (a === "--out") outFile = argv[++i];
    else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: tsx scripts/benchmarks/failure-patterns.ts <report-dir> [--json] [--out <file>]",
      );
      process.exit(0);
    } else positional.push(a);
  }
  if (positional.length !== 1) {
    throw new Error("Expected exactly one positional argument: <report-dir>");
  }
  return { inputDir: positional[0], json, outFile };
}

function isDirectExecution(): boolean {
  try {
    const argv1 = process.argv[1] ?? "";
    return argv1.endsWith("failure-patterns.ts") || argv1.endsWith("failure-patterns.js");
  } catch {
    return false;
  }
}

function main(): void {
  let args: CliArgs;
  try {
    args = parseArgs(process.argv);
  } catch (e) {
    console.error(`[failure-patterns] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(3);
  }

  let report: FailurePatternsReport;
  try {
    report = buildFailurePatternsFromDir(args.inputDir);
  } catch (e) {
    console.error(`[failure-patterns] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(3);
  }

  if (args.json) {
    process.stdout.write(JSON.stringify(report) + "\n");
  } else {
    console.log(
      `[failure-patterns] ${report.captured_runs} captured / ${report.scaffold_runs} scaffold / ${report.legacy_runs_without_structural_block} legacy`,
    );
    console.log(`  publication_state: ${JSON.stringify(report.publication_state_distribution)}`);
    if (Object.keys(report.invariant_violation_histogram).length > 0) {
      console.log(`  I-violations: ${JSON.stringify(report.invariant_violation_histogram)}`);
    }
  }

  if (args.outFile) {
    fs.writeFileSync(args.outFile, JSON.stringify(report, null, 2) + "\n");
    console.log(`[failure-patterns] wrote ${args.outFile}`);
  } else {
    const written = writeFailurePatternsReport(args.inputDir, report);
    console.log(`[failure-patterns] wrote ${written}`);
  }

  process.exit(0);
}

if (isDirectExecution()) main();
