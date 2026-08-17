/**
 * Task #2661 — Control Benchmark: Canonical Path Factory
 *
 * Single source of truth for all subdirectory names used by the official
 * control benchmark run. Every stage script must consume paths from here
 * rather than hardcoding directory strings.
 *
 * Canonical directory names (from spec):
 *   manifest/           run manifest and metadata
 *   validation/         validate-control-benchmark outputs
 *   calibration/        judge calibration artifacts
 *   fixtures/           per-fixture snapshots
 *   raw-outputs/        raw provider arm runs (replaces "outputs/raw")
 *   controlled-outputs/ RESONANCE controlled arm runs (replaces "outputs/controlled")
 *   pairs/              collected pair groups
 *   claim-scores/       per-fixture claim integrity scores
 *   gate-scores/        per-fixture control gate scores
 *   judge-a/            Judge A semantic scoring results (replaces "judge-results/judge-a")
 *   judge-b/            Judge B semantic scoring results (replaces "judge-results/judge-b")
 *   judge-consensus/    Judge A/B consensus and dispute records (replaces "consensus")
 *   pair-results/       final scored pair results
 *   control-effectiveness/ CE summary and scoreboard (control-effectiveness-summary.json here)
 *   final-answer-quality/ Part 1B / task-fulfillment results
 *   field-comparison/   field comparison outputs
 *   predictive-validity/ PV1–PV5 results
 *   part1b/             Part 1B completeness check artifacts
 *   reports/            generated markdown reports (replaces "report")
 *   audit/              audit report and stage artifacts
 *   package/            final distributable package + ZIP
 *   command-logs/       per-stage shell command logs
 */

import * as path from "path";

export interface ControlRunPaths {
  /** Absolute path to the run root directory. */
  root: string;
  /** <root>/manifest/ */
  manifestDir: string;
  /** <root>/manifest/control-run-manifest.json */
  manifestPath: string;
  /** <root>/validation/ */
  validationDir: string;
  /** <root>/calibration/ */
  calibrationDir: string;
  /** <root>/fixtures/ */
  fixturesDir: string;
  /** <root>/raw-outputs/ */
  rawOutputsDir: string;
  /** <root>/controlled-outputs/ */
  controlledOutputsDir: string;
  /** <root>/pairs/ */
  pairsDir: string;
  /** <root>/claim-scores/ */
  claimScoresDir: string;
  /** <root>/gate-scores/ */
  gateScoresDir: string;
  /** <root>/judge-a/ */
  judgeADir: string;
  /** <root>/judge-b/ */
  judgeBDir: string;
  /** <root>/judge-consensus/ */
  judgeConsensusDir: string;
  /** <root>/pair-results/ */
  pairResultsDir: string;
  /** <root>/control-effectiveness/ — control-effectiveness-summary.json lives here */
  controlEffectivenessDir: string;
  /** <root>/control-effectiveness/control-effectiveness-summary.json */
  controlEffectivenessSummaryPath: string;
  /** <root>/final-answer-quality/ */
  finalAnswerQualityDir: string;
  /** <root>/field-comparison/ */
  fieldComparisonDir: string;
  /** <root>/predictive-validity/ */
  predictiveValidityDir: string;
  /** <root>/part1b/ */
  part1bDir: string;
  /** <root>/reports/ */
  reportsDir: string;
  /** <root>/audit/ */
  auditDir: string;
  /** <root>/audit/preflight-result.json */
  preflightResultPath: string;
  /** <root>/audit/judge-smoke-result.json */
  judgeSmokeResultPath: string;
  /** <root>/audit/audit-report.json */
  auditReportPath: string;
  /** <root>/package/ */
  packageDir: string;
  /** <root>/command-logs/ */
  commandLogsDir: string;
  /** <root>/scores/ */
  scoresDir: string;
}

/**
 * Construct all canonical paths for a control benchmark run.
 *
 * @param runDir - Absolute path to the run root directory.
 */
export function makeControlRunPaths(runDir: string): ControlRunPaths {
  const p = (dir: string) => path.join(runDir, dir);
  const controlEffectivenessDir = p("control-effectiveness");
  const auditDir = p("audit");
  return {
    root: runDir,
    manifestDir: p("manifest"),
    manifestPath: path.join(runDir, "control-run-manifest.json"),
    validationDir: p("validation"),
    calibrationDir: p("calibration"),
    fixturesDir: p("fixtures"),
    rawOutputsDir: p("raw-outputs"),
    controlledOutputsDir: p("controlled-outputs"),
    pairsDir: p("pairs"),
    claimScoresDir: p("claim-scores"),
    gateScoresDir: p("gate-scores"),
    judgeADir: p("judge-a"),
    judgeBDir: p("judge-b"),
    judgeConsensusDir: p("judge-consensus"),
    pairResultsDir: p("pair-results"),
    controlEffectivenessDir,
    controlEffectivenessSummaryPath: path.join(controlEffectivenessDir, "control-effectiveness-summary.json"),
    finalAnswerQualityDir: p("final-answer-quality"),
    fieldComparisonDir: p("field-comparison"),
    predictiveValidityDir: p("predictive-validity"),
    part1bDir: p("part1b"),
    reportsDir: p("reports"),
    auditDir,
    preflightResultPath: path.join(auditDir, "preflight-result.json"),
    judgeSmokeResultPath: path.join(auditDir, "judge-smoke-result.json"),
    auditReportPath: path.join(auditDir, "audit-report.json"),
    packageDir: p("package"),
    commandLogsDir: p("command-logs"),
    scoresDir: p("scores"),
  };
}

/**
 * Canonical list of subdirectories to create under each run root.
 * Ordered from shallowest to deepest so mkdirSync(recursive) is not required.
 */
export const CANONICAL_RUN_SUBDIRS: readonly string[] = [
  "manifest",
  "validation",
  "calibration",
  "fixtures",
  "raw-outputs",
  "controlled-outputs",
  "pairs",
  "claim-scores",
  "gate-scores",
  "judge-a",
  "judge-b",
  "judge-consensus",
  "pair-results",
  "control-effectiveness",
  "final-answer-quality",
  "field-comparison",
  "predictive-validity",
  "part1b",
  "reports",
  "audit",
  "package",
  "command-logs",
  "scores",
] as const;
