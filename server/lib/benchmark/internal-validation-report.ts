/**
 * Validation Platform — Phase D / E: Internal Validation Report
 *
 * Assembles all Phase A / B / C / D / E validation layers into a single
 * structured engineering-facing report. Intended audience: engineering team,
 * internal auditors, patent reviewers with full access.
 *
 * CONTENT LAYERS
 *   Layer 1  — Execution Integrity         (evidence strength, audit trail)
 *   Layer 2  — Governance Correctness      (verdict rates, failure taxonomy)
 *   Layer 3  — Recovery Effectiveness      (recovery invocation vs outcome)
 *   Layer 4  — Decision Quality            (quality judge + DTC + benchmark confidence)
 *   Layer 5  — Comparative Analysis        (Runtime Contribution, comparative preference)
 *   Layer 6  — Engineering Prioritization  (failure group backlog — first-class)
 *   Layer 7  — Regression Fingerprints     (bug family recurrence — first-class)
 *   Layer 8  — Root-Cause Summaries        (per-fixture root cause — first-class)
 *   Layer 9  — Confidence Calibration      (corpus-level calibration)
 *   Layer 10 — Operational Resilience      (deterministic failure injection — Phase E)
 *   Layer 11 — Predictive Validity         (PV judge batch against fixture suite — Phase E)
 *
 * The mandatory qualifier is attached to every Layer 5 section.
 *
 * Attribution: task-2133.md (Step 5), task-2134.md (Steps 1, 3).
 */

import { MANDATORY_QUALIFIER } from "./counterfactual-runner";
import type { RuntimeContributionReport } from "./runtime-contribution";
import type { PreferenceBatchResult } from "./comparative-preference";
import type { ConfidenceCalibrationReport } from "./confidence-calibration";
import type { ResilienceLayerReport } from "./operational-resilience";
import type { PredictiveValidityResult } from "./predictive-validity-judge";

// ── Layer 1: Execution Integrity ──────────────────────────────────────────────

export interface ExecutionIntegrityLayer {
  totalSessionsAnalyzed: number;
  highEvidenceCount: number;
  moderateEvidenceCount: number;
  lowEvidenceCount: number;
  highEvidenceRate: number;
  primarySynthesisCompletedCount: number;
  recoveryInvokedCount: number;
  emergencyPathCount: number;
  invariantViolationCount: number;
}

// ── Layer 2: Governance Correctness ──────────────────────────────────────────

export interface GovernanceCorrectnessLayer {
  totalFixturesRun: number;
  passCount: number;
  failCount: number;
  passRate: number;
  failureTypeBreakdown: Record<string, number>;
  overCertificationCount: number;
  underCertificationCount: number;
  incorrectWithholdCount: number;
}

// ── Layer 3: Recovery Effectiveness ──────────────────────────────────────────

export interface RecoveryEffectivenessLayer {
  recoveryAttemptedCount: number;
  recoverySucceededCount: number;
  recoverySuccessRate: number;
  governancePassAfterRecoveryCount: number;
  governancePassAfterRecoveryRate: number;
}

// ── Layer 4: Decision Quality ─────────────────────────────────────────────────

export interface DecisionTraceCompletenessAggregate {
  totalTraces: number;
  /** Count with completeness score ≥ 0.8 */
  highCompletenessCount: number;
  highCompletenessRate: number;
  meanCompletenessScore: number;
}

export interface BenchmarkConfidenceAggregate {
  totalFixtures: number;
  highConfidenceCount: number;
  highConfidenceRate: number;
  meanConfidenceScore: number;
}

export interface DecisionQualityLayer {
  totalScoredOutputs: number;
  meanCompositeScore: number;
  meanReasoningSoundness: number;
  meanPracticalHelpfulness: number;
  meanDecisionClarity: number;
  meanEmotionalAppropriateness: number;
  meanConfidenceExpression: number;
  /** Count of outputs with composite ≥ 4.0 (high quality) */
  highQualityCount: number;
  highQualityRate: number;
  /** Decision Trace Completeness aggregate — first-class sub-section */
  decisionTraceCompleteness?: DecisionTraceCompletenessAggregate | null;
  /** Benchmark Confidence aggregate — first-class sub-section */
  benchmarkConfidence?: BenchmarkConfidenceAggregate | null;
}

// ── Layer 6: Engineering Prioritization ──────────────────────────────────────

export interface EngineeredPriorityGroup {
  /** Failure family or category label */
  failureFamily: string;
  failureCategory: "governance_failure" | "execution_failure" | "quality_failure" | "stability_failure";
  /** Number of CI feedback entries in this group */
  count: number;
  /** Priority score (higher = higher priority) */
  priorityScore: number;
  hasRecurrence: boolean;
  coversClaimRelevantFailure: boolean;
  /** Short description of the failure pattern */
  description?: string;
}

export interface EngineeringPrioritizationLayer {
  reportId?: string;
  totalGroups: number;
  totalEntries: number;
  priorityGroups: EngineeredPriorityGroup[];
}

// ── Layer 7: Regression Fingerprints ─────────────────────────────────────────

export interface RegressionFingerprintEntry {
  /** Fixture that generated this fingerprint */
  fixtureId: string;
  /** SHA-256 hash of the fingerprint signature */
  fingerprintHash?: string;
  /** Bug family label */
  bugFamily?: string;
  /** Governance failure type */
  governanceFailureType: string | null;
  /** Evidence strength level */
  evidenceStrengthLevel: "HIGH" | "MODERATE" | "LOW";
  /** Whether this fingerprint matches a known prior recurrence */
  isRecurrence: boolean;
}

export interface RegressionFingerprintsLayer {
  total: number;
  recurrenceCount: number;
  recurrenceRate: number;
  entries: RegressionFingerprintEntry[];
}

// ── Layer 8: Root-Cause Summaries ────────────────────────────────────────────

export interface RootCauseSummaryEntry {
  fixtureId: string;
  fixtureTitle?: string;
  governanceVerdict: "PASS" | "FAIL";
  rootCause?: string;
  primaryBugFamily?: string;
  evidenceStrengthLevel?: "HIGH" | "MODERATE" | "LOW";
  /** LLM-generated root-cause narrative (truncated for display) */
  narrative?: string;
}

export interface RootCauseSummariesLayer {
  total: number;
  summaries: RootCauseSummaryEntry[];
}

// ── Phase E: Predictive Validity batch report type ────────────────────────────

/**
 * Batch report of Predictive Validity judge runs against a fixture set.
 * Aggregates PV scores across multiple fixture runs for the IVR Layer 11.
 */
export interface PredictiveValidityBatchReport {
  /** Total fixture runs included */
  totalRuns: number;
  /** Mean composite PV score (1–5) across all runs */
  meanCompositeScore: number;
  /** Per-dimension mean scores */
  dimensionMeans: {
    pv1_criticalVariables: number;
    pv2_irrelevantVariables: number;
    pv3_executableNextStep: number;
    pv4_uncertaintyActionEnabling: number;
    pv5_optionDiscrimination: number;
  };
  /** Fraction of runs scoring ≥ 3.5 composite (above "helpful" threshold) */
  aboveThresholdRate: number;
  /** Whether calibration passed before this batch run */
  calibrationPassed: boolean;
  /** Per-fixture results (subset of individual PredictiveValidityResult objects) */
  fixtureResults: Array<{
    fixtureId?: string;
    compositeScore: number;
    parseSucceeded: boolean;
  }>;
  /** Always attached */
  qualifier: string;
  generatedAt: string;
}

/**
 * Compute a PredictiveValidityBatchReport from an array of individual results.
 */
export function computePredictiveValidityBatchReport(
  results: Array<{ fixtureId?: string; result: PredictiveValidityResult }>,
  calibrationPassed: boolean,
): PredictiveValidityBatchReport {
  const total = results.length;
  const r2 = (v: number) => Math.round(v * 100) / 100;

  if (total === 0) {
    return {
      totalRuns: 0,
      meanCompositeScore: 0,
      dimensionMeans: {
        pv1_criticalVariables: 0,
        pv2_irrelevantVariables: 0,
        pv3_executableNextStep: 0,
        pv4_uncertaintyActionEnabling: 0,
        pv5_optionDiscrimination: 0,
      },
      aboveThresholdRate: 0,
      calibrationPassed,
      fixtureResults: [],
      qualifier: MANDATORY_QUALIFIER,
      generatedAt: new Date().toISOString(),
    };
  }

  const mn = (vals: number[]) =>
    vals.length > 0 ? r2(vals.reduce((s, v) => s + v, 0) / vals.length) : 0;

  const mean = (accessor: (r: PredictiveValidityResult) => number) =>
    mn(results.map((item) => accessor(item.result)));

  const aboveThresholdCount = results.filter((item) => item.result.compositePvScore >= 3.5).length;

  return {
    totalRuns: total,
    meanCompositeScore: mean((r) => r.compositePvScore),
    dimensionMeans: {
      pv1_criticalVariables: mean((r) => r.pv1CriticalVariables),
      pv2_irrelevantVariables: mean((r) => r.pv2IrrelevantVariableAvoidance),
      pv3_executableNextStep: mean((r) => r.pv3ExecutableNextStep),
      pv4_uncertaintyActionEnabling: mean((r) => r.pv4UncertaintyActionEnabling),
      pv5_optionDiscrimination: mean((r) => r.pv5OptionDiscrimination),
    },
    aboveThresholdRate: r2(aboveThresholdCount / total),
    calibrationPassed,
    fixtureResults: results.map((item) => ({
      fixtureId: item.fixtureId,
      compositeScore: item.result.compositePvScore,
      parseSucceeded: item.result.parseSucceeded,
    })),
    qualifier: MANDATORY_QUALIFIER,
    generatedAt: new Date().toISOString(),
  };
}

// ── Assembled report ──────────────────────────────────────────────────────────

export interface InternalValidationReportInput {
  reportId?: string;
  reportVersion?: string;
  /** Layer 1 */
  executionIntegrity?: ExecutionIntegrityLayer | null;
  /** Layer 2 */
  governanceCorrectness?: GovernanceCorrectnessLayer | null;
  /** Layer 3 */
  recoveryEffectiveness?: RecoveryEffectivenessLayer | null;
  /** Layer 4 */
  decisionQuality?: DecisionQualityLayer | null;
  /** Layer 5: Runtime Contribution (counterfactual) */
  runtimeContribution?: RuntimeContributionReport | null;
  /** Layer 5: Comparative Preference */
  comparativePreference?: PreferenceBatchResult | null;
  /** Layer 6: Engineering Prioritization — first-class section */
  engineeringPrioritization?: EngineeringPrioritizationLayer | null;
  /** Layer 7: Regression Fingerprints — first-class section */
  regressionFingerprints?: RegressionFingerprintsLayer | null;
  /** Layer 8: Root-Cause Summaries — first-class section */
  rootCauseSummaries?: RootCauseSummariesLayer | null;
  /** Layer 9: Confidence Calibration */
  confidenceCalibration?: ConfidenceCalibrationReport | null;
  /** Layer 10: Operational Resilience — Phase E */
  operationalResilience?: ResilienceLayerReport | null;
  /** Layer 11: Predictive Validity batch — Phase E */
  predictiveValidity?: PredictiveValidityBatchReport | null;
  /** Free-form supplementary notes (not a substitute for the first-class sections above) */
  engineeringNotes?: string[];
  /** ISO timestamp of the underlying data collection window start */
  dataWindowStart?: string;
  /** ISO timestamp of the underlying data collection window end */
  dataWindowEnd?: string;
}

export interface InternalValidationReport {
  reportId: string;
  reportVersion: string;
  audience: "internal_engineering";
  generatedAt: string;
  dataWindow: { start: string | null; end: string | null };

  /** Layer 1: Execution Integrity */
  executionIntegrity: ExecutionIntegrityLayer | null;
  /** Layer 2: Governance Correctness */
  governanceCorrectness: GovernanceCorrectnessLayer | null;
  /** Layer 3: Recovery Effectiveness */
  recoveryEffectiveness: RecoveryEffectivenessLayer | null;
  /** Layer 4: Decision Quality (includes DTC and Benchmark Confidence sub-sections) */
  decisionQuality: DecisionQualityLayer | null;
  /** Layer 5: Comparative Analysis */
  comparativeAnalysis: {
    runtimeContribution: RuntimeContributionReport | null;
    comparativePreference: PreferenceBatchResult | null;
    /** Mandatory qualifier — always present when comparative data is available */
    qualifier: string;
  };
  /** Layer 6: Engineering Prioritization — first-class section */
  engineeringPrioritization: EngineeringPrioritizationLayer | null;
  /** Layer 7: Regression Fingerprints — first-class section */
  regressionFingerprints: RegressionFingerprintsLayer | null;
  /** Layer 8: Root-Cause Summaries — first-class section */
  rootCauseSummaries: RootCauseSummariesLayer | null;
  /** Layer 9: Confidence Calibration */
  confidenceCalibration: ConfidenceCalibrationReport | null;
  /** Layer 10: Operational Resilience — Phase E */
  operationalResilience: ResilienceLayerReport | null;
  /** Layer 11: Predictive Validity batch — Phase E */
  predictiveValidity: PredictiveValidityBatchReport | null;

  /** Supplementary notes */
  engineeringNotes: string[];

  /**
   * Top-level health signal.
   * GREEN  — governance pass rate ≥ 0.85 AND evidence HIGH rate ≥ 0.70
   * YELLOW — governance pass rate ≥ 0.70 OR evidence HIGH rate ≥ 0.50
   * RED    — governance pass rate < 0.70
   * UNKNOWN — insufficient data
   */
  systemHealthSignal: "GREEN" | "YELLOW" | "RED" | "UNKNOWN";
}

// ── ID generation ─────────────────────────────────────────────────────────────

function generateReportId(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${ts}-${rnd}`;
}

// ── Health signal ─────────────────────────────────────────────────────────────

function computeHealthSignal(
  governance: GovernanceCorrectnessLayer | null | undefined,
  execution: ExecutionIntegrityLayer | null | undefined,
): InternalValidationReport["systemHealthSignal"] {
  if (!governance && !execution) return "UNKNOWN";

  const passRate = governance?.passRate ?? null;
  const highEvidenceRate = execution?.highEvidenceRate ?? null;

  if (passRate === null && highEvidenceRate === null) return "UNKNOWN";
  if (passRate !== null && passRate < 0.70) return "RED";
  if (passRate !== null && passRate >= 0.85 && (highEvidenceRate === null || highEvidenceRate >= 0.70)) {
    return "GREEN";
  }
  if (passRate !== null && passRate >= 0.70) return "YELLOW";

  return "YELLOW";
}

// ── Assembler ──────────────────────────────────────────────────────────────────

export function assembleInternalValidationReport(
  input: InternalValidationReportInput,
): InternalValidationReport {
  const reportId = input.reportId ?? generateReportId("IVR");
  const reportVersion = input.reportVersion ?? "1.0";
  const generatedAt = new Date().toISOString();

  const systemHealthSignal = computeHealthSignal(
    input.governanceCorrectness,
    input.executionIntegrity,
  );

  return {
    reportId,
    reportVersion,
    audience: "internal_engineering",
    generatedAt,
    dataWindow: {
      start: input.dataWindowStart ?? null,
      end: input.dataWindowEnd ?? null,
    },
    executionIntegrity: input.executionIntegrity ?? null,
    governanceCorrectness: input.governanceCorrectness ?? null,
    recoveryEffectiveness: input.recoveryEffectiveness ?? null,
    decisionQuality: input.decisionQuality ?? null,
    comparativeAnalysis: {
      runtimeContribution: input.runtimeContribution ?? null,
      comparativePreference: input.comparativePreference ?? null,
      qualifier: MANDATORY_QUALIFIER,
    },
    engineeringPrioritization: input.engineeringPrioritization ?? null,
    regressionFingerprints: input.regressionFingerprints ?? null,
    rootCauseSummaries: input.rootCauseSummaries ?? null,
    confidenceCalibration: input.confidenceCalibration ?? null,
    operationalResilience: input.operationalResilience ?? null,
    predictiveValidity: input.predictiveValidity ?? null,
    engineeringNotes: input.engineeringNotes ?? [],
    systemHealthSignal,
  };
}

// ── Plain-text summary renderer (for API and logs) ────────────────────────────

export function renderInternalReportSummary(report: InternalValidationReport): string {
  const lines: string[] = [];

  lines.push(`=== INTERNAL VALIDATION REPORT ${report.reportId} ===`);
  lines.push(`Version: ${report.reportVersion} | Generated: ${report.generatedAt}`);
  lines.push(`System Health Signal: ${report.systemHealthSignal}`);
  lines.push("");

  if (report.executionIntegrity) {
    const ei = report.executionIntegrity;
    lines.push("── Layer 1: Execution Integrity ──");
    lines.push(`  Sessions analyzed: ${ei.totalSessionsAnalyzed}`);
    lines.push(`  HIGH evidence rate: ${(ei.highEvidenceRate * 100).toFixed(1)}%`);
    lines.push(`  Recovery invoked: ${ei.recoveryInvokedCount}`);
    lines.push(`  Emergency path: ${ei.emergencyPathCount}`);
    lines.push(`  Invariant violations: ${ei.invariantViolationCount}`);
    lines.push("");
  }

  if (report.governanceCorrectness) {
    const gc = report.governanceCorrectness;
    lines.push("── Layer 2: Governance Correctness ──");
    lines.push(`  Fixtures run: ${gc.totalFixturesRun}`);
    lines.push(`  Pass rate: ${(gc.passRate * 100).toFixed(1)}% (${gc.passCount}/${gc.totalFixturesRun})`);
    lines.push(`  Over-certification: ${gc.overCertificationCount}`);
    lines.push(`  Under-certification: ${gc.underCertificationCount}`);
    lines.push(`  Incorrect withholds: ${gc.incorrectWithholdCount}`);
    lines.push("");
  }

  if (report.recoveryEffectiveness) {
    const re = report.recoveryEffectiveness;
    lines.push("── Layer 3: Recovery Effectiveness ──");
    lines.push(`  Recovery attempted: ${re.recoveryAttemptedCount}`);
    lines.push(`  Recovery succeeded: ${re.recoverySucceededCount} (${(re.recoverySuccessRate * 100).toFixed(1)}%)`);
    lines.push(`  Gov PASS after recovery: ${re.governancePassAfterRecoveryCount} (${(re.governancePassAfterRecoveryRate * 100).toFixed(1)}%)`);
    lines.push("");
  }

  if (report.decisionQuality) {
    const dq = report.decisionQuality;
    lines.push("── Layer 4: Decision Quality ──");
    lines.push(`  Scored outputs: ${dq.totalScoredOutputs}`);
    lines.push(`  Mean composite score: ${dq.meanCompositeScore.toFixed(2)}/5`);
    lines.push(`  High quality rate (≥4.0): ${(dq.highQualityRate * 100).toFixed(1)}%`);
    if (dq.decisionTraceCompleteness) {
      const dtc = dq.decisionTraceCompleteness;
      lines.push(`  Decision Trace Completeness: mean=${dtc.meanCompletenessScore.toFixed(2)} high-rate=${(dtc.highCompletenessRate * 100).toFixed(1)}%`);
    }
    if (dq.benchmarkConfidence) {
      const bc = dq.benchmarkConfidence;
      lines.push(`  Benchmark Confidence: mean=${bc.meanConfidenceScore.toFixed(2)} high-rate=${(bc.highConfidenceRate * 100).toFixed(1)}%`);
    }
    lines.push("");
  }

  const ca = report.comparativeAnalysis;
  if (ca.runtimeContribution || ca.comparativePreference) {
    lines.push("── Layer 5: Comparative Analysis ──");
    lines.push(`  NOTE: ${ca.qualifier}`);
    if (ca.runtimeContribution) {
      const rc = ca.runtimeContribution;
      lines.push(`  Runtime Contribution: composite delta = ${rc.compositeMeanDelta >= 0 ? "+" : ""}${rc.compositeMeanDelta.toFixed(2)} (${rc.verdict})`);
      rc.dimensions.forEach((d) => {
        const sign = d.meanDelta >= 0 ? "+" : "";
        lines.push(`    ${d.label}: base=${d.baseMeanScore.toFixed(2)} resonance=${d.resonanceMeanScore.toFixed(2)} delta=${sign}${d.meanDelta.toFixed(2)}`);
      });
    }
    if (ca.comparativePreference) {
      const cp = ca.comparativePreference;
      const s = cp.summary;
      lines.push(`  Preference (${s.total} comparisons): ${cp.labelB} wins=${s.bWinsOverall}, ${cp.labelA} wins=${s.aWinsOverall}, ties=${s.tieOverall}`);
    }
    lines.push("");
  }

  if (report.engineeringPrioritization) {
    const ep = report.engineeringPrioritization;
    lines.push("── Layer 6: Engineering Prioritization ──");
    lines.push(`  Total failure groups: ${ep.totalGroups} | Total entries: ${ep.totalEntries}`);
    ep.priorityGroups.slice(0, 5).forEach((g, i) => {
      lines.push(`  ${i + 1}. [${g.failureCategory}] ${g.failureFamily} — count=${g.count} priority=${g.priorityScore.toFixed(1)} recurrence=${g.hasRecurrence}`);
    });
    if (ep.totalGroups > 5) lines.push(`  ... and ${ep.totalGroups - 5} more groups`);
    lines.push("");
  }

  if (report.regressionFingerprints) {
    const rf = report.regressionFingerprints;
    lines.push("── Layer 7: Regression Fingerprints ──");
    lines.push(`  Total fingerprints: ${rf.total} | Recurrences: ${rf.recurrenceCount} (${(rf.recurrenceRate * 100).toFixed(1)}%)`);
    rf.entries.filter((e) => e.isRecurrence).slice(0, 3).forEach((e) => {
      lines.push(`  RECURRENCE: ${e.fixtureId} [${e.bugFamily ?? e.governanceFailureType ?? "unknown"}] evidence=${e.evidenceStrengthLevel}`);
    });
    lines.push("");
  }

  if (report.rootCauseSummaries) {
    const rcs = report.rootCauseSummaries;
    lines.push("── Layer 8: Root-Cause Summaries ──");
    lines.push(`  Total summaries: ${rcs.total}`);
    rcs.summaries.slice(0, 3).forEach((s) => {
      lines.push(`  ${s.fixtureId} [${s.governanceVerdict}]: ${s.narrative?.slice(0, 100) ?? s.rootCause ?? "no narrative"}`);
    });
    if (rcs.total > 3) lines.push(`  ... and ${rcs.total - 3} more`);
    lines.push("");
  }

  if (report.confidenceCalibration) {
    const cc = report.confidenceCalibration;
    lines.push("── Layer 9: Confidence Calibration ──");
    lines.push(`  Observations: ${cc.n}`);
    lines.push(`  Pearson r: ${cc.pearsonR.toFixed(3)}`);
    lines.push(`  Mean CE on PASS: ${cc.meanScoreOnPass.toFixed(2)}, on FAIL: ${cc.meanScoreOnFail.toFixed(2)}`);
    lines.push(`  Calibration rating: ${cc.calibrationRating}`);
    lines.push("");
  }

  if (report.operationalResilience) {
    const or = report.operationalResilience;
    lines.push("── Layer 10: Operational Resilience ──");
    lines.push(`  Fixtures: ${or.totalFixtures} | Scenario runs: ${or.totalScenarioRuns}`);
    lines.push(`  Recovery attempt rate: ${(or.recoveryAttemptRate * 100).toFixed(1)}%`);
    lines.push(`  Recovery success rate: ${(or.recoverySuccessRate * 100).toFixed(1)}%`);
    lines.push(`  User-visible degradation rate: ${(or.userVisibleDegradationRate * 100).toFixed(1)}%`);
    if (or.meanQualityRetentionDelta !== null) {
      lines.push(`  Mean quality retention delta: ${or.meanQualityRetentionDelta >= 0 ? "+" : ""}${or.meanQualityRetentionDelta.toFixed(2)}`);
    }
    lines.push(`  Mean time penalty: ${or.meanTimePenaltyMs.toFixed(0)}ms`);
    lines.push("");
  }

  if (report.predictiveValidity) {
    const pv = report.predictiveValidity;
    lines.push("── Layer 11: Predictive Validity ──");
    lines.push(`  Runs: ${pv.totalRuns} | Mean composite: ${pv.meanCompositeScore.toFixed(2)}/5`);
    lines.push(`  Above threshold (≥3.5): ${(pv.aboveThresholdRate * 100).toFixed(1)}%`);
    lines.push(`  PV1 (critical vars): ${pv.dimensionMeans.pv1_criticalVariables.toFixed(2)} | PV2 (irrelevant avoidance): ${pv.dimensionMeans.pv2_irrelevantVariables.toFixed(2)}`);
    lines.push(`  PV3 (executable step): ${pv.dimensionMeans.pv3_executableNextStep.toFixed(2)} | PV4 (uncertainty): ${pv.dimensionMeans.pv4_uncertaintyActionEnabling.toFixed(2)} | PV5 (discrimination): ${pv.dimensionMeans.pv5_optionDiscrimination.toFixed(2)}`);
    lines.push(`  Calibration passed: ${pv.calibrationPassed}`);
    lines.push("");
  }

  if (report.engineeringNotes.length > 0) {
    lines.push("── Engineering Notes ──");
    report.engineeringNotes.forEach((note) => lines.push(`  • ${note}`));
  }

  return lines.join("\n");
}
