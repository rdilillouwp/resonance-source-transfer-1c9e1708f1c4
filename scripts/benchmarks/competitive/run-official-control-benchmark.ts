#!/usr/bin/env tsx
/**
 * Task #2653 — Official Control Benchmark: Authoritative Orchestrator
 *
 * This is the ONLY valid entry point for producing a publishable control
 * benchmark result. It owns the full 21-step launch order (H15):
 *
 *   Step  1  (preflight)            — verify preconditions, git state, judge keys
 *   Step  2  (validation)           — run validate-control-benchmark (fixture schema)
 *   Step  3  (judge_smoke)          — fire a smoke call to each judge
 *   Step  4  (judge_a_calibration)  — Part 1B calibration, judge A
 *   Step  5  (judge_b_calibration)  — Part 1B calibration, judge B
 *   Step  6  (scorer_round_trip)    — embedded in preflight: scorer produces a causal pair
 *   Step  7  (invite_capacity)      — embedded in preflight: invite headroom check
 *   Step  8  (source_provenance)    — clean source delta (start → end) verified by harness
 *   Step  9  (fixture_coverage)     — one runtime fixture per active family verified
 *   Step 10  (canary)               — 9-family canary: 1 rep × 9 fixtures, all gate conditions
 *   Step 11  (canary_gate_assert)   — assertCanaryReadyForFullCollection; BLOCKS step 12+
 *   Step 12  (collection)           — full RESONANCE controlled+raw pairs (all fixtures)
 *   Step 13  (provenance_validation)— verify no placeholder run IDs in outputs
 *   Step 14  (claim_scoring)        — score claims in collected pairs
 *   Step 15  (gate_scoring)         — score control gates in collected pairs
 *   Step 16  (semantic_judging)     — LLM semantic judge stage
 *   Step 17  (aggregation)          — aggregate into summary
 *   Step 18  (final_answer_quality) — score-track1 field comparison (Part 1B)
 *   Step 19  (report)               — generate CONTROL-EFFECTIVENESS-REPORT.md
 *   Step 20  (audit)                — structural audit of the full run
 *   Step 21  (package)              — package artifacts and write package manifest
 *
 * KEY INVARIANT (H15): full collection (Step 12) is unreachable until the
 * canary gate (Steps 10–11) has passed. The canary stage is critical=true;
 * any gate failure causes immediate process exit with a non-zero code.
 *
 * Steps 6–9 are embedded checks within the preflight and calibration scripts;
 * they do not appear as separate manifest entries but must pass implicitly.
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
 *     [--concurrency 1-3]      optional safe controlled-session worker override
 *     [--dry-run]              validate pipeline without running collection
 *     [--skip-collection]      use an existing outputs dir (for re-scoring only)
 *     [--outputs-dir <path>]   override collection output dir (only with --skip-collection)
 *     [--calibration-dir <p>]  override calibration artifact dir for H4 judge-identity loading
 *                              (only meaningful with --skip-collection; defaults to the run's
 *                              own calibration dir; if omitted and artifacts are absent the run
 *                              is marked non-publishable)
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
 *     <stageName>.log                — persistent stdout/stderr tee for each stage
 */

import * as fs from "fs";
import * as path from "path";
import { createHash } from "crypto";
import { execSync, spawn, type ChildProcess } from "child_process";
import {
  createControlRunContext,
  startStage,
  completeStage,
  updatePublishability,
  recordSourceChanges,
  loadControlRunManifest,
  saveControlRunManifest,
  CONTROL_RUN_ID_REGEX,
  type ControlRunContext,
  type ControlRunManifest,
} from "./control-run-context";
import { isPlaceholderProvenance } from "./run-artifact";
import { makeControlRunPaths } from "./control-run-paths";
import {
  BENCHMARK_JUDGE_MODEL,
  BENCHMARK_ANTHROPIC_JUDGE_MODEL,
  CONTROL_BENCHMARK_MAX_PRODUCT_FAILURE_RATE,
} from "./benchmark-config";
import {
  assertBenchmarkRoundTripPaths,
  writeBenchmarkRoundTripSentinel,
  removeBenchmarkRoundTripSentinel,
  loadJudgeModel,
} from "./preflight-roundtrip";
import {
  isProcessAlive,
  acquireRunLock as _acquireRunLock,
  releaseRunLock as _releaseRunLock,
} from "./run-lock-helpers";
import { getGitProvenance } from "../../readiness/common";
import {
  assessOfficialBenchmarkReceipt,
  sealOfficialBenchmarkReceipt,
  sha256OfficialEvidence,
  type OfficialBenchmarkReceiptPayload,
} from "./official-live-evidence";
import { OFFICIAL_CANARY_FIXTURE_IDS } from "./benchmark-guards";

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
const COLLECTION_CONCURRENCY = getArg("--concurrency");
const DRY_RUN = hasFlag("--dry-run");
const SKIP_COLLECTION = hasFlag("--skip-collection");
const OVERRIDE_OUTPUTS_DIR = getArg("--outputs-dir");
// Optional override for H4 judge-identity loading under --skip-collection.
// When supplied, loadJudgeModel reads from this directory instead of the
// run's own calibration dir.  Ignored when --skip-collection is not set.
const CALIBRATION_DIR_OVERRIDE = getArg("--calibration-dir");
// Resume support: skip calibration overhead when the server restarts mid-run
const RESUME_RUN_DIR = getArg("--run-dir");
const START_FROM = getArg("--start-from"); // stage name to jump to, marking all prior stages skipped
const SKIP_STAGES_SET = new Set(
  (getArg("--skip-stages") ?? "").split(",").map((s) => s.trim()).filter(Boolean)
); // comma-separated list of stage names to skip entirely (e.g. --skip-stages predictive_validity)

const STAGE_ORDER = [
  "preflight", "validation", "judge_smoke",
  "judge_a_calibration", "judge_b_calibration",
  // Step 10–11: 9-family canary gate (H15) — MUST pass before collection.
  // Full collection (step 12) is unreachable if canary fails.
  "canary",
  "collection", "provenance_validation",
  "claim_scoring", "gate_scoring", "semantic_judging",
  "aggregation", "final_answer_quality", "field_comparison",
  "predictive_validity", "part1b", "report", "audit", "package",
] as const;

// ── Durability state (module-level — accessible from signal handlers) ────────

/** Active child process for the currently-running stage, if any. */
let _activeChild: ChildProcess | null = null;
/** Run directory set immediately after context is established. */
let _runDir: string | null = null;
/** Absolute path to the PID lock file, set after lock acquisition. */
let _pidPath: string | null = null;
/** Heartbeat interval handle, cleared on clean exit. */
let _heartbeatInterval: ReturnType<typeof setInterval> | null = null;

// ── Lock helpers ─────────────────────────────────────────────────────────────
// Implementations live in run-lock-helpers.ts (side-effect-free, unit-testable).
// Re-exported here for callers that import from this module.

export { isProcessAlive, acquireRunLock as _acquireRunLockFromHelper } from "./run-lock-helpers";

/** Acquire the run lock; delegates to run-lock-helpers.ts. */
export function acquireRunLock(runDir: string): string {
  return _acquireRunLock(runDir);
}

export function releaseRunLock(pidPath: string | null = _pidPath): void {
  _releaseRunLock(pidPath);
  _pidPath = null;
}

// ── Heartbeat helpers ────────────────────────────────────────────────────────

/**
 * Starts a 30-second interval that writes `last_heartbeat_at` into the run
 * manifest. A watcher can use this to detect a killed orchestrator: if
 * last_heartbeat_at is >60 s in the past and completed_at is still null,
 * the orchestrator is dead, not merely slow.
 */
export function startHeartbeat(runDir: string): ReturnType<typeof setInterval> {
  return setInterval(() => {
    try {
      const m = loadControlRunManifest(runDir);
      (m as unknown as Record<string, unknown>).last_heartbeat_at = new Date().toISOString();
      saveControlRunManifest(runDir, m);
    } catch { /* best-effort — never crash on heartbeat write */ }
  }, 30_000);
}

// ── Signal handling ──────────────────────────────────────────────────────────

/**
 * Records the received signal and timestamp into the run manifest.
 * Best-effort — called on the signal kill path where any throw is fatal.
 */
export function recordExitSignal(signal: string, runDir: string | null = _runDir): void {
  if (!runDir) return;
  try {
    const m = loadControlRunManifest(runDir);
    (m as unknown as Record<string, unknown>).exit_signal = signal;
    (m as unknown as Record<string, unknown>).exited_at = new Date().toISOString();
    saveControlRunManifest(runDir, m);
  } catch { /* best effort on kill path */ }
}

/**
 * SIGTERM/SIGINT handler: terminates the active child, records the signal in
 * the manifest, clears the heartbeat, removes the PID lock, and exits cleanly.
 * A short delay before process.exit() lets the child flush its final stdout.
 */
function gracefulShutdown(signal: string): void {
  console.error(`\n[SHUTDOWN] Received ${signal} — checkpointing manifest and exiting...`);
  if (_activeChild) {
    const child = _activeChild;
    _activeChild = null;
    try { child.kill("SIGTERM"); } catch { /* already gone */ }
    // Give the child 400 ms to honour SIGTERM, then force-kill so no orphan
    // process can continue spending money after the orchestrator exits.
    setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* already gone */ } }, 400);
  }
  if (_heartbeatInterval) {
    clearInterval(_heartbeatInterval);
    _heartbeatInterval = null;
  }
  recordExitSignal(signal);
  releaseRunLock(_pidPath);
  setTimeout(() => process.exit(0), 500);
}

// ── Stage runner ───────────────────────────────────────────────────────────

interface StageRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Run a tsx script as a supervised child process.
 *
 * Inherits stdin; pipes stdout and stderr so they appear on the console in
 * real time AND are persisted to <runDir>/<stageName>.log for post-mortem
 * inspection after a kill.  The log is opened in append mode so successive
 * attempts accumulate rather than overwrite.
 *
 * Sets _activeChild so signal handlers can terminate the child cleanly.
 */
async function runScript(
  ctx: ControlRunContext,
  stageName: string,
  scriptPath: string,
  scriptArgs: string[]
): Promise<StageRunResult> {
  console.log(`\n${"═".repeat(60)}`);
  console.log(`Stage: ${stageName}`);
  console.log(`Script: ${scriptPath}`);
  console.log(`Args: ${scriptArgs.join(" ")}`);
  console.log(`${"═".repeat(60)}\n`);

  // Persist the exact shell command for reproducibility / manual re-runs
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

  // Persistent stage log — append so repeated attempts don't lose prior output
  const stageLogPath = path.join(ctx.runDir, `${stageName}.log`);
  const logStream = fs.createWriteStream(stageLogPath, { flags: "a" });
  logStream.write(`\n── Stage attempt: ${new Date().toISOString()} ──\n`);

  const child = spawn("npx", ["tsx", scriptPath, ...scriptArgs], {
    stdio: ["inherit", "pipe", "pipe"],
    env: process.env,
  });

  _activeChild = child;

  child.stdout?.on("data", (chunk: Buffer) => {
    process.stdout.write(chunk);
    logStream.write(chunk);
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    process.stderr.write(chunk);
    logStream.write(chunk);
  });

  const exitCode = await new Promise<number>((resolve) => {
    child.on("close", (code) => {
      _activeChild = null;
      logStream.end();
      resolve(code ?? 1);
    });
    child.on("error", (err) => {
      _activeChild = null;
      logStream.write(`\n[SPAWN ERROR] ${err.message}\n`);
      logStream.end();
      console.error(`[STAGE ERROR] ${stageName}: ${err.message}`);
      resolve(1);
    });
  });

  completeStage(ctx.runDir, stageName, {
    status: exitCode === 0 ? "passed" : "failed",
    exitCode,
    notes: exitCode !== 0 ? `Exit code ${exitCode}` : undefined,
  });

  return { exitCode, stdout: "", stderr: "" };
}

interface CollectorTimingReport {
  queue_wait_ms: number;
  poll_wait_ms: number;
  poll_request_ms: number;
  poll_total_ms: number;
  poll_cycles: number;
  collection_active_ms: number;
  collection_wall_ms: number;
}

function durationMs(startedAt: string | null, completedAt: string | null): number {
  if (!startedAt || !completedAt) return 0;
  const duration = Date.parse(completedAt) - Date.parse(startedAt);
  return Number.isFinite(duration) && duration >= 0 ? duration : 0;
}

function readCollectorTiming(outputDir: string): CollectorTimingReport | null {
  try {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(outputDir, "manifest.json"), "utf8"),
    ) as { collector_timing?: Partial<CollectorTimingReport> };
    const timing = manifest.collector_timing;
    if (!timing) return null;
    const value = (key: keyof CollectorTimingReport): number => {
      const candidate = timing[key];
      return typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 0
        ? candidate
        : 0;
    };
    return {
      queue_wait_ms: value("queue_wait_ms"),
      poll_wait_ms: value("poll_wait_ms"),
      poll_request_ms: value("poll_request_ms"),
      poll_total_ms: value("poll_total_ms"),
      poll_cycles: value("poll_cycles"),
      collection_active_ms: value("collection_active_ms"),
      collection_wall_ms: value("collection_wall_ms"),
    };
  } catch {
    return null;
  }
}

function writeBenchmarkTimingReport(
  ctx: ControlRunContext,
  canaryOutputsDir: string,
  controlledOutputsDir: string,
): void {
  const manifest = loadControlRunManifest(ctx.runDir);
  const stageDurationMs = (stageName: string): number => {
    const stage = manifest.stages[stageName];
    return durationMs(stage?.startedAt ?? null, stage?.completedAt ?? null);
  };
  const canary = readCollectorTiming(canaryOutputsDir);
  const collection = readCollectorTiming(controlledOutputsDir);
  const collectorTimings = [canary, collection].filter(
    (timing): timing is CollectorTimingReport => timing !== null,
  );
  const sumCollector = (key: keyof CollectorTimingReport): number =>
    collectorTimings.reduce((total, timing) => total + timing[key], 0);
  const judgeStages = [
    "judge_smoke",
    "judge_a_calibration",
    "judge_b_calibration",
    "aggregation",
    "final_answer_quality",
    "predictive_validity",
  ];
  const report = {
    generated_at_iso: new Date().toISOString(),
    official_run_id: ctx.runId,
    timing_ms: {
      queue: sumCollector("queue_wait_ms"),
      poll: sumCollector("poll_total_ms"),
      collection: stageDurationMs("canary") + stageDurationMs("collection"),
      judge: judgeStages.reduce((total, stageName) => total + stageDurationMs(stageName), 0),
      reporting: stageDurationMs("report"),
    },
    collection_detail: {
      canary,
      collection,
      semantics: {
        queue: "Aggregate wait to acquire an unused invite-code lease.",
        poll: "Aggregate collector wait and canonical-publication poll request time.",
        collection: "Official wall-clock duration of the canary and full collection stages.",
        judge: "Official wall-clock duration of judge and judge-backed scoring stages.",
        reporting: "Official wall-clock duration of report generation.",
      },
    },
  };
  const timingPath = path.join(ctx.runDir, "report", "BENCHMARK-TIMING-REPORT.json");
  fs.writeFileSync(timingPath, JSON.stringify(report, null, 2));
  console.log(
    `[TIMING] queue=${report.timing_ms.queue}ms poll=${report.timing_ms.poll}ms ` +
    `collection=${report.timing_ms.collection}ms judge=${report.timing_ms.judge}ms ` +
    `reporting=${report.timing_ms.reporting}ms → ${timingPath}`,
  );
}

/**
 * Run a stage. Skips immediately if the stage already has status "passed"
 * in the manifest (safe resume across process restarts).  If it fails and
 * critical=true, logs the failure and returns false for the caller to abort.
 */
async function runStage(
  ctx: ControlRunContext,
  stageName: string,
  scriptPath: string,
  scriptArgs: string[],
  opts: { critical?: boolean; allowFailure?: boolean } = {}
): Promise<boolean> {
  // ── Resume shortcut: skip stages already completed in a prior attempt ─────
  const currentManifest = loadControlRunManifest(ctx.runDir);
  if (currentManifest.stages[stageName]?.status === "passed") {
    console.log(`[SKIP] Stage "${stageName}" already passed in a prior attempt — skipping`);
    return true;
  }

  // ── --skip-stages flag ────────────────────────────────────────────────────
  if (SKIP_STAGES_SET.has(stageName)) {
    const isCritical = opts.critical !== false && !opts.allowFailure;
    if (isCritical) {
      // Critical stages cannot be skipped — doing so would allow a run to
      // reach "publishable" status without mandatory validation gates firing.
      updatePublishability(ctx.runDir, false, `Critical stage "${stageName}" was requested to be skipped via --skip-stages, which is not permitted`);
      console.error(
        `\n[ABORT] Stage "${stageName}" is a critical gate and cannot be skipped via --skip-stages. ` +
          `Only non-critical stages (allowFailure: true) may be skipped this way.`
      );
      process.exit(1);
    }
    startStage(ctx.runDir, stageName);
    completeStage(ctx.runDir, stageName, { status: "skipped", exitCode: 0, notes: "--skip-stages flag (non-critical stage)" });
    console.log(`[SKIP] Stage "${stageName}" skipped via --skip-stages flag`);
    return true;
  }

  const result = await runScript(ctx, stageName, scriptPath, scriptArgs);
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

// ── Resume provenance check ───────────────────────────────────────────────

/**
 * On resume, verifies that all tracked benchmark source files still match the
 * SHA-256 hashes recorded when the run was first created.
 *
 * This closes the blind spot in getTrackedChangedFiles() (which only sees
 * uncommitted working-tree changes via `git diff HEAD`): a run resumed after
 * committed harness changes would otherwise silently produce results certified
 * under the wrong source SHA, with source_files_changed_during_run staying
 * empty even though the harness was completely rewritten.
 *
 * Hard-stops with process.exit(1) when committed changes are detected.
 * Callers must not proceed — the only correct action is a fresh run.
 */
function checkSourceFilesOnResume(ctx: ControlRunContext): void {
  const stored = ctx.manifest.tracked_source_file_hashes_at_start ?? {};
  if (Object.keys(stored).length === 0) {
    console.warn("[RESUME] No tracked source hashes in manifest — skipping provenance check (pre-durability run).");
    return;
  }

  const changed: string[] = [];
  for (const [relPath, storedHash] of Object.entries(stored)) {
    if (storedHash === "unavailable") continue; // file did not exist at run start — skip
    const full = path.resolve(process.cwd(), relPath);
    let currentHash: string;
    try {
      const content = fs.readFileSync(full);
      currentHash = createHash("sha256").update(content).digest("hex");
    } catch {
      // File was present at run start but is gone now — treat as changed.
      changed.push(relPath);
      console.error(`  [PROVENANCE] Missing: ${relPath} (present at run start, now gone)`);
      continue;
    }
    if (currentHash !== storedHash) {
      changed.push(relPath);
      console.error(`  [PROVENANCE] Changed: ${relPath}`);
      console.error(`    stored hash:  ${storedHash.slice(0, 16)}…`);
      console.error(`    current hash: ${currentHash.slice(0, 16)}…`);
    }
  }

  if (changed.length > 0) {
    recordSourceChanges(ctx.runDir, changed);
    console.error(
      `\n[ABORT] Harness source files changed since run ${ctx.runId} was created.\n` +
      `Changed (${changed.length}): ${changed.join(", ")}\n` +
      `\nResume is BLOCKED — mixing harness versions produces results with false provenance.\n` +
      `The manifest's head_sha (${ctx.headSha.slice(0, 16)}…) no longer matches the running code.\n` +
      `\nRequired action: start a fresh benchmark run at the current HEAD:\n` +
      `  npx tsx scripts/benchmarks/competitive/run-official-control-benchmark.ts \\\n` +
      `    --model <model> --provider <provider> --invite-codes <codes> --base-url <url>\n`
    );
    process.exit(1);
  }

  console.log(
    `[RESUME] Source provenance check passed — ` +
    `${Object.keys(stored).length} tracked file(s) unchanged since run start.`
  );
}

/** H3 — Returns tracked files with uncommitted changes, excluding run artifact directories. */
function getTrackedSourceChanges(): string[] {
  try {
    const output = execSync("git diff --name-only HEAD", { encoding: "utf8" }).trim();
    return output.length > 0
      ? output.split("\n").filter(Boolean).filter((f) => !f.startsWith("benchmarks/competitive/runs/"))
      : [];
  } catch {
    return [];
  }
}

// ── Source-change check (end-of-run, uncommitted only) ────────────────────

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

// ── Auto-resume helper ─────────────────────────────────────────────────────

/**
 * Scan benchmarks/competitive/runs/ for the most recent control run that is
 * still in-progress (completed_at === null and package stage not yet passed).
 * Returns the run directory path, or null if no resumable run exists.
 *
 * This is used automatically when --run-dir is not supplied — prevents the
 * orchestrator from spawning a fresh run on every container restart.
 */
function findMostRecentIncompleteRun(): string | null {
  const runsDir = path.join(process.cwd(), "benchmarks/competitive/runs");
  if (!fs.existsSync(runsDir)) return null;

  const entries = fs.readdirSync(runsDir, { withFileTypes: true });
  const candidates: Array<{ dir: string; startedAt: string }> = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!CONTROL_RUN_ID_REGEX.test(entry.name)) continue;

    const runDir = path.join(runsDir, entry.name);
    const manifestPath = path.join(runDir, "control-run-manifest.json");
    if (!fs.existsSync(manifestPath)) continue;

    let manifest: ControlRunManifest;
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as ControlRunManifest;
    } catch {
      continue; // corrupt manifest — skip
    }

    // Skip runs that are already fully complete
    if (manifest.completed_at !== null) continue;
    // Skip runs whose package stage already passed (completed but not marked)
    if (manifest.stages?.package?.status === "passed") continue;
    // Skip runs whose collection stage hard-failed (not a transient restart)
    if (manifest.stages?.collection?.status === "failed") continue;

    candidates.push({ dir: runDir, startedAt: manifest.started_at });
  }

  if (candidates.length === 0) return null;

  // Most recent by started_at
  candidates.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return candidates[0].dir;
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

  // ── Create or resume run context ────────────────────────────────────────
  let ctx: ControlRunContext;

  // A release-authoritative benchmark must be a new run. Auto-resume remains
  // available only to non-authoritative tooling; this official command never
  // converts old canary evidence into a fresh receipt.
  const resolvedRunDir = RESUME_RUN_DIR;
  const isResumedRun = Boolean(resolvedRunDir);

  if (resolvedRunDir) {
    // Resume an existing run — load manifest to recover run ID
    const manifestPath = path.join(resolvedRunDir, "control-run-manifest.json");
    if (!fs.existsSync(manifestPath)) {
      console.error(`[ERROR] --run-dir specified but no manifest found at: ${manifestPath}`);
      process.exit(1);
    }
    const existing = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as ControlRunManifest;
    ctx = {
      runId: existing.run_id,
      runDir: resolvedRunDir,
      headSha: existing.head_sha,
      headShortSha: existing.short_head_sha,
      manifest: existing,
      manifestPath,
    };
    const resumeSource = RESUME_RUN_DIR ? "--run-dir" : "auto-detected";
    console.log(`[RESUME] Reusing run (${resumeSource}): ${ctx.runId}`);
    // Hard-stop if committed harness changes are detected since run start.
    // Must run before durability setup (lock/heartbeat) so a provenance-blocked
    // resume exits cleanly without leaving a PID lock file behind.
    checkSourceFilesOnResume(ctx);
  } else {
    ctx = createControlRunContext();
  }
  const releaseProvenance = getGitProvenance(process.cwd());
  if (releaseProvenance.dirty) throw new Error("Official receipt requires a clean source tree");

  // ── Durability setup ────────────────────────────────────────────────────
  // Must happen immediately after ctx is established so signal handlers have
  // a valid runDir before any stage spawns a child process.
  _runDir = ctx.runDir;
  _pidPath = acquireRunLock(ctx.runDir);
  _heartbeatInterval = startHeartbeat(ctx.runDir);

  // Clean up lock and heartbeat on any normal exit path
  process.on("exit", () => {
    if (_heartbeatInterval) { clearInterval(_heartbeatInterval); _heartbeatInterval = null; }
    releaseRunLock(_pidPath);
  });

  // Register signal handlers so the orchestrator checkpoints manifest and
  // removes the PID lock before the container goes dark.
  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.on("SIGINT",  () => gracefulShutdown("SIGINT"));

  // Catch unexpected crashes so the manifest always gets a death record and
  // the PID lock is released even on paths outside the main() async chain.
  // Without these handlers, a crash in an async callback (e.g. a stream event)
  // leaves the manifest stuck at the last "running" stage with no exit record.
  process.on("uncaughtException", (err) => {
    console.error("[FATAL uncaughtException]", err instanceof Error ? err.message : String(err));
    recordExitSignal("uncaughtException");
    releaseRunLock(_pidPath);
    process.exit(1);
  });
  process.on("unhandledRejection", (reason) => {
    console.error("[FATAL unhandledRejection]", reason instanceof Error ? reason.message : String(reason));
    recordExitSignal("unhandledRejection");
    releaseRunLock(_pidPath);
    process.exit(1);
  });

  // ── Fast-skip stages before --start-from ────────────────────────────────
  if (START_FROM) {
    const startIdx = STAGE_ORDER.indexOf(START_FROM as typeof STAGE_ORDER[number]);
    if (startIdx === -1) {
      console.error(`[ERROR] --start-from "${START_FROM}" is not a valid stage name`);
      process.exit(1);
    }
    const toSkip = STAGE_ORDER.slice(0, startIdx);
    if (toSkip.length > 0) {
      console.log(`[START-FROM] Skipping ${toSkip.length} pre-collection stage(s): ${toSkip.join(", ")}`);
      for (const stageName of toSkip) {
        startStage(ctx.runDir, stageName);
        completeStage(ctx.runDir, stageName, {
          status: "skipped",
          exitCode: 0,
          notes: `Skipped via --start-from ${START_FROM} (already passed in a prior run attempt)`,
        });
      }
    }
  }

  console.log(`Run ID:  ${ctx.runId}`);
  console.log(`Run dir: ${ctx.runDir}`);
  console.log(`HEAD:    ${ctx.headSha.slice(0, 16)}…\n`);

  // Helper: returns true if --start-from means this stage should be skipped
  function shouldSkipStage(stageName: string): boolean {
    if (!START_FROM) return false;
    const startIdx = STAGE_ORDER.indexOf(START_FROM as typeof STAGE_ORDER[number]);
    const stageIdx = STAGE_ORDER.indexOf(stageName as typeof STAGE_ORDER[number]);
    return stageIdx < startIdx;
  }

  // ── H3: Source drift snapshot — capture before any stage runs ────────────
  const trackedChangesAtRunStart = getTrackedSourceChanges();
  // For fresh runs: abort if tracked source files have uncommitted changes.
  // Ensures the official run is provenance-clean from the start.
  if (!resolvedRunDir && trackedChangesAtRunStart.length > 0) {
    console.error(
      `\n[BENCHMARK SOURCE DIRTY] Uncommitted changes detected in tracked source files ` +
      `before official run start:\n` +
      trackedChangesAtRunStart.map((f) => `  ${f}`).join("\n") +
      `\n\nCommit or stash these changes before running an official benchmark run.\n`,
    );
    process.exit(1);
  }

  // ── Build canonical paths for this run ───────────────────────────────────
  // Constructed here — before any stage that can invoke external judges or models —
  // so the H2 round-trip check fires before judge_smoke, calibration, and collection.
  const runPaths = makeControlRunPaths(ctx.runDir);

  // ── H2: Preflight round-trip self-test ───────────────────────────────────
  // Verifies path containment and "scores" leaf before any model or judge work.
  // This makes the judgeADir-as-scores-output mismatch impossible to survive preflight.
  assertBenchmarkRoundTripPaths(ctx.runDir, runPaths.scoresDir);
  writeBenchmarkRoundTripSentinel(ctx.runDir);
  removeBenchmarkRoundTripSentinel(ctx.runDir);
  console.log(`[H2] Round-trip path verification passed ✓`);

  // ── Stage 0: Preflight ─────────────────────────────────────────────────
  if (!shouldSkipStage("preflight")) {
    const preflightOk = await runStage(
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
  }

  // ── Stage 1: Validation ───────────────────────────────────────────────
  if (!shouldSkipStage("validation")) {
    const validationOk = await runStage(
      ctx, "validation",
      "scripts/benchmarks/competitive/validate-control-benchmark.ts",
      [],
      { critical: true }
    );
    if (!validationOk) {
      updatePublishability(ctx.runDir, false, "Validation stage failed — fixture schema errors detected");
      process.exit(1);
    }
  }

  // ── Stage 2: Judge smoke ───────────────────────────────────────────────
  if (!shouldSkipStage("judge_smoke")) {
    const judgeSmokeOk = await runStage(
      ctx, "judge_smoke",
      "scripts/benchmarks/competitive/judge-smoke-control-benchmark.ts",
      ["--run-dir", ctx.runDir],
      { critical: true }
    );
    if (!judgeSmokeOk) {
      updatePublishability(ctx.runDir, false, "Judge smoke stage failed — required judge not reachable");
      process.exit(1);
    }
  }

  // ── Stage 3: Judge A calibration — hard gate ──────────────────────────
  if (!shouldSkipStage("judge_a_calibration")) {
    const judgeACalibOk = await runStage(
      ctx, "judge_a_calibration",
      "scripts/benchmarks/competitive/calibrate-judge-a.ts",
      ["--run-dir", ctx.runDir],
      { critical: true }
    );
    if (!judgeACalibOk) {
      updatePublishability(ctx.runDir, false, "Judge A calibration failed — cannot proceed without calibrated judge");
      process.exit(1);
    }
  }

  // ── Stage 4: Judge B calibration — hard gate ──────────────────────────
  if (!shouldSkipStage("judge_b_calibration")) {
    const judgeBCalibOk = await runStage(
      ctx, "judge_b_calibration",
      "scripts/benchmarks/competitive/calibrate-judge-b.ts",
      ["--run-dir", ctx.runDir],
      { critical: true }
    );
    if (!judgeBCalibOk) {
      updatePublishability(ctx.runDir, false, "Judge B calibration failed — cannot proceed without calibrated judge");
      process.exit(1);
    }
  }

  // ── H4: Load judge identities from calibration artifacts ─────────────
  // Always attempt to load from calibration artifacts so the live-calibrated
  // model is used for scoring rather than a stale env-var default.
  //
  // Calibration directory resolution:
  //   • Normal run:         ALWAYS runPaths.calibrationDir — never overridable.
  //                         Passing --calibration-dir on a normal run is a hard
  //                         error: it could substitute stale/foreign artifacts
  //                         and violate H4 identity for the authoritative result.
  //   • --skip-collection:  --calibration-dir <path> if supplied, else
  //                         runPaths.calibrationDir (the run's own dir, which
  //                         may not exist if this is a re-scoring-only run).
  //
  // Failure semantics:
  //   • Normal run           — hard abort (process.exit(1)). Calibration is a
  //                            mandatory gate; an uncalibrated judge must never
  //                            sign an authoritative collection.
  //   • --skip-collection    — mark run non-publishable + loud warning + continue
  //                            with env-var fallback. Re-scoring can still produce
  //                            a diagnostic result, but it is clearly non-authoritative.
  //                            Pass --calibration-dir pointing to a prior calibration
  //                            run to avoid this downgrade.

  // Reject --calibration-dir on normal (authoritative) runs — it must not be
  // possible to substitute a different calibration artifact for an official run.
  if (CALIBRATION_DIR_OVERRIDE && !SKIP_COLLECTION) {
    console.error(
      `\n[ABORT] --calibration-dir is only permitted with --skip-collection. ` +
      `Normal authoritative runs must always load judge identity from their own ` +
      `calibration dir (${runPaths.calibrationDir}) to satisfy H4.`
    );
    process.exit(1);
  }

  let scoringJudgeA = process.env.JUDGE_A_MODEL ?? BENCHMARK_JUDGE_MODEL;
  let scoringJudgeB = process.env.JUDGE_B_MODEL ?? BENCHMARK_ANTHROPIC_JUDGE_MODEL;
  let semanticJudgeAuthorityMode: "calibrated" | "diagnostic_fallback" = "calibrated";
  // Under --skip-collection, accept an explicit override dir; otherwise always
  // use the run's own calibration dir (enforced above for normal runs too).
  const calibrationDirForH4 = (SKIP_COLLECTION && CALIBRATION_DIR_OVERRIDE)
    ? CALIBRATION_DIR_OVERRIDE
    : runPaths.calibrationDir;
  try {
    scoringJudgeA = loadJudgeModel(calibrationDirForH4, "a");
    scoringJudgeB = loadJudgeModel(calibrationDirForH4, "b");
    console.log(`[H4] Judge A identity: ${scoringJudgeA}`);
    console.log(`[H4] Judge B identity: ${scoringJudgeB}`);
    if (SKIP_COLLECTION && CALIBRATION_DIR_OVERRIDE) {
      console.log(`[H4] Using calibration dir override (--skip-collection): ${CALIBRATION_DIR_OVERRIDE}`);
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (SKIP_COLLECTION) {
      semanticJudgeAuthorityMode = "diagnostic_fallback";
      // Non-fatal under --skip-collection: mark non-publishable and continue
      // with the env-var fallback so re-scoring still produces a result.
      const reason =
        `H4 judge identity unavailable under --skip-collection: ${errMsg}. ` +
        `Pass --calibration-dir <path> pointing to a prior calibration run to resolve.`;
      updatePublishability(ctx.runDir, false, reason);
      console.error(
        `\n[H4 WARNING] ══════════════════════════════════════════════════════\n` +
        `  Could not load calibrated judge identity — run marked NON-PUBLISHABLE.\n` +
        `  Reason:   ${errMsg}\n` +
        `  Fallback: judgeA=${scoringJudgeA}  judgeB=${scoringJudgeB}  (env-var defaults)\n` +
        `  Fix:      re-run with --calibration-dir <path-to-prior-calibration-dir>\n` +
        `════════════════════════════════════════════════════════════════════\n`,
      );
    } else {
      // Fatal on a normal (non-skip) run — calibration is a hard gate.
      updatePublishability(
        ctx.runDir,
        false,
        `Judge identity validation failed: ${errMsg}`,
      );
      console.error(`\n[ABORT] ${errMsg}`);
      process.exit(1);
    }
  }

  // ── Determine outputs directories (canonical paths) ───────────────────
  const controlledOutputsDir = OVERRIDE_OUTPUTS_DIR
    ? OVERRIDE_OUTPUTS_DIR
    : runPaths.controlledOutputsDir;
  const rawOutputsDir = runPaths.rawOutputsDir;

  // ── Steps 10–11 (Stage canary): 9-family canary hard gate ─────────────
  // H15: full collection is unreachable before this stage passes.
  // Runs collect-control-pairs.ts --canary-only with the 9 representative
  // fixtures (one per active benchmark family, 1 rep each).  The canary
  // script calls assertCanaryReadyForFullCollection and exits non-zero on
  // any gate failure.
  const canaryOutputsDir = path.join(ctx.runDir, "canary");
  fs.mkdirSync(canaryOutputsDir, { recursive: true });

  if (!shouldSkipStage("canary") && !SKIP_COLLECTION) {
    const canaryOk = await runStage(
      ctx, "canary",
      "scripts/benchmarks/competitive/collect-control-pairs.ts",
      [
        "--fixtures", FIXTURE_SET,
        "--model", BASE_MODEL,
        "--provider", PROVIDER,
        "--output", canaryOutputsDir,
        "--invite-codes", INVITE_CODES_RAW,
        "--repetitions", "1",  // always 1 rep for canary
        "--base-url", BASE_URL,
        "--run-id", ctx.runId,
        ...(COLLECTION_CONCURRENCY ? ["--concurrency", COLLECTION_CONCURRENCY] : []),
        "--canary-only",
        "--expected-deployed-commit", releaseProvenance.head,
      ],
      { critical: true }
    );
    if (!canaryOk) {
      updatePublishability(
        ctx.runDir,
        false,
        "Canary gate failed — 9-family readiness check did not pass; full collection is blocked (H15)",
      );
      process.exit(1);
    }
  } else if (SKIP_COLLECTION) {
    // When --skip-collection is set (re-scoring only), also skip the canary
    // since there are no sessions to collect.
    startStage(ctx.runDir, "canary");
    completeStage(ctx.runDir, "canary", {
      status: "skipped",
      exitCode: 0,
      notes: "--skip-collection: canary skipped alongside collection",
    });
  }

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
    const collectionOk = await runStage(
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
        ...(COLLECTION_CONCURRENCY ? ["--concurrency", COLLECTION_CONCURRENCY] : []),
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
  // Path contract: pass --output <runDir>.
  // score-control-effectiveness.ts writes to canonical subdirs:
  //   <runDir>/claim-scores/<fixture>.json
  //   <runDir>/gate-scores/<fixture>.json
  //   <runDir>/pair-results/<fixture>.json     ← what audit scans
  //   <runDir>/control-effectiveness/control-effectiveness-summary.json
  const pairResultsDir = runPaths.pairResultsDir;

  // Mark individual sub-stages as embedded
  for (const embedded of ["claim_scoring", "gate_scoring", "semantic_judging"] as const) {
    startStage(ctx.runDir, embedded);
  }

  const scoreOk = await runStage(
    ctx, "aggregation",
    "scripts/benchmarks/competitive/score-control-effectiveness.ts",
    [
      "--pairs", controlledOutputsDir,
      "--output", ctx.runDir,   // ← root run dir, not pair-results subdir
      "--run-id", ctx.runId,
      "--judge-a", scoringJudgeA,
      "--judge-b", scoringJudgeB,
      "--judge-authority", semanticJudgeAuthorityMode,
      "--max-product-failure-rate", String(CONTROL_BENCHMARK_MAX_PRODUCT_FAILURE_RATE),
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
  const part1bOutputDir = runPaths.scoresDir;
  // H4: scoringJudgeA/scoringJudgeB are loaded from calibration artifacts above.
  await runStage(
    ctx, "final_answer_quality",
    "scripts/benchmarks/competitive/score-track1.ts",
    [
      "--inputs", controlledOutputsDir,
      "--output", part1bOutputDir,
      "--run-scope", "official_full",
      "--since", new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(), // treat files >7d old as stale
      "--judge-a", scoringJudgeA,
      "--judge-b", scoringJudgeB,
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
  const pvOutputPath = path.join(runPaths.reportsDir, "predictive-validity-results.json");
  fs.mkdirSync(path.dirname(pvOutputPath), { recursive: true });
  await runStage(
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
  // summary JSON is written to <runDir>/control-effectiveness/control-effectiveness-summary.json
  // by score-control-effectiveness.ts using canonical paths.
  const summaryPath = runPaths.controlEffectivenessSummaryPath;
  const reportOutputPath = path.join(runPaths.reportsDir, "CONTROL-EFFECTIVENESS-REPORT.md");
  const reportOk = await runStage(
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
  writeBenchmarkTimingReport(ctx, canaryOutputsDir, controlledOutputsDir);

  // ── H3: Check for source changes introduced during this run (delta only) ─
  // Only report files that appear in end-snapshot but were NOT in start-snapshot.
  const endChanges = getTrackedSourceChanges();
  const newlyIntroduced = endChanges.filter((f) => !trackedChangesAtRunStart.includes(f));
  if (newlyIntroduced.length > 0) {
    recordSourceChanges(ctx.runDir, newlyIntroduced);
    console.warn(`[WARN] ${newlyIntroduced.length} tracked source file(s) changed during run.`);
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

  await runStage(
    ctx, "audit",
    "scripts/benchmarks/competitive/audit-control-run.ts",
    ["--run-dir", ctx.runDir],
    { critical: false, allowFailure: true }
  );

  // ── Stage 17: Package ─────────────────────────────────────────────────
  await runStage(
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

  // The official receipt is the only live-evidence artifact a release gate may
  // consume. It binds the existing nine-fixture canary and its designated
  // deliverable witness to the complete, fresh benchmark run; it never creates
  // a second canary or a generic usefulness claim.
  const canaryReportPath = path.join(canaryOutputsDir, "canary-session-report.json");
  let officialReceiptPath: string | null = null;
  if (!SKIP_COLLECTION && !isResumedRun && allPassed && publishable && fs.existsSync(canaryReportPath)) {
    try {
      const canaryReport = JSON.parse(fs.readFileSync(canaryReportPath, "utf8")) as Record<string, unknown>;
      const evidence = canaryReport.official_live_evidence as Record<string, unknown> | null;
      const source = releaseProvenance;
      const receiptPayload: OfficialBenchmarkReceiptPayload = {
        schema_version: "official-benchmark-receipt/v1",
        kind: "official_control_benchmark_receipt",
        cohort: "control-v1",
        fixture_version: finalManifest.fixture_schema_version,
        evaluator_version: finalManifest.fixture_manifest_hashes.calibration,
        evidence_role: "structural_release_evidence",
        claim_scope: "structural release evidence only; not ordinary-user-quality proof",
        run_id: ctx.runId,
        started_at: finalManifest.started_at,
        completed_at: new Date().toISOString(),
        source_runtime_provenance: {
          git_head: source.head,
          git_tree: source.tree,
          source_fingerprint: source.sourceFingerprint,
          working_tree_dirty: source.dirty,
          base_url: BASE_URL.replace(/\/$/, ""),
          deployed_commit: source.head,
        },
        run_state: {
          fresh: true,
          resumed: false,
          skipped_collection: false,
          cached_artifacts: false,
          complete: true,
        },
        canary: {
          fixture_ids: Array.isArray(canaryReport.sessions)
            ? canaryReport.sessions.map((row) => String((row as Record<string, unknown>).fixture))
            : [],
          required_fixture_ids: [...OFFICIAL_CANARY_FIXTURE_IDS],
          passed: true,
          report_sha256: sha256OfficialEvidence(fs.readFileSync(canaryReportPath, "utf8")),
          release_evidence_witness: evidence?.release_evidence_witness as OfficialBenchmarkReceiptPayload["canary"]["release_evidence_witness"],
        },
        collection: {
          status: "completed",
          scoring_status: "completed",
          publishable: true,
          publishability_reason: finalManifest.publishability.reason,
        },
        cleanup: evidence?.cleanup as OfficialBenchmarkReceiptPayload["cleanup"],
      };
      const receipt = sealOfficialBenchmarkReceipt(receiptPayload);
      const assessment = assessOfficialBenchmarkReceipt({
        receipt,
        expectedSource: receiptPayload.source_runtime_provenance,
        nowMs: Date.now(),
        maxAgeMs: Number(process.env.RESONANCE_RELEASE_BENCHMARK_MAX_AGE_MS ?? 6 * 60 * 60_000),
      });
      if (!assessment.valid) throw new Error(assessment.errors.join("; "));
      officialReceiptPath = path.join(ctx.runDir, "official-benchmark-receipt.json");
      fs.writeFileSync(officialReceiptPath, `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
      finalManifest.official_receipt = {
        schema_version: receipt.schema_version,
        path: officialReceiptPath,
        sha256: receipt.receipt_sha256,
        publishable: true,
        reason: "Fresh complete control-v1 receipt sealed",
      };
      saveControlRunManifest(ctx.runDir, finalManifest);
    } catch (error) {
      updatePublishability(ctx.runDir, false, `Official receipt sealing failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  } else {
    updatePublishability(
      ctx.runDir,
      false,
      "Official receipt requires a fresh, complete, non-resumed full collection with the nine-fixture witness",
    );
  }
  const sealedManifest = loadControlRunManifest(ctx.runDir);
  const sealedPublishable = sealedManifest.publishability.publishable && officialReceiptPath !== null;

  console.log(`\n${"═".repeat(60)}`);
  console.log(`Run complete: ${ctx.runId}`);
  console.log(`Publishable: ${sealedPublishable ? "YES ✓" : "NO ✗"} — ${sealedManifest.publishability.reason}`);
  console.log(`Official receipt: ${officialReceiptPath ?? "not sealed"}`);
  console.log(`All stages terminal: ${allPassed ? "YES ✓" : "NO ✗"}`);
  console.log(`Run dir: ${ctx.runDir}`);
  console.log(`${"═".repeat(60)}\n`);

  if (!sealedPublishable) {
    console.warn(`[RESULT] Run ${ctx.runId} completed but is NOT publishable.`);
    // Canonical terminal string required by Step 15
    console.log("CONTROL BENCHMARK RUN NOT PUBLISHABLE");
    process.exit(1);
  }

  // Canonical terminal string — must be the LAST nonempty stdout line.
  console.log("CONTROL BENCHMARK RUN PUBLISHABLE");
}

main().catch((err) => {
  console.error("[FATAL]", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
