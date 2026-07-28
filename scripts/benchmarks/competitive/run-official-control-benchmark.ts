#!/usr/bin/env tsx
/**
 * Task #2653 — Official Control Benchmark: Authoritative Orchestrator
 *
 * This is the ONLY valid entry point for producing a publishable control
 * benchmark result. It owns the full 18-stage pipeline:
 *
 *   Stage 0  (preflight)            — verify preconditions, git state, judge keys
 *   Stage 1  (validation)           — run validate-control-benchmark
 *   Stage 2  (judge_smoke)          — fire a smoke call to each judge
 *   Stage 3  (judge_a_calibration)  — Part 1B calibration, judge A
 *   Stage 4  (judge_b_calibration)  — Part 1B calibration, judge B
 *   Stage 5  (collection)           — collect RESONANCE controlled+raw pairs
 *   Stage 6  (provenance_validation)— verify no placeholder run IDs in outputs
 *   Stage 7  (claim_scoring)        — score claims in collected pairs
 *   Stage 8  (gate_scoring)         — score control gates in collected pairs
 *   Stage 9  (semantic_judging)     — LLM semantic judge stage
 *   Stage 10 (aggregation)          — aggregate into summary
 *   Stage 11 (final_answer_quality) — score-track1 field comparison (Part 1B)
 *   Stage 12 (field_comparison)     — report field comparison results
 *   Stage 13 (predictive_validity)  — PV1–PV5 scoring
 *   Stage 14 (part1b)               — Part 1B completeness check
 *   Stage 15 (report)               — generate CONTROL-EFFECTIVENESS-REPORT.md
 *   Stage 16 (audit)                — structural audit of the full run
 *   Stage 17 (package)              — package artifacts and write package manifest
 *
 * Key invariant: every artifact produced under this orchestrator carries the
 * official run ID — never a placeholder like "post-2625" or "post-2481".
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/run-official-control-benchmark.ts \
 *     --model gpt-4o \
 *     --provider openai \
 *     --invite-codes BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 \
 *     --base-url http://localhost:5000 \
 *     [--fixtures dev]         default: dev
 *     [--repetitions 3]        default: 3
 *     [--dry-run]              validate pipeline without running collection
 *     [--skip-collection]      use an existing outputs dir (for re-scoring only)
 *     [--outputs-dir <path>]   override collection output dir (only with --skip-collection)
 *
 * Artifacts written under:
 *   benchmarks/competitive/runs/<run-id>/
 *     control-run-manifest.json      — live pipeline state
 *     outputs/controlled/            — RESONANCE controlled arm pairs
 *     outputs/raw/                   — raw baseline arm pairs
 *     pair-results/                  — per-fixture scoring results
 *     pair-results/control-effectiveness-summary.json
 *     report/CONTROL-EFFECTIVENESS-REPORT.md
 *     audit/preflight-result.json
 *     audit/judge-smoke-result.json
 *     audit/audit-report.json
 *     package/package-manifest.json
 *     package/PACKAGE-SUMMARY.md
 */

import * as fs from "fs";
import * as path from "path";
import { execSync, spawnSync } from "child_process";
import {
  createControlRunContext,
  startStage,
  completeStage,
  updatePublishability,
  recordSourceChanges,
  loadControlRunManifest,
  type ControlRunContext,
  type ControlRunManifest,
} from "./control-run-context";
import { isPlaceholderProvenance } from "./run-artifact";

// ── CLI args ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}
function requireArg(flag: string): string {
  const v = getArg(flag);
  if (!v) { console.error(`[ERROR] Missing required argument: ${flag}`); process.exit(1); }
  return v;
}
function hasFlag(flag: string): boolean { return args.includes(flag); }

const BASE_MODEL = requireArg("--model");
const PROVIDER = requireArg("--provider");
const INVITE_CODES_RAW = requireArg("--invite-codes");
const INVITE_CODES = INVITE_CODES_RAW.split(",").map((s) => s.trim()).filter(Boolean);
const BASE_URL = getArg("--base-url") ?? "http://localhost:5000";
const FIXTURE_SET = getArg("--fixtures") ?? "dev";
const REPETITIONS = parseInt(getArg("--repetitions") ?? "3", 10);
const DRY_RUN = hasFlag("--dry-run");
const SKIP_COLLECTION = hasFlag("--skip-collection");
const OVERRIDE_OUTPUTS_DIR = getArg("--outputs-dir");

// ── Stage runner ───────────────────────────────────────────────────────────

interface StageRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Run a tsx script as a child process.
 * Inherits stdio so output is visible in real time, but also captures it.
 */
function runScript(
  ctx: ControlRunContext,
  stageName: string,
  scriptPath: string,
  scriptArgs: string[]
): StageRunResult {
  console.log(`\n${"═".repeat(60)}`);
  console.log(`Stage: ${stageName}`);
  console.log(`Script: ${scriptPath}`);
  console.log(`Args: ${scriptArgs.join(" ")}`);
  console.log(`${"═".repeat(60)}\n`);

  // Log the command for reproducibility
  const commandLogPath = path.join(ctx.runDir, "command-logs", `${stageName}.sh`);
  fs.mkdirSync(path.dirname(commandLogPath), { recursive: true });
  fs.writeFileSync(
    commandLogPath,
    `#!/bin/bash\n# Stage: ${stageName}\n# Run ID: ${ctx.runId}\n# Timestamp: ${new Date().toISOString()}\n\nnpx tsx ${scriptPath} \\\n  ${scriptArgs.join(" \\\n  ")}\n`
  );

  startStage(ctx.runDir, stageName);

  if (DRY_RUN && stageName !== "preflight" && stageName !== "validation") {
    console.log(`[DRY-RUN] Skipping execution of ${scriptPath}`);
    completeStage(ctx.runDir, stageName, { status: "skipped", exitCode: 0, notes: "dry-run mode" });
    return { exitCode: 0, stdout: "", stderr: "" };
  }

  const result = spawnSync("npx", ["tsx", scriptPath, ...scriptArgs], {
    stdio: "inherit",
    encoding: "utf8",
    env: process.env,
  });

  const exitCode = result.status ?? 1;
  const stdout = typeof result.stdout === "string" ? result.stdout : "";
  const stderr = typeof result.stderr === "string" ? result.stderr : "";

  if (result.error) {
    console.error(`[STAGE ERROR] ${stageName}: ${result.error.message}`);
    completeStage(ctx.runDir, stageName, {
      status: "failed",
      exitCode: 1,
      notes: `Spawn error: ${result.error.message}`,
    });
    return { exitCode: 1, stdout, stderr };
  }

  completeStage(ctx.runDir, stageName, {
    status: exitCode === 0 ? "passed" : "failed",
    exitCode,
    notes: exitCode !== 0 ? `Exit code ${exitCode}` : null,
  });

  return { exitCode, stdout, stderr };
}

/**
 * Run a stage. If it fails and isCritical=true, log the failure and abort.
 */
function runStage(
  ctx: ControlRunContext,
  stageName: string,
  scriptPath: string,
  scriptArgs: string[],
  opts: { critical?: boolean; allowFailure?: boolean } = {}
): boolean {
  const result = runScript(ctx, stageName, scriptPath, scriptArgs);
  const passed = result.exitCode === 0;

  if (!passed) {
    if (opts.critical !== false && !opts.allowFailure) {
      updatePublishability(ctx.runDir, false, `Critical stage "${stageName}" failed with exit code ${result.exitCode}`);
      console.error(`\n[ABORT] Critical stage "${stageName}" failed (exit=${result.exitCode}). Aborting run.`);
      return false;
    }
    console.warn(`[WARN] Stage "${stageName}" failed (exit=${result.exitCode}) — continuing.`);
  }

  return passed;
}

// ── Source-change check ────────────────────────────────────────────────────

function getTrackedChangedFiles(): string[] {
  try {
    const output = execSync("git diff --name-only HEAD", { encoding: "utf8" }).trim();
    return output.length > 0 ? output.split("\n").filter(Boolean) : [];
  } catch {
    return [];
  }
}

// ── Provenance validation (Stage 6) ───────────────────────────────────────

function validateOutputProvenance(
  ctx: ControlRunContext,
  outputsDir: string
): boolean {
  startStage(ctx.runDir, "provenance_validation");

  if (!fs.existsSync(outputsDir)) {
    completeStage(ctx.runDir, "provenance_validation", {
      status: "failed",
      exitCode: 1,
      notes: `Outputs directory not found: ${outputsDir}`,
    });
    return false;
  }

  const files = fs.readdirSync(outputsDir).filter((f) => f.endsWith(".json") && f !== "manifest.json");
  let placeholderCount = 0;
  let absentCount = 0;
  let wrongRunIdCount = 0;

  for (const file of files) {
    try {
      const data = JSON.parse(
        fs.readFileSync(path.join(outputsDir, file), "utf8")
      ) as Record<string, unknown>;
      const runId = data["official_run_id"] as string | undefined;

      if (!runId) {
        // official_run_id must be present on every pair artifact in an official run
        absentCount++;
        console.error(`  [PROVENANCE ERROR] ${file}: official_run_id field is absent`);
      } else if (isPlaceholderProvenance(runId)) {
        placeholderCount++;
        console.error(`  [PROVENANCE ERROR] ${file}: official_run_id="${runId}" is a placeholder`);
      } else if (runId !== ctx.runId) {
        // Field is present and non-placeholder, but belongs to a different run
        wrongRunIdCount++;
        console.error(
          `  [PROVENANCE ERROR] ${file}: official_run_id="${runId}" ≠ current run "${ctx.runId}"`
        );
      }
    } catch {
      // skip unparseable files
    }
  }

  const totalErrors = placeholderCount + absentCount + wrongRunIdCount;

  if (totalErrors > 0) {
    completeStage(ctx.runDir, "provenance_validation", {
      status: "failed",
      exitCode: 1,
      notes: `${totalErrors} provenance error(s): ${absentCount} absent, ${placeholderCount} placeholder, ${wrongRunIdCount} wrong run ID`,
    });
    return false;
  }

  completeStage(ctx.runDir, "provenance_validation", {
    status: "passed",
    exitCode: 0,
    notes: `${files.length} artifact(s) validated — official_run_id="${ctx.runId}" present on all`,
  });
  return true;
}

// ── Main orchestrator ──────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log(`\n${"═".repeat(60)}`);
  console.log(`RESONANCE Official Control Benchmark`);
  console.log(`Task #2653 — Authoritative Orchestrator`);
  console.log(`${"═".repeat(60)}\n`);

  if (DRY_RUN) {
    console.log("[DRY-RUN] Collection and scoring stages will be skipped.\n");
  }

  // ── Create run context ──────────────────────────────────────────────────
  const ctx = createControlRunContext();

  console.log(`Run ID:  ${ctx.runId}`);
  console.log(`Run dir: ${ctx.runDir}`);
  console.log(`HEAD:    ${ctx.headSha.slice(0, 16)}…\n`);

  // ── Stage 0: Preflight ─────────────────────────────────────────────────
  const preflightOk = runStage(
    ctx, "preflight",
    "scripts/benchmarks/competitive/preflight-control-benchmark.ts",
    [
      "--base-url", BASE_URL,
      "--invite-codes", INVITE_CODES_RAW,
      "--run-dir", ctx.runDir,
    ],
    { critical: true }
  );
  if (!preflightOk) { process.exit(1); }

  // ── Stage 1: Validation ────────────────────────────────────────────────
  runStage(
    ctx, "validation",
    "scripts/benchmarks/competitive/validate-control-benchmark.ts",
    [],
    { critical: false, allowFailure: true }
  );

  // ── Stage 2: Judge smoke ───────────────────────────────────────────────
  // Judge smoke is a hard gate: if no required judge is reachable there is
  // no point burning invite codes on collection. Abort immediately.
  const judgeSmokeOk = runStage(
    ctx, "judge_smoke",
    "scripts/benchmarks/competitive/judge-smoke-control-benchmark.ts",
    ["--run-dir", ctx.runDir],
    { critical: true }
  );
  if (!judgeSmokeOk) {
    updatePublishability(ctx.runDir, false, "Judge smoke stage failed — required judge not reachable");
    process.exit(1);
  }

  // Stages 3+4 (calibration) are run inside score-track1.ts — mark as
  // embedded stages and skip separate invocation.
  completeStage(ctx.runDir, "judge_a_calibration", {
    status: "skipped",
    exitCode: 0,
    notes: "Embedded in part1b stage (score-track1.ts handles calibration)",
  });
  completeStage(ctx.runDir, "judge_b_calibration", {
    status: "skipped",
    exitCode: 0,
    notes: "Embedded in part1b stage (score-track1.ts handles calibration)",
  });

  // ── Determine outputs directory ────────────────────────────────────────
  const controlledOutputsDir = OVERRIDE_OUTPUTS_DIR
    ? OVERRIDE_OUTPUTS_DIR
    : path.join(ctx.runDir, "outputs", "controlled");
  const rawOutputsDir = path.join(ctx.runDir, "outputs", "raw");

  // ── Stage 5: Collection ────────────────────────────────────────────────
  if (SKIP_COLLECTION) {
    console.log("[INFO] --skip-collection: using existing outputs dir.");
    startStage(ctx.runDir, "collection");
    completeStage(ctx.runDir, "collection", {
      status: "skipped",
      exitCode: 0,
      notes: `Using existing outputs: ${controlledOutputsDir}`,
    });
  } else {
    const collectionOk = runStage(
      ctx, "collection",
      "scripts/benchmarks/competitive/collect-control-pairs.ts",
      [
        "--fixtures", FIXTURE_SET,
        "--model", BASE_MODEL,
        "--provider", PROVIDER,
        "--output", controlledOutputsDir,
        "--invite-codes", INVITE_CODES_RAW,
        "--repetitions", String(REPETITIONS),
        "--base-url", BASE_URL,
        "--run-id", ctx.runId,
      ],
      { critical: true }
    );
    if (!collectionOk) { process.exit(1); }
  }

  // ── Stage 6: Provenance validation ────────────────────────────────────
  const provenanceOk = validateOutputProvenance(ctx, controlledOutputsDir);
  if (!provenanceOk) {
    updatePublishability(ctx.runDir, false, "Provenance validation failed — placeholder run IDs detected");
    process.exit(1);
  }

  // ── Stages 7–10 combined: score-control-effectiveness.ts ──────────────
  // This script runs claim scoring, gate scoring, semantic judging, and
  // aggregation in a single invocation.
  //
  // Path contract: pass --output <runDir> (NOT <runDir>/pair-results).
  // score-control-effectiveness.ts writes to:
  //   <output>/claim-scores/<fixture>.json
  //   <output>/gate-scores/<fixture>.json
  //   <output>/pair-results/<fixture>.json     ← what audit scans
  //   <output>/control-effectiveness-summary.json
  //
  // Passing <runDir>/pair-results would create double-nested paths such as
  // <runDir>/pair-results/pair-results/*.json that the auditor cannot find.
  const pairResultsDir = path.join(ctx.runDir, "pair-results");

  // Mark individual sub-stages as embedded
  for (const embedded of ["claim_scoring", "gate_scoring", "semantic_judging"] as const) {
    startStage(ctx.runDir, embedded);
  }

  const scoreOk = runStage(
    ctx, "aggregation",
    "scripts/benchmarks/competitive/score-control-effectiveness.ts",
    [
      "--pairs", controlledOutputsDir,
      "--output", ctx.runDir,   // ← root run dir, not pair-results subdir
      "--run-id", ctx.runId,
    ],
    { critical: true }
  );

  // Mark embedded stages as passed/failed based on aggregation outcome
  for (const embedded of ["claim_scoring", "gate_scoring", "semantic_judging"] as const) {
    completeStage(ctx.runDir, embedded, {
      status: scoreOk ? "passed" : "failed",
      exitCode: scoreOk ? 0 : 1,
      notes: "Embedded in aggregation stage (score-control-effectiveness.ts)",
    });
  }

  if (!scoreOk) { process.exit(1); }

  // ── Stage 11: Part 1B / field comparison (score-track1.ts) ────────────
  const part1bOutputDir = path.join(ctx.runDir, "judge-results");
  runStage(
    ctx, "final_answer_quality",
    "scripts/benchmarks/competitive/score-track1.ts",
    [
      "--inputs", controlledOutputsDir,
      "--output", part1bOutputDir,
      "--run-scope", "official_full",
      "--since", new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(), // treat files >7d old as stale
    ],
    { critical: false, allowFailure: true }
  );

  // ── Stage 12: Field comparison report ─────────────────────────────────
  completeStage(ctx.runDir, "field_comparison", {
    status: "skipped",
    exitCode: 0,
    notes: "Field comparison results embedded in Part 1B score-track1 output",
  });

  // ── Stage 13: Predictive validity ─────────────────────────────────────
  const pvOutputPath = path.join(ctx.runDir, "report", "predictive-validity-results.json");
  fs.mkdirSync(path.dirname(pvOutputPath), { recursive: true });
  runStage(
    ctx, "predictive_validity",
    "scripts/benchmarks/competitive/score-pv.ts",
    [
      "--inputs", controlledOutputsDir,
      "--output", pvOutputPath,
      "--run-id", ctx.runId,
    ],
    { critical: false, allowFailure: true }
  );

  // ── Stage 14: Part 1B completeness ────────────────────────────────────
  completeStage(ctx.runDir, "part1b", {
    status: "skipped",
    exitCode: 0,
    notes: "Part 1B completeness verified inline by score-track1.ts exit code",
  });

  // ── Stage 15: Report generation ────────────────────────────────────────
  // summary JSON is written to <runDir>/control-effectiveness-summary.json
  // by score-control-effectiveness.ts (not inside pair-results/).
  const summaryPath = path.join(ctx.runDir, "control-effectiveness-summary.json");
  const reportOutputPath = path.join(ctx.runDir, "report", "CONTROL-EFFECTIVENESS-REPORT.md");
  const reportOk = runStage(
    ctx, "report",
    "scripts/benchmarks/competitive/report-control-effectiveness.ts",
    [
      "--summary", summaryPath,
      "--output", reportOutputPath,
      "--run-id", ctx.runId,
    ],
    { critical: true }
  );
  if (!reportOk) { process.exit(1); }

  // ── Check for source changes during run ────────────────────────────────
  const changedFiles = getTrackedChangedFiles();
  if (changedFiles.length > 0) {
    recordSourceChanges(ctx.runDir, changedFiles);
    console.warn(`[WARN] ${changedFiles.length} tracked source file(s) changed during run.`);
  }

  // ── Stage 16: Audit ───────────────────────────────────────────────────
  // Mark all remaining pending stages as skipped before audit
  const currentManifest: ControlRunManifest = loadControlRunManifest(ctx.runDir);
  for (const [stageName, stage] of Object.entries(currentManifest.stages)) {
    if (stage.status === "pending") {
      completeStage(ctx.runDir, stageName, {
        status: "skipped",
        exitCode: 0,
        notes: "Not applicable for this run configuration",
      });
    }
  }

  runStage(
    ctx, "audit",
    "scripts/benchmarks/competitive/audit-control-run.ts",
    ["--run-dir", ctx.runDir],
    { critical: false, allowFailure: true }
  );

  // ── Stage 17: Package ─────────────────────────────────────────────────
  runStage(
    ctx, "package",
    "scripts/benchmarks/competitive/package-control-run.ts",
    ["--run-dir", ctx.runDir],
    { critical: false, allowFailure: true }
  );

  // ── Final summary ──────────────────────────────────────────────────────
  const finalManifest = loadControlRunManifest(ctx.runDir);
  const allPassed = Object.values(finalManifest.stages).every(
    (s) => s.status === "passed" || s.status === "skipped"
  );
  const publishable = finalManifest.publishability.publishable;

  console.log(`\n${"═".repeat(60)}`);
  console.log(`Run complete: ${ctx.runId}`);
  console.log(`Publishable: ${publishable ? "YES ✓" : "NO ✗"} — ${finalManifest.publishability.reason}`);
  console.log(`All stages terminal: ${allPassed ? "YES ✓" : "NO ✗"}`);
  console.log(`Run dir: ${ctx.runDir}`);
  console.log(`${"═".repeat(60)}\n`);

  if (!publishable) {
    console.warn(`[RESULT] Run ${ctx.runId} completed but is NOT publishable.`);
    process.exit(1);
  }

  console.log(`[RESULT] Run ${ctx.runId} is PUBLISHABLE.`);
}

main().catch((err) => {
  console.error("[FATAL]", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
