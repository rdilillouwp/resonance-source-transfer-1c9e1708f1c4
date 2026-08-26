/**
 * Task #2653 — Official Control Benchmark: Run Context Manager
 *
 * Owns the lifecycle of one official control benchmark run:
 *   - Generates a unique run ID tied to the git HEAD SHA
 *   - Creates the canonical run directory structure
 *   - Writes and updates the run manifest
 *   - Provides startStage() / completeStage() for stage tracking
 *
 * Run ID format: control-YYYYMMDDTHHMMSSZ-<8-char-sha>
 * Validated by: /^control-\d{8}T\d{6}Z-[0-9a-f]{8}$/
 *
 * Key design rule: generateRunId() already exists in benchmark-utils.ts but
 * produces a different format. This file provides createControlRunId() which
 * uses the git HEAD short SHA (not random bytes) and the "control-" prefix.
 */

import * as fs from "fs";
import * as path from "path";
import { execSync } from "child_process";
import { createHash } from "crypto";
import { atomicWriteJson } from "./benchmark-utils";
import {
  DEVELOPMENT_FIXTURES,
  HELD_OUT_FIXTURES,
  DEV_MANIFEST_HASH,
  HELD_OUT_MANIFEST_HASH,
  FIXTURE_SCHEMA_VERSION,
} from "./control-fixtures";
import {
  CALIBRATION_MANIFEST_HASH,
} from "../../../server/lib/benchmark/control-judge-calibration";
import { makeControlRunPaths, CANONICAL_RUN_SUBDIRS } from "./control-run-paths";

// ── Constants ──────────────────────────────────────────────────────────────

export const CONTROL_RUN_MANIFEST_SCHEMA_VERSION = "1.0.0";
const MANIFEST_FILE = "control-run-manifest.json";
const BENCHMARK_RUNS_DIR = "benchmarks/competitive/runs";

/** Regex that every control run ID must satisfy. */
export const CONTROL_RUN_ID_REGEX = /^control-\d{8}T\d{6}Z-[0-9a-f]{8}$/;

// ── Types ──────────────────────────────────────────────────────────────────

export type StageStatus =
  | "pending"
  | "running"
  | "passed"
  | "failed"
  | "skipped"
  | "unavailable";

export interface StageRecord {
  name: string;
  status: StageStatus;
  startedAt: string | null;
  completedAt: string | null;
  exitCode: number | null;
  notes: string | null;
}

export interface ControlRunManifest {
  schema_version: string;
  run_id: string;
  /** Full 40-char git HEAD SHA at run start. */
  head_sha: string;
  /** 8-char short SHA (part of the run ID). */
  short_head_sha: string;
  branch: string;
  run_dir: string;
  started_at: string;
  completed_at: string | null;
  /** Fixture schema version compiled into this run. */
  fixture_schema_version: string;
  fixture_manifest_hashes: {
    dev: string;
    held_out: string;
    calibration: string;
  };
  /** SHA-256 hashes of key benchmark source files at run start.
   *  Any change mid-run invalidates publishability. */
  tracked_source_file_hashes_at_start: Record<string, string>;
  source_tree_clean_at_start: boolean;
  source_files_changed_during_run: string[];
  configured_base_models: string[];
  configured_judges: string[];
  /** Judge A model identity, if known at run start. */
  judge_a: string | null;
  /** Judge B model identity, if known at run start. */
  judge_b: string | null;
  stages: Record<string, StageRecord>;
  publishability: {
    publishable: boolean;
    reason: string;
  };
  /** Versioned receipt is written only for a complete fresh official run. */
  official_receipt?: {
    schema_version: string;
    path: string;
    sha256: string;
    publishable: boolean;
    reason: string;
  };
  /**
   * ISO timestamp of the most recent orchestrator heartbeat.
   * Written every 30 s. Absent on runs that pre-date this field.
   * A run whose last_heartbeat_at is >60 s in the past with completed_at===null
   * is definitively killed/stuck, not merely slow.
   */
  last_heartbeat_at?: string | null;
  /**
   * OS signal that terminated the orchestrator prematurely, if any.
   * Set by the SIGTERM/SIGINT handler before exit. Null on clean completion.
   */
  exit_signal?: string | null;
  /**
   * ISO timestamp when the orchestrator received the termination signal.
   * Null on clean completion.
   */
  exited_at?: string | null;
}

export interface ControlRunContext {
  runId: string;
  runDir: string;
  headSha: string;
  headShortSha: string;
  manifest: ControlRunManifest;
  manifestPath: string;
}

// ── Run ID ─────────────────────────────────────────────────────────────────

/**
 * Creates a control benchmark run ID in the format:
 *   control-YYYYMMDDTHHMMSSZ-<8-char-sha>
 *
 * Uses the git HEAD short SHA (not random bytes) so the run ID is tied
 * to the exact source code state.
 *
 * @param headShortSha - The 8-character git HEAD short SHA
 * @param now - The run start timestamp
 */
export function createControlRunId(headShortSha: string, now: Date): string {
  // Build compact ISO timestamp: YYYYMMDDTHHMMSSZ
  const iso = now.toISOString(); // e.g. 2026-07-28T14:30:00.000Z
  const compact = iso
    .replace(/[-:]/g, "")      // remove dashes and colons
    .replace(/\.\d{3}Z$/, "Z") // remove milliseconds, keep trailing Z
    .slice(0, 16);             // YYYYMMDDTHHMMSSZ (16 chars)

  const sha = headShortSha.slice(0, 8).toLowerCase();
  const runId = `control-${compact}-${sha}`;

  if (!CONTROL_RUN_ID_REGEX.test(runId)) {
    throw new Error(
      `Generated run ID does not match expected format. ` +
      `Got: "${runId}", expected /^control-\\d{8}T\\d{6}Z-[0-9a-f]{8}$/`
    );
  }
  return runId;
}

export function validateControlRunId(runId: string): boolean {
  return CONTROL_RUN_ID_REGEX.test(runId);
}

// ── Git helpers ────────────────────────────────────────────────────────────

interface GitInfo {
  sha: string;
  shortSha: string;
  branch: string;
  isClean: boolean;
}

function getGitInfo(): GitInfo {
  try {
    const sha = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
    const shortSha = execSync("git rev-parse --short=8 HEAD", { encoding: "utf8" }).trim();
    const branch = execSync("git rev-parse --abbrev-ref HEAD", { encoding: "utf8" }).trim();
    const statusOutput = execSync("git status --porcelain", { encoding: "utf8" }).trim();
    return { sha, shortSha, branch, isClean: statusOutput.length === 0 };
  } catch (err) {
    throw new Error(
      `Failed to read git state: ${err instanceof Error ? err.message : String(err)}. ` +
      `Ensure this is a git repository with a committed HEAD.`
    );
  }
}

// ── Stage names (canonical 19-stage order) ─────────────────────────────────

export const CONTROL_STAGE_NAMES = [
  "preflight",
  "validation",
  "judge_smoke",
  "judge_a_calibration",
  "judge_b_calibration",
  "canary",
  "collection",
  "provenance_validation",
  "claim_scoring",
  "gate_scoring",
  "semantic_judging",
  "aggregation",
  "final_answer_quality",
  "field_comparison",
  "predictive_validity",
  "part1b",
  "report",
  "audit",
  "package",
] as const;

export type ControlStageName = typeof CONTROL_STAGE_NAMES[number];

function createInitialStages(): Record<string, StageRecord> {
  const stages: Record<string, StageRecord> = {};
  for (const name of CONTROL_STAGE_NAMES) {
    stages[name] = {
      name,
      status: "pending",
      startedAt: null,
      completedAt: null,
      exitCode: null,
      notes: null,
    };
  }
  return stages;
}

// ── Directory structure ─────────────────────────────────────────────────────

// Subdirectory list is now owned by control-run-paths.ts (CANONICAL_RUN_SUBDIRS).
// This reference is kept for clarity — do not add directories here.

// ── Context creation ────────────────────────────────────────────────────────

/**
 * Creates a new control run context:
 * 1. Reads git HEAD state
 * 2. Generates a run ID
 * 3. Creates the run directory tree under benchmarks/competitive/runs/<run-id>/
 * 4. Writes the initial manifest
 *
 * @param repositoryRoot - Absolute path to the repository root (default: cwd)
 */
export function createControlRunContext(
  repositoryRoot: string = process.cwd()
): ControlRunContext {
  const git = getGitInfo();
  const now = new Date();
  const runId = createControlRunId(git.shortSha, now);
  const runDir = path.resolve(repositoryRoot, BENCHMARK_RUNS_DIR, runId);

  // Create all subdirectories using the canonical path factory
  const runPaths = makeControlRunPaths(runDir);
  fs.mkdirSync(runDir, { recursive: true });
  for (const subdir of CANONICAL_RUN_SUBDIRS) {
    fs.mkdirSync(path.join(runDir, subdir), { recursive: true });
  }

  // Hash key benchmark source files at run start so any change can be detected
  // Historical run manifests remain readable, but any new source snapshot must
  // fingerprint the unified external product benchmark rather than retired
  // collectors. This module is historical-read-only and is not an execution
  // entry point.
  const trackedSourceFiles = [
    "scripts/benchmarks/unified/run.ts",
    "scripts/benchmarks/unified/runtime-client.ts",
    "scripts/benchmarks/unified/server-lifecycle.ts",
    "scripts/benchmarks/unified/fixtures.ts",
    "scripts/benchmarks/unified/historical-fixtures.ts",
    "scripts/benchmarks/unified/judges.ts",
    "scripts/benchmarks/unified/judge-cascade.ts",
    "scripts/benchmarks/unified/rubric.ts",
    "scripts/benchmarks/unified/report.ts",
    "scripts/benchmarks/unified/types.ts",
    "scripts/benchmarks/unified/benchmark-config.ts",
  ];

  const tracked_source_file_hashes_at_start: Record<string, string> = {};
  for (const relPath of trackedSourceFiles) {
    const full = path.resolve(repositoryRoot, relPath);
    try {
      const content = fs.readFileSync(full);
      tracked_source_file_hashes_at_start[relPath] =
        createHash("sha256").update(content).digest("hex");
    } catch {
      // File may not exist yet (e.g. new modules under active development)
      tracked_source_file_hashes_at_start[relPath] = "unavailable";
    }
  }

  const manifest: ControlRunManifest = {
    schema_version: CONTROL_RUN_MANIFEST_SCHEMA_VERSION,
    run_id: runId,
    head_sha: git.sha,
    short_head_sha: git.shortSha,
    branch: git.branch,
    run_dir: runDir,
    started_at: now.toISOString(),
    completed_at: null,
    fixture_schema_version: FIXTURE_SCHEMA_VERSION,
    fixture_manifest_hashes: {
      dev: DEV_MANIFEST_HASH,
      held_out: HELD_OUT_MANIFEST_HASH,
      calibration: CALIBRATION_MANIFEST_HASH,
    },
    tracked_source_file_hashes_at_start,
    source_tree_clean_at_start: git.isClean,
    source_files_changed_during_run: [],
    configured_base_models: [],
    configured_judges: [],
    judge_a: null,
    judge_b: null,
    stages: createInitialStages(),
    publishability: {
      publishable: false,
      reason: "Run not yet complete",
    },
  };
  // Expose runPaths for callers that build paths off the run dir
  void runPaths; // silence unused-variable lint

  const manifestPath = path.join(runDir, MANIFEST_FILE);
  atomicWriteJson(manifestPath, manifest);

  return {
    runId,
    runDir,
    headSha: git.sha,
    headShortSha: git.shortSha,
    manifest,
    manifestPath,
  };
}

// ── Manifest I/O ────────────────────────────────────────────────────────────

export function loadControlRunManifest(runDir: string): ControlRunManifest {
  const manifestPath = path.join(runDir, MANIFEST_FILE);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Control run manifest not found: ${manifestPath}`);
  }
  try {
    return JSON.parse(fs.readFileSync(manifestPath, "utf8")) as ControlRunManifest;
  } catch (err) {
    throw new Error(
      `Failed to parse control run manifest at ${manifestPath}: ` +
      `${err instanceof Error ? err.message : String(err)}`
    );
  }
}

export function saveControlRunManifest(
  runDir: string,
  manifest: ControlRunManifest
): void {
  const manifestPath = path.join(runDir, MANIFEST_FILE);
  atomicWriteJson(manifestPath, manifest);
}

// ── Stage tracking ──────────────────────────────────────────────────────────

/** Mark a stage as running. Loads current manifest, updates, and saves. */
export function startStage(runDir: string, stageName: string): ControlRunManifest {
  const manifest = loadControlRunManifest(runDir);
  const stage = manifest.stages[stageName];
  if (!stage) {
    throw new Error(`Unknown stage: "${stageName}". Valid stages: ${Object.keys(manifest.stages).join(", ")}`);
  }
  stage.status = "running";
  stage.startedAt = new Date().toISOString();
  saveControlRunManifest(runDir, manifest);
  return manifest;
}

/** Mark a stage as complete with a final status. Loads, updates, saves. */
export function completeStage(
  runDir: string,
  stageName: string,
  result: {
    status: Exclude<StageStatus, "pending" | "running">;
    exitCode?: number;
    notes?: string;
  }
): ControlRunManifest {
  const manifest = loadControlRunManifest(runDir);
  const stage = manifest.stages[stageName];
  if (!stage) {
    throw new Error(`Unknown stage: "${stageName}"`);
  }
  stage.status = result.status;
  stage.completedAt = new Date().toISOString();
  stage.exitCode = result.exitCode ?? null;
  stage.notes = result.notes ?? null;
  saveControlRunManifest(runDir, manifest);
  return manifest;
}

// ── Publishability ──────────────────────────────────────────────────────────

/**
 * Updates the publishability assessment in the manifest.
 * Called by the orchestrator after each stage that affects publishability.
 */
export function updatePublishability(
  runDir: string,
  publishable: boolean,
  reason: string
): ControlRunManifest {
  const manifest = loadControlRunManifest(runDir);
  manifest.publishability = { publishable, reason };
  saveControlRunManifest(runDir, manifest);
  return manifest;
}

// ── Source tree change tracking ─────────────────────────────────────────────

/**
 * Records tracked source files that changed during the run.
 * A run with changed tracked source files is never publishable.
 */
export function recordSourceChanges(
  runDir: string,
  changedFiles: string[]
): ControlRunManifest {
  const manifest = loadControlRunManifest(runDir);
  manifest.source_files_changed_during_run = changedFiles;
  if (changedFiles.length > 0) {
    manifest.publishability = {
      publishable: false,
      reason: `Tracked source files changed during run: ${changedFiles.join(", ")}`,
    };
  }
  saveControlRunManifest(runDir, manifest);
  return manifest;
}

// ── Fixture counts (for preflight use) ─────────────────────────────────────

export const EXPECTED_DEV_FIXTURE_COUNT = DEVELOPMENT_FIXTURES.length;
export const EXPECTED_HELD_OUT_FIXTURE_COUNT = HELD_OUT_FIXTURES.length;
export const EXPECTED_TOTAL_FIXTURE_COUNT =
  EXPECTED_DEV_FIXTURE_COUNT + EXPECTED_HELD_OUT_FIXTURE_COUNT;
