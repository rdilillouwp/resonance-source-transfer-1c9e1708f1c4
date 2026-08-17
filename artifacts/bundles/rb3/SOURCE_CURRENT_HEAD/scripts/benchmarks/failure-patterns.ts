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
  /**
   * Roll-up rates over the captured-run population (excludes scaffolds and
   * legacy runs without the structural block). Each rate is a fraction
   * in [0, 1]; the matching `_count` field is the absolute numerator so
   * dashboards can re-derive percentages without rounding loss.
   */
  rates: {
    captured_population: number;
    withheld_rate: number;
    withheld_count: number;
    advisory_rate: number;
    advisory_count: number;
    failed_rate: number;
    failed_count: number;
    certified_rate: number;
    certified_count: number;
    /** chosen_source === "baseline" / population. */
    baseline_used_rate: number;
    baseline_used_count: number;
    /** chosen_source === "synth" / population. */
    synth_used_rate: number;
    synth_used_count: number;
    /** fallback_used === true / population (those that observed the flag). */
    fallback_used_rate: number;
    fallback_used_count: number;
    /** candidate_count_positive === false / population (those that
     *  observed the flag). Matches "no candidate at all" — typically
     *  paired with WITHHELD_EMPTY_OR_INVALID. */
    candidate_count_zero_rate: number;
    candidate_count_zero_count: number;
  };
  /** Subset of fixtures whose capture had `candidate_count_positive === false`.
   *  Includes withhold cause / reason context so a reviewer can see the
   *  cluster shape without re-walking the per-run JSONs. */
  candidate_count_zero_fixtures: Array<{
    fixture_id: string;
    publication_state: string | null;
    publication_reason_code: string | null;
    withhold_reason_code: string | null;
    withheld_causes: string[] | null;
  }>;
  /** Withhold-cause breakdown surfaced as an explicit section so dashboards
   *  don't have to recompute it from withheld_causes_token_histogram. Each
   *  entry is a (cause_token, count) pair sorted by count desc. */
  withhold_cause_breakdown: Array<{ cause: string; count: number }>;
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
    rates: {
      captured_population: 0,
      withheld_rate: 0, withheld_count: 0,
      advisory_rate: 0, advisory_count: 0,
      failed_rate: 0, failed_count: 0,
      certified_rate: 0, certified_count: 0,
      baseline_used_rate: 0, baseline_used_count: 0,
      synth_used_rate: 0, synth_used_count: 0,
      fallback_used_rate: 0, fallback_used_count: 0,
      candidate_count_zero_rate: 0, candidate_count_zero_count: 0,
    },
    candidate_count_zero_fixtures: [],
    withhold_cause_breakdown: [],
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

    if (fields.candidate_count_positive === false) {
      out.candidate_count_zero_fixtures.push({
        fixture_id: r.fixture_id,
        publication_state: fields.publication_state,
        publication_reason_code: fields.publication_reason_code,
        withhold_reason_code: fields.withhold_reason_code,
        withheld_causes: fields.withheld_causes,
      });
    }

    out.per_fixture_summary.push({
      fixture_id: r.fixture_id,
      publication_state: fields.publication_state,
      publication_reason_code: fields.publication_reason_code,
      invariant_violation_codes: violationCodes,
    });
  }

  // ─── Roll-up rates ─────────────────────────────────────────────────────────
  // Population = captured runs that emitted a structural block. Rates are
  // expressed as fractions in [0, 1]; downstream dashboards multiply by 100.
  const population = out.captured_runs - out.legacy_runs_without_structural_block;
  out.rates.captured_population = Math.max(0, population);
  const safeRate = (n: number): number =>
    out.rates.captured_population > 0 ? n / out.rates.captured_population : 0;

  out.rates.withheld_count = out.publication_state_distribution.withheld ?? 0;
  out.rates.advisory_count = out.publication_state_distribution.advisory ?? 0;
  out.rates.failed_count = out.publication_state_distribution.failed ?? 0;
  out.rates.certified_count = out.publication_state_distribution.certified ?? 0;
  out.rates.withheld_rate = safeRate(out.rates.withheld_count);
  out.rates.advisory_rate = safeRate(out.rates.advisory_count);
  out.rates.failed_rate = safeRate(out.rates.failed_count);
  out.rates.certified_rate = safeRate(out.rates.certified_count);

  // chosen_source rates: sum across all state buckets.
  let baselineUsed = 0;
  let synthUsed = 0;
  for (const bucket of Object.values(out.chosen_source_by_state)) {
    baselineUsed += bucket.baseline ?? 0;
    synthUsed += bucket.synth ?? 0;
  }
  out.rates.baseline_used_count = baselineUsed;
  out.rates.synth_used_count = synthUsed;
  out.rates.baseline_used_rate = safeRate(baselineUsed);
  out.rates.synth_used_rate = safeRate(synthUsed);

  // fallback_used + candidate_count_zero rates require re-walking the records
  // because they live on the structural block (not on the histograms).
  // CRITICAL: numerator population MUST match the denominator
  // (captured_population) — i.e. captured runs that emitted a structural
  // block. Skipping scaffolds here keeps numerator and denominator on the
  // same population even if a scaffold record ever leaks a structural
  // block (defense-in-depth — current scaffolds don't, but the schema
  // permits it).
  let fallbackTrue = 0;
  let candZero = 0;
  for (const r of records) {
    if (r.capture_status === "scaffold_pending_regeneration") continue;
    const f = r.pipeline_structural_fields;
    if (!f) continue;
    if (f.fallback_used === true) fallbackTrue++;
    if (f.candidate_count_positive === false) candZero++;
  }
  out.rates.fallback_used_count = fallbackTrue;
  out.rates.fallback_used_rate = safeRate(fallbackTrue);
  out.rates.candidate_count_zero_count = candZero;
  out.rates.candidate_count_zero_rate = safeRate(candZero);

  // Withhold-cause breakdown — sorted by count desc, ties broken alphabetically.
  out.withhold_cause_breakdown = Object.entries(out.withheld_causes_token_histogram)
    .map(([cause, count]) => ({ cause, count }))
    .sort((a, b) => b.count - a.count || a.cause.localeCompare(b.cause));

  // Stable ordering: sort the per-fixture summary alphabetically so diffs of
  // failure-patterns.json are reviewer-friendly across runs.
  out.per_fixture_summary.sort((a, b) => a.fixture_id.localeCompare(b.fixture_id));
  out.candidate_count_zero_fixtures.sort((a, b) => a.fixture_id.localeCompare(b.fixture_id));

  return out;
}

/** Format the report as a human-readable summary block (multi-line string)
 *  suitable for `console.log`-ing from run-suite.ts and CI summaries. */
export function formatFailurePatternsSummary(report: FailurePatternsReport): string {
  const pct = (r: number): string => `${(r * 100).toFixed(1)}%`;
  const lines: string[] = [];
  lines.push(
    `failure-patterns: ${report.captured_runs} captured (${report.scaffold_runs} scaffold, ${report.legacy_runs_without_structural_block} legacy) of ${report.total_runs}`,
  );
  lines.push(
    `  state: certified=${report.rates.certified_count} (${pct(report.rates.certified_rate)}) | advisory=${report.rates.advisory_count} (${pct(report.rates.advisory_rate)}) | withheld=${report.rates.withheld_count} (${pct(report.rates.withheld_rate)}) | failed=${report.rates.failed_count} (${pct(report.rates.failed_rate)})`,
  );
  lines.push(
    `  source: synth=${report.rates.synth_used_count} (${pct(report.rates.synth_used_rate)}) | baseline=${report.rates.baseline_used_count} (${pct(report.rates.baseline_used_rate)}) | fallback_used=${report.rates.fallback_used_count} (${pct(report.rates.fallback_used_rate)})`,
  );
  lines.push(
    `  candidate_count==0: ${report.rates.candidate_count_zero_count} (${pct(report.rates.candidate_count_zero_rate)})`
    + (report.candidate_count_zero_fixtures.length > 0
        ? ` — fixtures: ${report.candidate_count_zero_fixtures.map((f) => f.fixture_id).join(", ")}`
        : ""),
  );
  if (report.withhold_cause_breakdown.length > 0) {
    const top = report.withhold_cause_breakdown
      .slice(0, 5)
      .map((e) => `${e.cause}=${e.count}`)
      .join(", ");
    lines.push(`  withhold causes (top): ${top}`);
  }
  if (Object.keys(report.invariant_violation_histogram).length > 0) {
    const v = Object.entries(report.invariant_violation_histogram)
      .map(([code, n]) => `${code}=${n}`)
      .join(", ");
    lines.push(`  I-violations: ${v}`);
  }
  return lines.join("\n");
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
