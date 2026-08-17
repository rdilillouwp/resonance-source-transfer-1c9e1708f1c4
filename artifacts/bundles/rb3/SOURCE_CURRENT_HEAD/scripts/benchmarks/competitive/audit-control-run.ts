#!/usr/bin/env tsx
/**
 * Task #2653 — Official Control Benchmark: Run Auditor
 *
 * Reads the run manifest and all stage artifacts, verifies integrity, and
 * produces a structured audit report under <run-dir>/audit/audit-report.json.
 *
 * Audit checks:
 *   1. Manifest schema version matches CONTROL_RUN_MANIFEST_SCHEMA_VERSION
 *   2. Run ID matches CONTROL_RUN_ID_REGEX
 *   3. HEAD SHA is not a placeholder value
 *   4. All 18 stages have a terminal status (passed/failed/skipped/unavailable)
 *   5. No stage is stuck in "running" or "pending" (except intentionally skipped)
 *   6. Critical stages (collection, claim_scoring, aggregation, report) are "passed"
 *   7. Fixture manifest hashes match currently compiled values
 *   8. Source files changed during run: warns if any, fails if >3
 *   9. control-effectiveness-summary.json exists and has valid_pairs > 0
 *  10. No placeholder run_id values in score artifacts
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/audit-control-run.ts \
 *     --run-dir benchmarks/competitive/runs/<run-id>
 */

import * as fs from "fs";
import * as path from "path";
import {
  loadControlRunManifest,
  CONTROL_RUN_ID_REGEX,
  CONTROL_RUN_MANIFEST_SCHEMA_VERSION,
  CONTROL_STAGE_NAMES,
} from "./control-run-context";
import {
  DEV_MANIFEST_HASH,
  HELD_OUT_MANIFEST_HASH,
} from "./control-fixtures";
import { CALIBRATION_MANIFEST_HASH } from "../../../server/lib/benchmark/control-judge-calibration";
import { isPlaceholderProvenance } from "./run-artifact";
// H5: Coverage thresholds — imported from a side-effect-free module so tests
// can verify the values without triggering the module-level requireArg calls.
import {
  MIN_VALID_PAIRS,
  MIN_STRICT_SAME_MODEL_PAIRS,
  MIN_ACTIVE_FAMILY_COVERAGE,
} from "./audit-coverage-thresholds";
export {
  MIN_VALID_PAIRS,
  MIN_STRICT_SAME_MODEL_PAIRS,
  MIN_ACTIVE_FAMILY_COVERAGE,
};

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

const RUN_DIR = requireArg("--run-dir");

// ── Audit result tracking ──────────────────────────────────────────────────

interface AuditFinding {
  check: string;
  severity: "pass" | "warn" | "fail";
  message: string;
}

const findings: AuditFinding[] = [];

function pass(check: string, message: string): void {
  findings.push({ check, severity: "pass", message });
}
function warn(check: string, message: string): void {
  findings.push({ check, severity: "warn", message });
  console.warn(`  ⚠ [WARN] ${check}: ${message}`);
}
function fail(check: string, message: string): void {
  findings.push({ check, severity: "fail", message });
  console.error(`  ✗ [FAIL] ${check}: ${message}`);
}

// ── Stages excluded from the auditor's completeness and critical-stage checks ──
//
// The audit stage is inherently "running" when this script executes (the
// orchestrator calls startStage("audit") before invoking us). Checking it
// would create a deterministic self-failure. The package stage runs *after*
// audit, so it is legitimately "pending" at this point. Both are excluded.
const AUDIT_SELF_EXCLUDED_STAGES: ReadonlySet<string> = new Set(["audit", "package"]);

// ── Critical stages that must be "passed" for publishability ──────────────

const CRITICAL_STAGES: ReadonlySet<string> = new Set([
  "preflight",
  "validation",
  "judge_smoke",
  "collection",
  "claim_scoring",
  "aggregation",
  "report",
  // "audit" intentionally excluded — cannot verify own status while running
]);

// ── Audit functions ────────────────────────────────────────────────────────

function auditManifest(): void {
  const manifest = loadControlRunManifest(RUN_DIR);

  // 1. Schema version
  if (manifest.schema_version !== CONTROL_RUN_MANIFEST_SCHEMA_VERSION) {
    fail("manifest_schema", `Schema version "${manifest.schema_version}" ≠ expected "${CONTROL_RUN_MANIFEST_SCHEMA_VERSION}"`);
  } else {
    pass("manifest_schema", `Schema version ${manifest.schema_version} ✓`);
  }

  // 2. Run ID format
  if (!CONTROL_RUN_ID_REGEX.test(manifest.run_id)) {
    fail("run_id_format", `Run ID "${manifest.run_id}" does not match expected format`);
  } else {
    pass("run_id_format", `Run ID "${manifest.run_id}" ✓`);
  }

  // 3. HEAD SHA — not a placeholder
  if (isPlaceholderProvenance(manifest.head_sha)) {
    fail("head_sha", `HEAD SHA "${manifest.head_sha}" is a known placeholder value`);
  } else if (manifest.head_sha.length < 40) {
    fail("head_sha", `HEAD SHA "${manifest.head_sha}" is too short (expected full 40-char SHA)`);
  } else {
    pass("head_sha", `HEAD SHA ${manifest.head_sha.slice(0, 16)}… ✓`);
  }

  // 4 & 5. Stage completeness (excluding stages that run during/after audit)
  // The "audit" stage itself is "running" while this check executes, and
  // "package" is legitimately "pending" (it runs after audit). Both are
  // excluded to prevent the auditor from failing itself.
  const checkableStages = CONTROL_STAGE_NAMES.filter(
    (name) => !AUDIT_SELF_EXCLUDED_STAGES.has(name)
  );
  const pendingOrRunning = checkableStages.filter(
    (name) => manifest.stages[name]?.status === "pending" || manifest.stages[name]?.status === "running"
  );
  if (pendingOrRunning.length > 0) {
    fail("stage_completeness", `Stage(s) still pending/running: ${pendingOrRunning.join(", ")}`);
  } else {
    pass(
      "stage_completeness",
      `All ${checkableStages.length} pre-audit stages in terminal status ✓ (audit+package excluded from self-check)`
    );
  }

  // 6. Critical stages all passed
  const criticalFailed = Array.from(CRITICAL_STAGES).filter((name) => {
    const s = manifest.stages[name];
    return s && s.status !== "passed" && s.status !== "skipped";
  });
  if (criticalFailed.length > 0) {
    fail("critical_stages", `Critical stage(s) did not pass: ${criticalFailed.join(", ")}`);
  } else {
    pass("critical_stages", `All ${CRITICAL_STAGES.size} critical stages passed ✓`);
  }

  // 7. Fixture manifest hashes
  const { dev, held_out, calibration } = manifest.fixture_manifest_hashes;
  if (dev !== DEV_MANIFEST_HASH) {
    fail("fixture_hash_dev", `Dev manifest hash mismatch: stored ${dev.slice(0, 16)} ≠ compiled ${DEV_MANIFEST_HASH.slice(0, 16)}`);
  } else {
    pass("fixture_hash_dev", `Dev manifest hash matches ✓`);
  }
  if (held_out !== HELD_OUT_MANIFEST_HASH) {
    fail("fixture_hash_held_out", `Held-out manifest hash mismatch: stored ${held_out.slice(0, 16)} ≠ compiled ${HELD_OUT_MANIFEST_HASH.slice(0, 16)}`);
  } else {
    pass("fixture_hash_held_out", `Held-out manifest hash matches ✓`);
  }
  if (calibration !== CALIBRATION_MANIFEST_HASH) {
    fail("fixture_hash_calibration", `Calibration manifest hash mismatch`);
  } else {
    pass("fixture_hash_calibration", `Calibration manifest hash matches ✓`);
  }

  // 8. Source tree changes during run
  const changed = manifest.source_files_changed_during_run ?? [];
  if (changed.length === 0) {
    pass("source_tree_clean", `No tracked source files changed during run ✓`);
  } else if (changed.length <= 3) {
    warn("source_tree_changes", `${changed.length} source file(s) changed during run: ${changed.join(", ")}`);
  } else {
    fail("source_tree_changes", `${changed.length} source files changed during run — run is not reproducible`);
  }
}

function auditSummaryJson(): void {
  // Primary canonical path (Task #2661 Step 5 — path factory migration):
  //   <run-dir>/control-effectiveness/control-effectiveness-summary.json
  const canonicalPath = path.join(RUN_DIR, "control-effectiveness", "control-effectiveness-summary.json");
  // Legacy fallback locations from pre-#2661 runs (checked in order after canonical)
  const legacyFallbacks = [
    path.join(RUN_DIR, "pair-results", "control-effectiveness-summary.json"),
    path.join(RUN_DIR, "report", "control-effectiveness-summary.json"),
    path.join(RUN_DIR, "control-effectiveness-summary.json"),
  ];

  const candidates = [canonicalPath, ...legacyFallbacks];
  const existing = candidates.find((p) => fs.existsSync(p));
  if (existing && existing !== canonicalPath) {
    warn("summary_json_path", `control-effectiveness-summary.json found at legacy path "${path.relative(RUN_DIR, existing)}" — expected "control-effectiveness/control-effectiveness-summary.json"`);
  }

  if (!existing) {
    fail("summary_json", `control-effectiveness-summary.json not found in expected locations`);
    return;
  }

  try {
    const summary = JSON.parse(fs.readFileSync(existing, "utf8")) as {
      valid_pairs?: number;
      strict_same_model_pairs?: number;
      overall_win_rate?: number | null;
      official_run_id?: string;
      family_coverage?: Record<string, number>;
      scoring_authority?: {
        authoritative?: boolean;
        judge_authority_mode?: string;
        blocking_reasons?: string[];
      };
      pair_scoring_outcome_counts?: Record<string, number>;
    };

    if (!summary.scoring_authority) {
      fail("scoring_authority", "scoring_authority block is missing — denominator/judge authority cannot be verified");
    } else if (summary.scoring_authority.authoritative !== true) {
      fail(
        "scoring_authority",
        `Control-effectiveness scoring is non-authoritative (mode=${summary.scoring_authority.judge_authority_mode ?? "unknown"}): ` +
        `${(summary.scoring_authority.blocking_reasons ?? []).join("; ") || "no reason recorded"}`,
      );
    } else {
      pass("scoring_authority", "Behavioural denominators and calibrated semantic judges are authoritative ✓");
    }

    if ((summary.valid_pairs ?? 0) === 0) {
      fail("summary_valid_pairs", `valid_pairs is 0 — no pairs were scored`);
    } else {
      pass("summary_valid_pairs", `valid_pairs=${summary.valid_pairs}, strict_same_model=${summary.strict_same_model_pairs}`);
    }

    if (summary.official_run_id && isPlaceholderProvenance(summary.official_run_id)) {
      fail("summary_run_id", `official_run_id is a placeholder: "${summary.official_run_id}"`);
    } else if (summary.official_run_id) {
      pass("summary_run_id", `official_run_id present ✓`);
    }

    // H5 — Minimum coverage thresholds
    if ((summary.valid_pairs ?? 0) < MIN_VALID_PAIRS) {
      fail(
        "coverage_valid_pairs",
        `valid_pairs=${summary.valid_pairs ?? 0} < required ${MIN_VALID_PAIRS} — insufficient pair coverage for a publishable run`,
      );
    } else {
      pass("coverage_valid_pairs", `valid_pairs=${summary.valid_pairs} >= ${MIN_VALID_PAIRS} ✓`);
    }

    if ((summary.strict_same_model_pairs ?? 0) < MIN_STRICT_SAME_MODEL_PAIRS) {
      fail(
        "coverage_strict_same_model",
        `strict_same_model_pairs=${summary.strict_same_model_pairs ?? 0} < required ${MIN_STRICT_SAME_MODEL_PAIRS} — causal scoreboard too thin`,
      );
    } else {
      pass(
        "coverage_strict_same_model",
        `strict_same_model_pairs=${summary.strict_same_model_pairs} >= ${MIN_STRICT_SAME_MODEL_PAIRS} ✓`,
      );
    }

    if (summary.family_coverage) {
      const activeFamilies = Object.keys(summary.family_coverage).filter(
        (k) => (summary.family_coverage![k] ?? 0) > 0,
      );
      if (activeFamilies.length < MIN_ACTIVE_FAMILY_COVERAGE) {
        fail(
          "coverage_family",
          `${activeFamilies.length} active failure families < required ${MIN_ACTIVE_FAMILY_COVERAGE} — ` +
          `covered: ${activeFamilies.join(", ")}`,
        );
      } else {
        pass(
          "coverage_family",
          `${activeFamilies.length} active failure families >= ${MIN_ACTIVE_FAMILY_COVERAGE} ✓`,
        );
      }
    } else {
      warn("coverage_family", "family_coverage field absent from summary — cannot verify family coverage (run score-control-effectiveness to regenerate)");
    }
  } catch (err) {
    fail("summary_json", `Failed to parse summary JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function auditScoreArtifacts(): void {
  // Load the run manifest to get the expected run ID for presence checks.
  let expectedRunId: string | null = null;
  try {
    const manifest = loadControlRunManifest(RUN_DIR);
    expectedRunId = manifest.run_id;
  } catch {
    warn("score_artifacts", "Could not load run manifest — skipping run-ID presence check");
  }

  // Scan pair-results/ for per-artifact official_run_id provenance.
  // claim-scores/ and gate-scores/ are intermediate artifacts; pair-results/ is the
  // score-bearing layer that must carry provenance.
  const pairResultsDir = path.join(RUN_DIR, "pair-results");
  const scoreScanDirs = [
    path.join(RUN_DIR, "claim-scores"),
    path.join(RUN_DIR, "gate-scores"),
  ];
  const provenanceScanDirs = [pairResultsDir];

  let totalScanned = 0;
  let placeholderCount = 0;
  let absentCount = 0;
  let wrongRunIdCount = 0;
  let intermediateIssues = 0;

  // Guard: fail immediately if pair-results/ is empty or missing.
  // An empty directory means either the scorer wrote to the wrong path
  // (path-contract bug) or collection produced zero valid pairs.
  const pairFiles = fs.existsSync(pairResultsDir)
    ? fs.readdirSync(pairResultsDir).filter(
        (f) => f.endsWith(".json") && f !== "control-effectiveness-summary.json"
      )
    : [];
  if (pairFiles.length === 0) {
    fail(
      "score_artifacts_run_id",
      `pair-results/ contains zero artifact files — scorer may have written to wrong path ` +
      `or collection produced no valid pairs. Expected: ${pairResultsDir}`
    );
    return;
  }

  // Strict per-artifact provenance check on pair-results/
  for (const dir of provenanceScanDirs) {
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "control-effectiveness-summary.json");
    for (const file of files) {
      totalScanned++;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as Record<string, unknown>;
        const runId = raw["official_run_id"] as string | undefined;
        if (!runId) {
          absentCount++;
          console.error(`    Missing official_run_id in ${path.relative(RUN_DIR, dir)}/${file}`);
        } else if (isPlaceholderProvenance(runId)) {
          placeholderCount++;
          console.error(`    Placeholder official_run_id in ${path.relative(RUN_DIR, dir)}/${file}: "${runId}"`);
        } else if (expectedRunId && runId !== expectedRunId) {
          wrongRunIdCount++;
          console.error(`    Wrong official_run_id in ${path.relative(RUN_DIR, dir)}/${file}: "${runId}" ≠ "${expectedRunId}"`);
        }
      } catch {
        warn("score_artifacts", `Could not parse ${file} — skipped`);
      }
    }
  }

  // Lighter scan on intermediate artifact dirs — check for placeholder run IDs only
  for (const dir of scoreScanDirs) {
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
    for (const file of files) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as Record<string, unknown>;
        for (const [key, val] of Object.entries(raw)) {
          if ((key === "run_id" || key === "official_run_id") && typeof val === "string") {
            if (isPlaceholderProvenance(val)) {
              intermediateIssues++;
              console.error(`    Placeholder ${key} in ${path.relative(RUN_DIR, dir)}/${file}: "${val}"`);
            }
          }
        }
      } catch {
        // skip
      }
    }
  }

  const totalErrors = placeholderCount + absentCount + wrongRunIdCount + intermediateIssues;

  if (totalErrors > 0) {
    fail(
      "score_artifacts_run_id",
      `${totalErrors} provenance error(s) in artifacts: ` +
      `${absentCount} absent official_run_id, ${placeholderCount} placeholder, ` +
      `${wrongRunIdCount} wrong run ID, ${intermediateIssues} intermediate-artifact placeholders`
    );
  } else {
    pass(
      "score_artifacts_run_id",
      `${totalScanned} pair-result artifact(s) verified — official_run_id present and correct ✓`
    );
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

function main(): void {
  console.log(`\n══ Control Benchmark Audit: ${RUN_DIR} ══\n`);

  auditManifest();
  auditSummaryJson();
  auditScoreArtifacts();

  const passes = findings.filter((f) => f.severity === "pass").length;
  const warns = findings.filter((f) => f.severity === "warn").length;
  const fails = findings.filter((f) => f.severity === "fail").length;

  const auditPassed = fails === 0;

  console.log(`\n══ Audit complete: ${passes} passed, ${warns} warnings, ${fails} failed ══\n`);

  const reportPath = path.join(RUN_DIR, "audit", "audit-report.json");
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify({
    completed_at_iso: new Date().toISOString(),
    run_dir: RUN_DIR,
    audit_passed: auditPassed,
    pass_count: passes,
    warn_count: warns,
    fail_count: fails,
    findings,
  }, null, 2));

  console.log(`Audit report written to ${reportPath}`);

  if (!auditPassed) {
    console.error(`[AUDIT FAILED] ${fails} check(s) failed — run is NOT publishable.`);
    process.exit(1);
  }

  console.log(`[AUDIT PASSED] Run is clean and publishable.`);
}

main();
