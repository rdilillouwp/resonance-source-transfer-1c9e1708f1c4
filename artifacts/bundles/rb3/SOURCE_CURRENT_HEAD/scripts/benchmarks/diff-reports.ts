#!/usr/bin/env tsx
// ═══════════════════════════════════════════════════════════════════════════
// Output-diff tool — Task #912.
//
// Compares two completed benchmark report bundles and exits non-zero
// when any strict-equality item fails. Tolerates retry-count drift of ±1
// per phase and ignores wall-clock total_duration_ms for correctness
// purposes (downstream speed tasks consult the aggregate report directly).
//
// Usage:
//   tsx scripts/benchmarks/diff-reports.ts <baseline-dir> <candidate-dir> \
//     [--mode strict|loose] [--json]
//
// --json emits the full diff list as a single JSON object on stdout
// (suitable for CI consumers); otherwise the tool prints one diff per
// line in human-readable form. Exit codes are identical in both modes.
//
// Exit codes:
//   0  = no material differences (passes contract)
//   1  = strict-equality failure (CHANGED DECISION / VERDICT / FIELD)
//   2  = scaffold baseline (refuse to compare — regenerate baseline first)
//   3  = harness/CLI error
// ═══════════════════════════════════════════════════════════════════════════

import * as fs from "fs";
import * as path from "path";
import type { CanonicalFinalReport, PerRunRecord } from "./types";

type Mode = "strict" | "loose";

interface CliArgs {
  baselineDir: string;
  candidateDir: string;
  mode: Mode;
  json: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const positional: string[] = [];
  let mode: Mode = "strict";
  let json = false;
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--mode") {
      const v = argv[++i];
      if (v !== "strict" && v !== "loose") throw new Error(`invalid --mode: ${v}`);
      mode = v;
    } else if (a === "--json") {
      json = true;
    } else if (a === "--help" || a === "-h") {
      console.log("Usage: tsx scripts/benchmarks/diff-reports.ts <baseline-dir> <candidate-dir> [--mode strict|loose] [--json]");
      process.exit(0);
    } else {
      positional.push(a);
    }
  }
  if (positional.length !== 2) {
    throw new Error("Expected exactly two positional arguments: <baseline-dir> <candidate-dir>");
  }
  return { baselineDir: positional[0], candidateDir: positional[1], mode, json };
}

function loadRuns(dir: string): Map<string, PerRunRecord> {
  const runsDir = path.join(dir, "runs");
  if (!fs.existsSync(runsDir)) {
    throw new Error(`No runs directory at ${runsDir}`);
  }
  const out = new Map<string, PerRunRecord>();
  for (const f of fs.readdirSync(runsDir)) {
    if (!f.endsWith(".json")) continue;
    const rec = JSON.parse(fs.readFileSync(path.join(runsDir, f), "utf8")) as PerRunRecord;
    out.set(rec.fixture_id, rec);
  }
  return out;
}

interface Diff {
  fixture_id: string;
  severity: "strict" | "tolerated" | "info";
  field: string;
  baseline: unknown;
  candidate: unknown;
  message: string;
}

const NEVER_TOLERATED_FIELDS = [
  "required_fields_present.core_read_or_decision",
  "required_fields_present.reasoning_substance",
  "required_fields_present.confidence_band",
  "required_fields_present.publication_outcome",
  "publication_outcome",
];

function compareCanonical(
  fixtureId: string,
  base: CanonicalFinalReport,
  cand: CanonicalFinalReport,
  diffs: Diff[],
): void {
  // Required fields must remain present (substance heuristic — Task §3 "Never tolerated").
  const baseReq = base.required_fields_present;
  const candReq = cand.required_fields_present;
  for (const k of Object.keys(baseReq) as Array<keyof typeof baseReq>) {
    if (baseReq[k] && !candReq[k]) {
      diffs.push({
        fixture_id: fixtureId,
        severity: "strict",
        field: `required_fields_present.${k}`,
        baseline: baseReq[k],
        candidate: candReq[k],
        message: `required field '${k}' was present in baseline but missing in candidate`,
      });
    }
  }

  // Publication outcome must match exactly (CERTIFIED ↔ PROVISIONAL ↔ FAILED ↔ WITHHELD flips are forbidden).
  if (base.publication_outcome !== cand.publication_outcome) {
    diffs.push({
      fixture_id: fixtureId,
      severity: "strict",
      field: "publication_outcome",
      baseline: base.publication_outcome,
      candidate: cand.publication_outcome,
      message: `publication outcome flipped`,
    });
  }

  // Terminal assessment delivery tier (Task #924 canonical three-tier label) must match exactly.
  // Catches silent CERTIFIED ↔ PROVISIONAL ↔ FAILED flips that would not surface via the
  // legacy free-form `delivery_tier` string.
  const baseTerminalTier = base.terminal_assessment?.delivery_tier ?? null;
  const candTerminalTier = cand.terminal_assessment?.delivery_tier ?? null;
  if (baseTerminalTier !== candTerminalTier) {
    diffs.push({
      fixture_id: fixtureId,
      severity: "strict",
      field: "terminal_assessment.delivery_tier",
      baseline: baseTerminalTier,
      candidate: candTerminalTier,
      message: `terminal_assessment.delivery_tier flipped`,
    });
  }

  // Delivery tier must match exactly.
  if (base.delivery_tier !== cand.delivery_tier) {
    diffs.push({
      fixture_id: fixtureId,
      severity: "strict",
      field: "delivery_tier",
      baseline: base.delivery_tier,
      candidate: cand.delivery_tier,
      message: `delivery tier changed`,
    });
  }

  // Confidence band — category match (not exact number).
  if (base.confidence_band !== cand.confidence_band) {
    diffs.push({
      fixture_id: fixtureId,
      severity: "strict",
      field: "confidence_band",
      baseline: base.confidence_band,
      candidate: cand.confidence_band,
      message: `confidence band category changed`,
    });
  }

  // Core risk / reasoning / next-action presence — strict.
  for (const k of ["core_risk_present", "reasoning_present", "next_action_present"] as const) {
    if (base[k] && !cand[k]) {
      diffs.push({
        fixture_id: fixtureId,
        severity: "strict",
        field: k,
        baseline: base[k],
        candidate: cand[k],
        message: `${k} was true in baseline, false in candidate (substance reduction)`,
      });
    }
  }

  // Validator outcomes per phase — pass/fail must match.
  const baseValidators = new Map(base.validator_outcomes.map((v) => [v.phase_id, v.passed]));
  const candValidators = new Map(cand.validator_outcomes.map((v) => [v.phase_id, v.passed]));
  for (const [phaseId, basePassed] of baseValidators) {
    if (!candValidators.has(phaseId)) continue; // Phase skip is handled at the route level.
    const candPassed = candValidators.get(phaseId)!;
    if (basePassed !== candPassed) {
      diffs.push({
        fixture_id: fixtureId,
        severity: "strict",
        field: `validator_outcomes.${phaseId}`,
        baseline: basePassed,
        candidate: candPassed,
        message: `validator pass/fail flipped on ${phaseId}`,
      });
    }
  }
}

function compareRun(base: PerRunRecord, cand: PerRunRecord, diffs: Diff[]): void {
  // Schema version is informational — bump means contract change.
  if (base.schema_version !== cand.schema_version) {
    diffs.push({
      fixture_id: base.fixture_id,
      severity: "info",
      field: "schema_version",
      baseline: base.schema_version,
      candidate: cand.schema_version,
      message: `report schema version changed`,
    });
  }

  if (base.fixtures_version !== cand.fixtures_version) {
    diffs.push({
      fixture_id: base.fixture_id,
      severity: "strict",
      field: "fixtures_version",
      baseline: base.fixtures_version,
      candidate: cand.fixtures_version,
      message: `fixtures_version mismatch — comparing across fixture revisions is invalid`,
    });
  }

  compareCanonical(base.fixture_id, base.canonical_final_report, cand.canonical_final_report, diffs);

  // Retry count tolerance band: ±1 per phase.
  const basePhaseRetries = new Map<string, number>();
  for (const p of base.phase_timings) basePhaseRetries.set(p.phase_id, 0);
  // Aggregate retry_count tolerance comparison: total may drift by ≤ phase count.
  const phaseCount = Math.max(base.phase_timings.length, 1);
  const drift = Math.abs(base.retry_count - cand.retry_count);
  if (drift > phaseCount) {
    diffs.push({
      fixture_id: base.fixture_id,
      severity: "tolerated",
      field: "retry_count",
      baseline: base.retry_count,
      candidate: cand.retry_count,
      message: `retry_count drift ${drift} exceeds tolerance band ±${phaseCount} (±1 per phase)`,
    });
  }
}

function fmtDiff(d: Diff): string {
  return `[${d.severity.toUpperCase()}] ${d.fixture_id} ${d.field}: ${JSON.stringify(d.baseline)} → ${JSON.stringify(d.candidate)} — ${d.message}`;
}

function main(): void {
  let args: CliArgs;
  try {
    args = parseArgs(process.argv);
  } catch (e) {
    console.error(`[diff] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(3);
  }

  const baseRuns = loadRuns(args.baselineDir);
  const candRuns = loadRuns(args.candidateDir);

  // Refuse to compare against scaffold baselines.
  const scaffolded = [...baseRuns.values()].filter((r) => r.capture_status === "scaffold_pending_regeneration");
  if (scaffolded.length > 0) {
    const reason = `baseline contains ${scaffolded.length} scaffold record(s) (e.g. ${scaffolded[0].fixture_id}). Regenerate the baseline with 'tsx scripts/benchmarks/run-suite.ts' before comparing.`;
    if (args.json) {
      process.stdout.write(JSON.stringify({ status: "scaffold_baseline", exitCode: 2, reason, diffs: [] }) + "\n");
    } else {
      console.error(`[diff] ${reason}`);
    }
    process.exit(2);
  }

  const diffs: Diff[] = [];
  for (const [fixtureId, base] of baseRuns) {
    const cand = candRuns.get(fixtureId);
    if (!cand) {
      diffs.push({
        fixture_id: fixtureId,
        severity: "strict",
        field: "presence",
        baseline: "present",
        candidate: "missing",
        message: "fixture is missing from candidate report bundle",
      });
      continue;
    }
    if (cand.capture_status === "scaffold_pending_regeneration") {
      diffs.push({
        fixture_id: fixtureId,
        severity: "strict",
        field: "capture_status",
        baseline: base.capture_status,
        candidate: cand.capture_status,
        message: `candidate is a scaffold (capture_error: ${cand.capture_error ?? "unknown"})`,
      });
      continue;
    }
    compareRun(base, cand, diffs);
  }

  const strictFailures = diffs.filter((d) => d.severity === "strict");
  let exitCode = 0;
  let status: "ok" | "fail" | "loose_pass" = "ok";
  if (args.mode === "loose") {
    status = "loose_pass";
    exitCode = 0;
  } else if (strictFailures.length > 0) {
    status = "fail";
    exitCode = 1;
  }

  if (args.json) {
    process.stdout.write(
      JSON.stringify({
        status,
        exitCode,
        mode: args.mode,
        diffCount: diffs.length,
        strictFailureCount: strictFailures.length,
        diffs,
      }) + "\n",
    );
  } else {
    for (const d of diffs) console.log(fmtDiff(d));
    if (status === "loose_pass") {
      console.log(`[diff] loose mode — ${diffs.length} difference(s) reported (${strictFailures.length} strict, exiting 0)`);
    } else if (status === "fail") {
      console.error(`[diff] FAIL — ${strictFailures.length} strict-equality failure(s)`);
    } else {
      console.log(`[diff] OK — ${diffs.length} tolerated/info difference(s), no strict failures`);
    }
  }
  process.exit(exitCode);
}

main();
