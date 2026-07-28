#!/usr/bin/env tsx
/**
 * Task #2661 — Official Control Benchmark: Static Preflight Checker
 *
 * Pure static check — zero network calls, zero running-app dependency,
 * zero invite-code values required.
 *
 * Checks performed:
 *   1.  Dev fixture count === 45
 *   2.  Held-out fixture count === 18
 *   3.  Calibration cases >= 20
 *   4.  DEV_MANIFEST_HASH, HELD_OUT_MANIFEST_HASH, CALIBRATION_MANIFEST_HASH are non-placeholder
 *   5.  All three hashes are distinct
 *   6.  makeControlRunPaths returns a valid object with >= 20 keys
 *   7.  CANONICAL_RUN_SUBDIRS.length >= 20
 *   8.  Required source files exist (fs.existsSync)
 *   9.  Required package.json scripts exist
 *  10.  Required test files exist
 *  11.  If --run-dir is provided, verify it exists and is writable
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/preflight-control-benchmark.ts \
 *     [--run-dir /path/to/run-dir]
 */

import { makeControlRunPaths, CANONICAL_RUN_SUBDIRS } from "./control-run-paths";
import {
  DEVELOPMENT_FIXTURES,
  HELD_OUT_FIXTURES,
  DEV_MANIFEST_HASH,
  HELD_OUT_MANIFEST_HASH,
} from "./control-fixtures";
import {
  CALIBRATION_CASES,
  CALIBRATION_MANIFEST_HASH,
} from "../../../server/lib/benchmark/control-judge-calibration";
import {
  EXPECTED_DEV_FIXTURE_COUNT,
  EXPECTED_HELD_OUT_FIXTURE_COUNT,
} from "./control-run-context";
import { isPlaceholderProvenance } from "./run-artifact";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

// ── CLI args ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const RUN_DIR = getArg("--run-dir");

// ── Result tracking ────────────────────────────────────────────────────────

interface CheckResult {
  check: string;
  passed: boolean;
  message: string;
}
const results: CheckResult[] = [];

function pass(check: string, message: string): void {
  results.push({ check, passed: true, message });
  console.log(`  ✓ ${check}: ${message}`);
}

function fail(check: string, message: string): void {
  results.push({ check, passed: false, message });
  console.error(`  ✗ ${check}: ${message}`);
}

function warn(check: string, message: string): void {
  results.push({ check, passed: true, message: `[WARN] ${message}` });
  console.warn(`  ⚠ ${check}: ${message}`);
}

// ── Workspace root ─────────────────────────────────────────────────────────

const _dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(_dirname, "../../..");

// ── Check functions ────────────────────────────────────────────────────────

/** 1. Dev fixture count === 45 */
function checkDevFixtureCount(): void {
  if (DEVELOPMENT_FIXTURES.length !== EXPECTED_DEV_FIXTURE_COUNT) {
    fail(
      "dev_fixture_count",
      `Dev fixture count mismatch: expected ${EXPECTED_DEV_FIXTURE_COUNT}, got ${DEVELOPMENT_FIXTURES.length}`
    );
  } else if (DEVELOPMENT_FIXTURES.length !== 45) {
    fail(
      "dev_fixture_count",
      `Dev fixture count must be exactly 45, got ${DEVELOPMENT_FIXTURES.length}`
    );
  } else {
    pass("dev_fixture_count", `${DEVELOPMENT_FIXTURES.length} dev fixtures`);
  }
}

/** 2. Held-out fixture count === 18 */
function checkHeldOutFixtureCount(): void {
  if (HELD_OUT_FIXTURES.length !== EXPECTED_HELD_OUT_FIXTURE_COUNT) {
    fail(
      "held_out_fixture_count",
      `Held-out fixture count mismatch: expected ${EXPECTED_HELD_OUT_FIXTURE_COUNT}, got ${HELD_OUT_FIXTURES.length}`
    );
  } else if (HELD_OUT_FIXTURES.length !== 18) {
    fail(
      "held_out_fixture_count",
      `Held-out fixture count must be exactly 18, got ${HELD_OUT_FIXTURES.length}`
    );
  } else {
    pass("held_out_fixture_count", `${HELD_OUT_FIXTURES.length} held-out fixtures`);
  }
}

/** 3. Calibration cases >= 20 */
function checkCalibrationCases(): void {
  if (CALIBRATION_CASES.length < 20) {
    fail(
      "calibration_cases",
      `Calibration cases count too low: need >= 20, got ${CALIBRATION_CASES.length}`
    );
  } else {
    pass("calibration_cases", `${CALIBRATION_CASES.length} calibration cases`);
  }
}

/** 4 & 5. Manifest hashes are non-placeholder and all distinct */
function checkManifestHashes(): void {
  const hashes = [
    { name: "DEV_MANIFEST_HASH", value: DEV_MANIFEST_HASH },
    { name: "HELD_OUT_MANIFEST_HASH", value: HELD_OUT_MANIFEST_HASH },
    { name: "CALIBRATION_MANIFEST_HASH", value: CALIBRATION_MANIFEST_HASH },
  ];

  let anyFailed = false;

  for (const { name, value } of hashes) {
    if (!value || value.length < 16) {
      fail("manifest_hash", `${name} is missing or too short: "${value ?? ""}"`);
      anyFailed = true;
    } else if (isPlaceholderProvenance(value)) {
      fail("manifest_hash", `${name} looks like a placeholder: "${value}"`);
      anyFailed = true;
    } else {
      pass("manifest_hash_" + name.toLowerCase(), `${name} = …${value.slice(0, 16)}`);
    }
  }

  if (!anyFailed) {
    // Check all three are distinct
    const unique = new Set(hashes.map((h) => h.value));
    if (unique.size < 3) {
      fail(
        "manifest_hashes_distinct",
        `Not all manifest hashes are distinct — possible copy-paste error`
      );
    } else {
      pass("manifest_hashes_distinct", "All three manifest hashes are distinct");
    }
  }
}

/** 6. makeControlRunPaths returns valid object with >= 20 keys */
function checkControlRunPaths(): void {
  try {
    const paths = makeControlRunPaths("/tmp/test-run");
    const keys = Object.keys(paths);
    if (keys.length < 20) {
      fail(
        "control_run_paths",
        `makeControlRunPaths returned object with only ${keys.length} keys (need >= 20)`
      );
    } else {
      pass("control_run_paths", `makeControlRunPaths returns ${keys.length}-key object`);
    }
  } catch (err) {
    fail(
      "control_run_paths",
      `makeControlRunPaths threw: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

/** 7. CANONICAL_RUN_SUBDIRS.length >= 20 */
function checkCanonicalSubdirs(): void {
  if (CANONICAL_RUN_SUBDIRS.length < 20) {
    fail(
      "canonical_run_subdirs",
      `CANONICAL_RUN_SUBDIRS has only ${CANONICAL_RUN_SUBDIRS.length} entries (need >= 20)`
    );
  } else {
    pass("canonical_run_subdirs", `${CANONICAL_RUN_SUBDIRS.length} canonical subdirectories`);
  }
}

/** 8. Required source files exist */
function checkRequiredSourceFiles(): void {
  const required = [
    "scripts/benchmarks/competitive/collect-control-pairs.ts",
    "scripts/benchmarks/competitive/run-official-control-benchmark.ts",
    "scripts/benchmarks/competitive/validate-control-benchmark.ts",
    "scripts/benchmarks/competitive/judge-smoke-control-benchmark.ts",
    "scripts/benchmarks/competitive/score-control-effectiveness.ts",
    "scripts/benchmarks/competitive/package-control-run.ts",
    "scripts/benchmarks/competitive/audit-control-run.ts",
    "scripts/benchmarks/competitive/control-run-paths.ts",
  ];

  const optional = [
    "scripts/benchmarks/competitive/calibrate-judge-a.ts",
    "scripts/benchmarks/competitive/calibrate-judge-b.ts",
    "scripts/benchmarks/competitive/judge-reconciliation.ts",
    "scripts/benchmarks/competitive/operational-preflight-control-benchmark.ts",
  ];

  for (const rel of required) {
    const abs = path.join(WORKSPACE_ROOT, rel);
    if (fs.existsSync(abs)) {
      pass("source_file", `${rel} exists`);
    } else {
      fail("source_file", `MISSING required file: ${rel}`);
    }
  }

  for (const rel of optional) {
    const abs = path.join(WORKSPACE_ROOT, rel);
    if (fs.existsSync(abs)) {
      pass("source_file_optional", `${rel} exists`);
    } else {
      warn("source_file_optional", `Optional file not yet present: ${rel}`);
    }
  }
}

/** 9. Required package.json scripts exist */
function checkPackageJsonScripts(): void {
  const pkgPath = path.join(WORKSPACE_ROOT, "package.json");
  let scripts: Record<string, string> = {};
  try {
    const raw = fs.readFileSync(pkgPath, "utf8");
    scripts = (JSON.parse(raw) as { scripts?: Record<string, string> }).scripts ?? {};
  } catch (err) {
    fail(
      "package_scripts",
      `Could not read package.json: ${err instanceof Error ? err.message : String(err)}`
    );
    return;
  }

  const required = [
    "benchmark:control:validate",
    "benchmark:control:preflight",
    "benchmark:control:official",
  ];

  const optional = [
    "benchmark:control:operational-preflight",
    "benchmark:control:calibrate:judge-a",
    "benchmark:control:calibrate:judge-b",
  ];

  for (const script of required) {
    if (scripts[script]) {
      pass("package_script", `npm script "${script}" exists`);
    } else {
      fail("package_script", `MISSING required npm script: "${script}"`);
    }
  }

  for (const script of optional) {
    if (scripts[script]) {
      pass("package_script_optional", `npm script "${script}" exists`);
    } else {
      warn("package_script_optional", `Optional npm script not yet present: "${script}"`);
    }
  }
}

/** 10. Required test files exist */
function checkTestFiles(): void {
  const required = [
    "tests/unit/benchmark/control-run-context.test.ts",
    "tests/unit/benchmark/run-artifact.test.ts",
    "tests/unit/benchmark/orchestrator.test.ts",
  ];

  for (const rel of required) {
    const abs = path.join(WORKSPACE_ROOT, rel);
    if (fs.existsSync(abs)) {
      pass("test_file", `${rel} exists`);
    } else {
      fail("test_file", `MISSING required test file: ${rel}`);
    }
  }
}

/** 11. If --run-dir provided, verify it exists and is writable */
function checkRunDir(): void {
  if (!RUN_DIR) {
    warn("run_dir", "No --run-dir provided — directory writability check skipped");
    return;
  }
  try {
    if (!fs.existsSync(RUN_DIR)) {
      fail("run_dir", `Run directory does not exist: ${RUN_DIR}`);
      return;
    }
    const probe = path.join(RUN_DIR, ".preflight-probe");
    fs.writeFileSync(probe, "ok");
    fs.unlinkSync(probe);
    pass("run_dir", `${RUN_DIR} exists and is writable`);
  } catch (err) {
    fail("run_dir", `Run directory not writable: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

function main(): void {
  console.log("\n══ Official Control Benchmark — Static Preflight Check ══\n");

  checkDevFixtureCount();
  checkHeldOutFixtureCount();
  checkCalibrationCases();
  checkManifestHashes();
  checkControlRunPaths();
  checkCanonicalSubdirs();
  checkRequiredSourceFiles();
  checkPackageJsonScripts();
  checkTestFiles();
  checkRunDir();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log(`\n══ Static preflight complete: ${passed} passed, ${failed} failed ══\n`);

  if (failed > 0) {
    console.log("CONTROL BENCHMARK PREFLIGHT FAILED");
    process.exit(1);
  }

  console.log("CONTROL BENCHMARK PREFLIGHT PASSED");
}

main();
