#!/usr/bin/env tsx
// ═══════════════════════════════════════════════════════════════════════════
// Structural-equivalence comparator — Task #1171.
//
// Compares the `pipeline_structural_fields` block of a baseline run vs a
// candidate run and reports any structural drift. Operates as a sibling of
// `diff-reports.ts`: where `diff-reports.ts` enforces the legacy canonical
// fields (publication_outcome, validator outcomes, terminal_assessment),
// this comparator enforces the post-#1170 structural fields the runtime
// invariant assertions guarantee (publication_state, withheld_causes,
// chosen_source, candidate_count, body↔envelope coherence, posture).
//
// Strict-equality fields (any drift → severity="strict"):
//   publication_state
//   publication_reason_code
//   chosen_source
//   candidate_count_positive              (locked-semantic: 1+→0 or 0→1+)
//   confidence_tier                       (when both sides observed it)
//   posture                               (PublicResponse.confidencePosture)
//   body_equals_withhold_envelope         (when both sides observed it)
//   body_equals_failure_envelope          (when both sides observed it)
//   source_answer_type                    (when both sides observed it)
//   withheld_causes                       (multiset equality, ignoring order)
//   advisory_causes                       (multiset equality, ignoring order)
//   suppressed_candidates_present         (presence-flip on policy withholds
//                                          is a contract regression — see
//                                          Task #1171 / #1178)
//
// Tolerated fields (informational drift, never strict):
//   candidate_count                       (raw count — only positivity is
//                                          locked; numeric drift while
//                                          positivity is unchanged is info)
//   body_length                           (>20% delta is informational only)
//   fallback_used                         (gate may legitimately re-pick the
//                                          source across runs)
//
// Fields that are `null` on either side are treated as "not observable on
// this capture" and skipped — the same not_observable convention used by
// `bench-pipeline-invariants.ts`. This avoids spurious diffs when one
// capture predates a public-surface extension that the other side picked up.
//
// CLI exit codes (mirror diff-reports.ts):
//   0 = no structural drift
//   1 = at least one strict structural diff
//   2 = baseline contains scaffold record(s)
//   3 = harness/CLI error
// ═══════════════════════════════════════════════════════════════════════════

import * as fs from "fs";
import * as path from "path";
import type { PerRunRecord, PipelineStructuralFields } from "./types";

export type StructuralDiffSeverity = "strict" | "info";

export interface StructuralDiff {
  fixture_id: string;
  severity: StructuralDiffSeverity;
  field: string;
  baseline: unknown;
  candidate: unknown;
  message: string;
}

export interface StructuralComparisonResult {
  diffs: StructuralDiff[];
  strictFailureCount: number;
}

/** Compare two `pipeline_structural_fields` blocks and return the diff list.
 *  Either side may be null/undefined (legacy or scaffold record); when a
 *  side is missing the comparator emits a single info diff and skips the
 *  per-field walk. */
export function compareStructuralFields(
  fixtureId: string,
  base: PipelineStructuralFields | null | undefined,
  cand: PipelineStructuralFields | null | undefined,
): StructuralDiff[] {
  if (!base && !cand) return [];
  if (!base) {
    return [
      {
        fixture_id: fixtureId,
        severity: "info",
        field: "pipeline_structural_fields",
        baseline: null,
        candidate: "present",
        message:
          "baseline missing pipeline_structural_fields (legacy capture); structural comparison skipped",
      },
    ];
  }
  if (!cand) {
    return [
      {
        fixture_id: fixtureId,
        severity: "strict",
        field: "pipeline_structural_fields",
        baseline: "present",
        candidate: null,
        message:
          "candidate missing pipeline_structural_fields (regression — structural snapshot lost)",
      },
    ];
  }

  const diffs: StructuralDiff[] = [];

  // Strict scalar fields. `candidate_count` is intentionally NOT here —
  // only the locked semantic (`candidate_count_positive`) is strict; raw
  // numeric drift while positivity is preserved is reported as info below.
  for (const field of [
    "publication_state",
    "publication_reason_code",
    "chosen_source",
    "candidate_count_positive",
    "confidence_tier",
    "posture",
    "body_equals_withhold_envelope",
    "body_equals_failure_envelope",
    "source_answer_type",
  ] as const) {
    const b = base[field];
    const c = cand[field];
    if (b === null || c === null) continue; // not observable on at least one side
    if (b !== c) {
      diffs.push({
        fixture_id: fixtureId,
        severity: "strict",
        field,
        baseline: b,
        candidate: c,
        message: `structural field '${field}' changed`,
      });
    }
  }

  // Tolerated: raw `candidate_count` numeric drift is informational. The
  // locked structural invariant is `candidate_count_positive` (covered as
  // strict above); a pure numeric change while positivity is unchanged is
  // expected churn (e.g. retrieval re-ranking) and must not gate the suite.
  if (
    base.candidate_count !== null
    && cand.candidate_count !== null
    && base.candidate_count !== cand.candidate_count
  ) {
    const positivityFlipped =
      base.candidate_count_positive !== null
      && cand.candidate_count_positive !== null
      && base.candidate_count_positive !== cand.candidate_count_positive;
    // Skip the info diff when positivity flipped — the strict
    // candidate_count_positive diff above already reports the regression.
    if (!positivityFlipped) {
      diffs.push({
        fixture_id: fixtureId,
        severity: "info",
        field: "candidate_count",
        baseline: base.candidate_count,
        candidate: cand.candidate_count,
        message:
          "candidate_count numeric drift (positivity unchanged — informational)",
      });
    }
  }

  // Multiset equality for cause arrays (order-insensitive).
  for (const field of ["withheld_causes", "advisory_causes"] as const) {
    const b = base[field];
    const c = cand[field];
    if (b === null || c === null) continue;
    if (!multisetsEqual(b, c)) {
      diffs.push({
        fixture_id: fixtureId,
        severity: "strict",
        field,
        baseline: b,
        candidate: c,
        message: `structural cause set '${field}' changed (order-insensitive)`,
      });
    }
  }

  // Tolerated drift: body_length (>20% delta is info, not strict).
  if (base.body_length !== null && cand.body_length !== null) {
    const baseLen = base.body_length;
    const candLen = cand.body_length;
    if (baseLen > 0) {
      const ratio = Math.abs(candLen - baseLen) / baseLen;
      if (ratio > 0.2) {
        diffs.push({
          fixture_id: fixtureId,
          severity: "info",
          field: "body_length",
          baseline: baseLen,
          candidate: candLen,
          message: `body_length drift ${Math.round(ratio * 100)}% exceeds 20% informational band`,
        });
      }
    }
  }

  // Tolerated: fallback_used flips are informational (the gate may legitimately
  // change which source it picks across runs without a structural regression).
  if (
    base.fallback_used !== null
    && cand.fallback_used !== null
    && base.fallback_used !== cand.fallback_used
  ) {
    diffs.push({
      fixture_id: fixtureId,
      severity: "info",
      field: "fallback_used",
      baseline: base.fallback_used,
      candidate: cand.fallback_used,
      message: "fallback_used flipped (informational)",
    });
  }

  // Strict: suppressed_candidates_present is a contract regression when
  // it flips between captures. The signal is admin-only on the public
  // surface today, but when both sides observed it, a presence flip on
  // policy withholds means a fixture either gained or lost a suppressed-
  // candidate audit entry — that is a structural change, not noise.
  // Skipped when either side is null (not observable on this capture).
  if (
    base.suppressed_candidates_present !== null
    && cand.suppressed_candidates_present !== null
    && base.suppressed_candidates_present !== cand.suppressed_candidates_present
  ) {
    diffs.push({
      fixture_id: fixtureId,
      severity: "strict",
      field: "suppressed_candidates_present",
      baseline: base.suppressed_candidates_present,
      candidate: cand.suppressed_candidates_present,
      message: "suppressed_candidates_present flipped (audit-presence regression)",
    });
  }

  return diffs;
}

/** Compare two report directories; returns aggregated diff list and strict
 *  failure count. Refuses to compare when the baseline contains any
 *  scaffold record (throws — caller / CLI translates to exit 2). */
export function compareReportDirectories(
  baselineDir: string,
  candidateDir: string,
): StructuralComparisonResult {
  const baseRuns = loadRuns(baselineDir);
  const candRuns = loadRuns(candidateDir);

  const scaffolded = [...baseRuns.values()].filter(
    (r) => r.capture_status === "scaffold_pending_regeneration",
  );
  if (scaffolded.length > 0) {
    throw new ScaffoldBaselineError(
      `baseline contains ${scaffolded.length} scaffold record(s) (e.g. ${scaffolded[0].fixture_id}). Regenerate the baseline before structural comparison.`,
    );
  }

  const diffs: StructuralDiff[] = [];
  for (const [fixtureId, base] of baseRuns) {
    const cand = candRuns.get(fixtureId);
    if (!cand) {
      diffs.push({
        fixture_id: fixtureId,
        severity: "strict",
        field: "presence",
        baseline: "present",
        candidate: "missing",
        message: "fixture missing from candidate report bundle",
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
    diffs.push(
      ...compareStructuralFields(
        fixtureId,
        base.pipeline_structural_fields ?? null,
        cand.pipeline_structural_fields ?? null,
      ),
    );
  }

  // Surface fixture-set drift in the OTHER direction too: any fixture
  // captured by the candidate run but absent from the baseline indicates
  // either a new fixture that needs a baseline entry or a fixture-id
  // rename that would otherwise pass silently. Marked INFO (not strict)
  // because the locked fixture suite legitimately gains entries over
  // time and the user must opt in via re-baselining.
  for (const fixtureId of candRuns.keys()) {
    if (baseRuns.has(fixtureId)) continue;
    diffs.push({
      fixture_id: fixtureId,
      severity: "info",
      field: "presence",
      baseline: "missing",
      candidate: "present",
      message:
        "fixture present in candidate but not in baseline — re-baseline if this fixture is intentionally new",
    });
  }

  return {
    diffs,
    strictFailureCount: diffs.filter((d) => d.severity === "strict").length,
  };
}

export class ScaffoldBaselineError extends Error {}

// ─── Helpers ────────────────────────────────────────────────────────────────

function loadRuns(dir: string): Map<string, PerRunRecord> {
  const runsDir = path.join(dir, "runs");
  if (!fs.existsSync(runsDir)) {
    throw new Error(`No runs directory at ${runsDir}`);
  }
  const out = new Map<string, PerRunRecord>();
  for (const f of fs.readdirSync(runsDir)) {
    if (!f.endsWith(".json")) continue;
    const rec = JSON.parse(
      fs.readFileSync(path.join(runsDir, f), "utf8"),
    ) as PerRunRecord;
    out.set(rec.fixture_id, rec);
  }
  return out;
}

function multisetsEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const counts = new Map<string, number>();
  for (const s of a) counts.set(s, (counts.get(s) ?? 0) + 1);
  for (const s of b) {
    const c = counts.get(s) ?? 0;
    if (c === 0) return false;
    counts.set(s, c - 1);
  }
  for (const c of counts.values()) if (c !== 0) return false;
  return true;
}

// ─── CLI ────────────────────────────────────────────────────────────────────

interface CliArgs {
  baselineDir: string;
  candidateDir: string;
  json: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const positional: string[] = [];
  let json = false;
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") json = true;
    else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: tsx scripts/benchmarks/structural-comparator.ts <baseline-dir> <candidate-dir> [--json]",
      );
      process.exit(0);
    } else positional.push(a);
  }
  if (positional.length !== 2) {
    throw new Error("Expected exactly two positional arguments: <baseline-dir> <candidate-dir>");
  }
  return { baselineDir: positional[0], candidateDir: positional[1], json };
}

function isDirectExecution(): boolean {
  try {
    const argv1 = process.argv[1] ?? "";
    return argv1.endsWith("structural-comparator.ts")
      || argv1.endsWith("structural-comparator.js");
  } catch {
    return false;
  }
}

function main(): void {
  let args: CliArgs;
  try {
    args = parseArgs(process.argv);
  } catch (e) {
    console.error(`[structural-diff] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(3);
  }

  let result: StructuralComparisonResult;
  try {
    result = compareReportDirectories(args.baselineDir, args.candidateDir);
  } catch (e) {
    if (e instanceof ScaffoldBaselineError) {
      if (args.json) {
        process.stdout.write(
          JSON.stringify({ status: "scaffold_baseline", exitCode: 2, reason: e.message, diffs: [] }) + "\n",
        );
      } else {
        console.error(`[structural-diff] ${e.message}`);
      }
      process.exit(2);
    }
    console.error(`[structural-diff] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(3);
  }

  const exitCode = result.strictFailureCount > 0 ? 1 : 0;
  if (args.json) {
    process.stdout.write(
      JSON.stringify({
        status: exitCode === 0 ? "ok" : "fail",
        exitCode,
        diffCount: result.diffs.length,
        strictFailureCount: result.strictFailureCount,
        diffs: result.diffs,
      }) + "\n",
    );
  } else {
    for (const d of result.diffs) {
      console.log(
        `[${d.severity.toUpperCase()}] ${d.fixture_id} ${d.field}: ${JSON.stringify(d.baseline)} → ${JSON.stringify(d.candidate)} — ${d.message}`,
      );
    }
    if (exitCode === 0) {
      console.log(`[structural-diff] OK — ${result.diffs.length} diff(s), no strict failures`);
    } else {
      console.error(`[structural-diff] FAIL — ${result.strictFailureCount} strict diff(s)`);
    }
  }
  process.exit(exitCode);
}

if (isDirectExecution()) main();
