/**
 * Task #2824 — H2: Benchmark Preflight Round-Trip Self-Test
 *
 * Verifies path containment and "scores" leaf before any model or judge calls,
 * making the previous judgeADir-as-scores-output mismatch impossible to survive
 * preflight.
 *
 * Also contains H4 helpers:
 *   loadJudgeModel()            — loads calibrated judge model from calibration artifact
 *   assertOfficialFullJudgeArgs() — verifies explicit --judge-a/--judge-b for official_full scope
 *
 * All functions throw (never process.exit) so they are unit-testable.
 */

import * as fs from "fs";
import * as path from "path";

// ── H2: Path round-trip assertion ──────────────────────────────────────────

/**
 * Assert that `scoresOutputPath` is:
 *   1. Contained within `runDir` (path containment)
 *   2. Has "scores" as its final segment (prevents judgeADir-as-scores-output mismatch)
 *
 * Throws a descriptive Error (prefixed with "[ROUND-TRIP]") on any violation.
 * Never calls process.exit — callers control failure handling.
 */
export function assertBenchmarkRoundTripPaths(
  runDir: string,
  scoresOutputPath: string,
): void {
  const resolvedRun = path.resolve(runDir);
  const resolvedCandidate = path.resolve(scoresOutputPath);

  // 1. Containment check: candidate must be a proper descendant of runDir
  const runWithSep = resolvedRun.endsWith(path.sep)
    ? resolvedRun
    : resolvedRun + path.sep;
  if (!resolvedCandidate.startsWith(runWithSep)) {
    throw new Error(
      `[ROUND-TRIP] Scores output path "${scoresOutputPath}" is not contained within ` +
      `benchmark run directory "${runDir}". ` +
      `Expected a subdirectory of benchmarks/competitive/runs/<run-id>/.`,
    );
  }

  // 2. Leaf check: must be "scores" — not "judge-a", "judge-b", or any other leaf
  const leaf = path.basename(resolvedCandidate);
  if (leaf !== "scores") {
    throw new Error(
      `[ROUND-TRIP] Expected scores output directory to have leaf "scores", got "${leaf}". ` +
      `This indicates a path-wiring bug (e.g. judgeADir used as scoresDir). ` +
      `Pass runPaths.scoresDir, not runPaths.judgeADir or another subdirectory.`,
    );
  }
}

// ── H2: Sentinel write/remove helpers ──────────────────────────────────────

const SENTINEL_FILENAME = ".benchmark-roundtrip-sentinel";

/**
 * Write a sentinel file into `runDir` to verify that file I/O works correctly
 * in the run directory before any scoring or model calls begin.
 * Throws if the write fails.
 */
export function writeBenchmarkRoundTripSentinel(runDir: string): void {
  const sentinelPath = path.join(runDir, SENTINEL_FILENAME);
  fs.writeFileSync(
    sentinelPath,
    JSON.stringify({ written_at: new Date().toISOString(), purpose: "round-trip-preflight" }),
    "utf8",
  );
}

/**
 * Remove the sentinel file written by `writeBenchmarkRoundTripSentinel`.
 * Throws if the file does not exist or cannot be removed.
 */
export function removeBenchmarkRoundTripSentinel(runDir: string): void {
  const sentinelPath = path.join(runDir, SENTINEL_FILENAME);
  fs.unlinkSync(sentinelPath);
}

// ── H4: Judge identity helpers ──────────────────────────────────────────────

/**
 * Load the calibrated judge model string from the calibration artifact written
 * by calibrate-judge-a.ts or calibrate-judge-b.ts.
 *
 * Reads:
 *   <calibrationDir>/judge-a-calibration-result.json  (when judge === "a")
 *   <calibrationDir>/judge-b-calibration-result.json  (when judge === "b")
 *
 * Returns the `model` field (the exact model string that passed calibration).
 * Throws `[JUDGE IDENTITY INVALID]` when:
 *   - the artifact file does not exist
 *   - the file cannot be parsed
 *   - the `model` field is absent or empty
 *   - the calibration status is not "PASSED"
 *
 * H4 invariant — skip-collection exception
 * ─────────────────────────────────────────
 * This function is called unconditionally by the orchestrator, including when
 * --skip-collection is set (re-scoring only).  Failure semantics differ:
 *
 *   Normal run:         hard abort.  Calibration is a mandatory gate.
 *
 *   --skip-collection:  the orchestrator catches the throw, marks the run
 *                       NON-PUBLISHABLE with a clear reason, logs a loud
 *                       warning, and continues with env-var fallback values.
 *                       Pass --calibration-dir <path> to a prior calibration
 *                       run to prevent the non-publishable downgrade.
 *
 * This function always throws — it never degrades silently or falls back
 * to env vars itself.  The caller owns the failure policy.
 */
export function loadJudgeModel(
  calibrationDir: string,
  judge: "a" | "b",
): string {
  const filename = `judge-${judge}-calibration-result.json`;
  const artifactPath = path.join(calibrationDir, filename);

  if (!fs.existsSync(artifactPath)) {
    throw new Error(
      `[JUDGE IDENTITY INVALID] Calibration artifact not found: ${artifactPath}. ` +
      `Judge ${judge.toUpperCase()} calibration must pass before judge identity can be loaded.`,
    );
  }

  let result: Record<string, unknown>;
  try {
    result = JSON.parse(fs.readFileSync(artifactPath, "utf8")) as Record<string, unknown>;
  } catch (err) {
    throw new Error(
      `[JUDGE IDENTITY INVALID] Failed to parse calibration artifact ${artifactPath}: ` +
      `${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const model = result["model"];
  if (typeof model !== "string" || model.trim().length === 0) {
    throw new Error(
      `[JUDGE IDENTITY INVALID] Calibration artifact ${artifactPath} has missing or empty "model" field. ` +
      `Expected a non-empty model identifier string.`,
    );
  }

  // Require a passing calibration — reject stale or failed artifacts.
  const status = result["status"];
  if (status !== "PASSED") {
    throw new Error(
      `[JUDGE IDENTITY INVALID] Calibration artifact ${artifactPath} has status="${status}" (expected "PASSED"). ` +
      `A failed or incomplete calibration must not be used as a judge identity for an official run.`,
    );
  }

  return model.trim();
}

/**
 * Assert that explicit --judge-a and --judge-b arguments were provided for
 * official_full run scope. Throws `[TRACK1]` if either is absent.
 *
 * Exported so score-track1.ts can call it inside main() and tests can verify it.
 */
export function assertOfficialFullJudgeArgs(
  runScope: string,
  judgeAArg: string | undefined,
  judgeBArg: string | undefined,
): void {
  if (runScope !== "official_full") return;
  if (!judgeAArg || !judgeBArg) {
    throw new Error(
      `[TRACK1] official_full requires explicit --judge-a and --judge-b arguments. ` +
      `These must be loaded from the calibration artifacts via loadJudgeModel() ` +
      `before invoking the scorer.`,
    );
  }
}
