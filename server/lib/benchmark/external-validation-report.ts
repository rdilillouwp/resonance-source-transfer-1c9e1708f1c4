/**
 * Validation Platform — Phase D: External Validation Report
 *
 * A sanitized, external-audience report produced from the same data layers
 * as the Internal Validation Report. Intended audiences:
 *   - Investors and boards (outcome evidence, no implementation details)
 *   - Researchers and peer reviewers (methodology summary, limitation disclosure)
 *   - Patent reviewers (claims supported by independently verifiable metrics)
 *   - Regulators and auditors (governance evidence, failure disclosure)
 *
 * SANITIZATION RULES (enforced in assembleExternalValidationReport)
 *   1. No internal phase IDs, subsystem names, or implementation-level labels.
 *   2. No raw prompt text, model outputs, or fixture details.
 *   3. No stack traces, debug data, or internal error codes.
 *   4. Failure cases MUST be disclosed as counts, rates, AND handling narrative.
 *      Suppressing failure data is not permitted.
 *   5. The mandatory qualifier MUST appear on every section that cites
 *      comparative (Runtime Contribution / preference) data.
 *   6. All rates are expressed as percentages rounded to one decimal place.
 *   7. Limitation disclosure is mandatory and may not be omitted.
 *   8. Decision Trace Completeness summary must be included when available
 *      (shows whether decisions can be reconstructed).
 *
 * Attribution: see task-2133.md (Step 6).
 */

import { MANDATORY_QUALIFIER } from "./counterfactual-runner";
import type {
  InternalValidationReport,
  ExecutionIntegrityLayer,
  GovernanceCorrectnessLayer,
  RecoveryEffectivenessLayer,
  DecisionQualityLayer,
  RegressionFingerprintsLayer,
  PredictiveValidityBatchReport,
} from "./internal-validation-report";
import type { RuntimeContributionReport } from "./runtime-contribution";
import type { PreferenceBatchResult } from "./comparative-preference";
import type { ConfidenceCalibrationReport } from "./confidence-calibration";
import type { ResilienceLayerReport } from "./operational-resilience";

// ── Sanitized section types ────────────────────────────────────────────────────

export interface ExternalOperationalReliabilitySection {
  /**
   * Question answered: "Did the runtime execute correctly?"
   * Percentage of sessions that completed the full primary execution path
   * without relying on a fallback or emergency output.
   */
  primaryPathCompletionRate: string;
  /**
   * Percentage of sessions in which an automatic recovery mechanism
   * successfully produced a publishable output after an initial failure.
   */
  recoverySuccessRate: string;
  /**
   * Percentage of sessions that triggered an emergency fallback path.
   * Disclosed per the external sanitization rules — not suppressed.
   */
  emergencyFallbackRate: string;
  totalSessionsBasis: number;
}

export interface ExternalFailureCaseHandling {
  /**
   * The type of failure (using plain language, not internal taxonomy codes).
   * E.g. "Over-certification" not "over_certification".
   */
  failureType: string;
  /** Count of this failure type in the evaluated fixture set */
  count: number;
  /** Rate as a percentage string */
  rate: string;
  /**
   * How the system handled this failure type — plain-language description
   * for non-technical audiences. Must be substantive, not suppressed.
   */
  handlingNarrative: string;
}

export interface ExternalGovernanceAccuracySection {
  /**
   * Question answered: "Did governance make correct decisions?"
   * Percentage of governance verdicts that matched the expected outcome.
   */
  governanceAccuracyRate: string;
  totalFixturesBasis: number;
  /**
   * Full structured failure-case breakdown — each failure type shown with
   * count, rate, and how the system handled it. Never suppressed.
   */
  failureCases: ExternalFailureCaseHandling[];
}

export interface ExternalOutputQualitySection {
  /**
   * Mean composite quality score (1–5 scale) across independently scored outputs.
   * Judge is blind to how the output was produced.
   */
  meanCompositeScore: string;
  /** Percentage of outputs that scored ≥ 4.0 on the composite scale */
  highQualityRate: string;
  totalScoredOutputsBasis: number;
}

export interface ExternalComparativeAnalysisSection {
  /**
   * Question answered: "Did the runtime improve on the base model?"
   *
   * Per-dimension Runtime Contribution deltas (system − base model).
   * Positive = system outperformed base model on that dimension.
   */
  dimensionDeltas: Array<{
    dimension: string;
    label: string;
    delta: string;
    direction: "system_higher" | "base_higher" | "neutral";
  }>;
  /** Mean composite delta across all four required dimensions */
  compositeDeltaMean: string;
  /** Direction of the composite delta */
  compositeDeltaDirection: "system_higher" | "base_higher" | "neutral";
  /**
   * Percentage of blind preference comparisons in which evaluators preferred
   * the system output over the base model output. "N/A" when not available.
   */
  preferenceWinRate: string;
  /** Number of prompt comparisons in the comparative set */
  comparativeSetSize: number;
  /**
   * Mandatory qualifier — always present on this section.
   * "Observed differences reflect the combined effects of RESONANCE synthesis,
   * governance, recovery, and publication logic."
   */
  qualifier: string;
}

export interface ExternalDecisionTraceSection {
  /**
   * Question answered: "Can decisions be reconstructed?"
   * Percentage of evaluated sessions with high decision trace completeness.
   */
  highCompletenessRate: string;
  meanCompletenessScore: string;
  totalTracesBasis: number;
}

export interface ExternalConfidenceCalibrationSection {
  /**
   * Pearson correlation between confidence expression quality score and
   * governance correctness. Range: -1 to +1.
   */
  pearsonR: string;
  calibrationRating: string;
  observationsBasis: number;
}

export interface ExternalLimitationsSection {
  items: string[];
}

export interface ExternalOperationalResilienceSection {
  /**
   * Rate at which the system attempted recovery when a provider-side failure
   * was injected. Expressed as a percentage string.
   */
  recoveryAttemptRate: string;
  /**
   * Rate at which recovery succeeded (produced a publishable output) when attempted.
   */
  recoverySuccessRate: string;
  /**
   * Rate at which user-visible degradation was observed across failure scenarios.
   * User-visible degradation = output withheld OR quality dropped by more than
   * half a point on the 1–5 scale.
   */
  userVisibleDegradationRate: string;
  /**
   * Number of distinct failure scenarios evaluated. Does not disclose
   * internal scenario IDs or failure type taxonomy.
   */
  scenariosBasis: number;
  /**
   * Plain-language summary of the resilience evaluation methodology.
   */
  methodologySummary: string;
}

export interface ExternalPredictiveValiditySection {
  /**
   * Mean composite Predictive Validity score (1–5) across the evaluated fixture set.
   * Expressed as a number to 2 decimal places.
   */
  meanCompositeScore: string;
  /**
   * Fraction of outputs scoring above the "practically helpful" threshold (≥ 3.5/5).
   */
  aboveThresholdRate: string;
  /**
   * Number of fixture runs included in this evaluation.
   */
  fixtureBasis: number;
  /**
   * Plain-language summary of what Predictive Validity measures.
   */
  dimensionSummary: string;
}

export interface ExternalValidationReport {
  reportId: string;
  reportVersion: string;
  audience: "external";
  systemName: "RESONANCE";
  generatedAt: string;
  dataWindow: { start: string | null; end: string | null };

  /**
   * Section 1: Operational Reliability
   * Question: "Did the runtime execute correctly?"
   */
  operationalReliability: ExternalOperationalReliabilitySection | null;

  /**
   * Section 2: Governance Accuracy
   * Question: "Did governance make correct decisions?"
   * Includes structured failure-case handling narrative — never suppressed.
   */
  governanceAccuracy: ExternalGovernanceAccuracySection | null;

  /**
   * Section 3: Output Quality
   * (Blind judge composite score)
   */
  outputQuality: ExternalOutputQualitySection | null;

  /**
   * Section 4: Comparative Analysis
   * Question: "Did the runtime improve on the base model?"
   */
  comparativeAnalysis: ExternalComparativeAnalysisSection | null;

  /**
   * Section 5: Decision Trace Completeness
   * Question: "Can decisions be reconstructed?"
   */
  decisionTraceCompleteness: ExternalDecisionTraceSection | null;

  /**
   * Section 6: Confidence Calibration
   */
  confidenceCalibration: ExternalConfidenceCalibrationSection | null;

  /**
   * Section 7: Operational Resilience (Phase E)
   * Question: "Does the runtime recover from provider failures?"
   * Sanitized: no internal scenario IDs, no failure taxonomy
   */
  operationalResilience: ExternalOperationalResilienceSection | null;

  /**
   * Section 8: Predictive Validity (Phase E)
   * Question: "Would these outputs help users make better decisions?"
   * Sanitized: composite score and threshold rate only
   */
  predictiveValidity: ExternalPredictiveValiditySection | null;

  /**
   * Section 9: Limitations — mandatory, cannot be null.
   */
  limitations: ExternalLimitationsSection;

  /**
   * Methodology note — always present.
   * Explains what the metrics represent and the evaluation approach.
   */
  methodologyNote: string;
}

// ── Static content ────────────────────────────────────────────────────────────

const METHODOLOGY_NOTE =
  "Governance accuracy is measured against an independently constructed fixture corpus with " +
  "pre-specified expected publication states. Quality scores are assigned by a separate LLM " +
  "judge that is blind to how each output was produced. Comparative analysis uses a controlled " +
  "counterfactual design: each prompt is answered by a single-pass base model and by the full " +
  "RESONANCE pipeline across four dimensions (reasoning soundness, appropriate uncertainty, " +
  "decision clarity, and hallucination risk); a blind judge evaluates both outputs without " +
  "label information. " +
  MANDATORY_QUALIFIER;

const STANDARD_LIMITATIONS: string[] = [
  "Governance accuracy is measured on a fixed validation fixture corpus; real-world performance " +
    "on novel prompt distributions may differ.",
  "Quality scores reflect a single blind LLM judge; human evaluator agreement has not been " +
    "separately validated in this report version.",
  "Comparative analysis sample sizes are disclosed per section; small samples should be " +
    "interpreted with caution.",
  "Confidence calibration analysis is corpus-level; per-prompt calibration guarantees are not " +
    "claimed.",
  "All metrics are observational. Causal attribution to any specific subsystem requires " +
    "controlled ablation studies not included in this report.",
  "Failure cases are disclosed as observed counts and rates; future rates on different prompt " +
    "populations may differ.",
];

// ── Failure-case handling narratives ──────────────────────────────────────────

/** Plain-language descriptions of how each failure type is handled by the system. */
const FAILURE_HANDLING_NARRATIVES: Record<string, string> = {
  over_certification:
    "Over-certification occurs when the system assigns a higher confidence publication state than warranted. " +
    "When detected post-hoc through governance review, affected outputs are flagged for re-evaluation. " +
    "Runtime recovery mechanisms reduce over-certification by applying additional validation gates before finalizing certified outputs.",
  under_certification:
    "Under-certification occurs when the system assigns a lower confidence state than warranted, " +
    "causing advisory publication where certified would have been appropriate. " +
    "The system's recovery paths attempt to promote outputs from advisory to certified when additional " +
    "evidence supports the higher confidence level.",
  incorrect_withhold:
    "Incorrect withholds occur when the system suppresses an output that could have been published as advisory or certified. " +
    "The system includes recovery mechanisms specifically designed to salvage publishable outputs before " +
    "reaching the withhold state, reducing this failure type.",
  incorrect_advisory:
    "Incorrect advisory assignments occur when certified or withheld was the appropriate state. " +
    "These are surfaced through the governance judge and tracked as recurrence fingerprints " +
    "to identify systematic failure patterns.",
  incorrect_intent_classification:
    "Incorrect intent classification occurs when the system misidentifies the type of decision or question being asked. " +
    "Classification errors propagate to publication state, so the system routes all classified sessions through " +
    "a separate governance verification step.",
  recovery_failure:
    "Recovery failures occur when an automatic recovery mechanism is invoked but fails to produce the correct publication state. " +
    "All recovery attempts are logged and reviewed; persistent recovery failures indicate systemic issues " +
    "that are escalated to the engineering backlog.",
  invariant_failure:
    "Invariant failures occur when a publication constraint is violated (e.g., a null publication state or an unrecognized state). " +
    "These are treated as the highest-severity failure type. The system applies fail-safe defaults and " +
    "surfaces the violation through the audit trail for immediate engineering review.",
};

const DEFAULT_HANDLING_NARRATIVE =
  "Failures of this type are logged and tracked. The governance judge identifies them by comparing " +
  "observed and expected publication states. Recurring failures are escalated to the engineering backlog.";

// ── Formatting helpers ────────────────────────────────────────────────────────

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function signedFixed(v: number, decimals = 2): string {
  return (v >= 0 ? "+" : "") + v.toFixed(decimals);
}

function toPlainLabel(internalType: string): string {
  const map: Record<string, string> = {
    over_certification: "Over-certification",
    under_certification: "Under-certification",
    incorrect_withhold: "Incorrect withhold",
    incorrect_advisory: "Incorrect advisory",
    incorrect_intent_classification: "Incorrect intent classification",
    recovery_failure: "Recovery failure",
    invariant_failure: "Invariant failure",
  };
  return map[internalType] ?? internalType;
}

function deltaDirection(delta: number): "system_higher" | "base_higher" | "neutral" {
  if (delta > 0.1) return "system_higher";
  if (delta < -0.1) return "base_higher";
  return "neutral";
}

// ── Section builders ──────────────────────────────────────────────────────────

function buildOperationalReliability(
  execution: ExecutionIntegrityLayer | null,
  recovery: RecoveryEffectivenessLayer | null,
): ExternalOperationalReliabilitySection | null {
  if (!execution || execution.totalSessionsAnalyzed === 0) return null;

  const total = execution.totalSessionsAnalyzed;
  const primaryRate = execution.primarySynthesisCompletedCount / total;
  const emergencyRate = execution.emergencyPathCount / total;
  const recoverySuccessRate =
    recovery && recovery.recoveryAttemptedCount > 0
      ? recovery.recoverySuccessRate
      : 0;

  return {
    primaryPathCompletionRate: pct(primaryRate),
    recoverySuccessRate: pct(recoverySuccessRate),
    emergencyFallbackRate: pct(emergencyRate),
    totalSessionsBasis: total,
  };
}

function buildGovernanceAccuracy(
  governance: GovernanceCorrectnessLayer | null,
): ExternalGovernanceAccuracySection | null {
  if (!governance || governance.totalFixturesRun === 0) return null;

  const total = governance.totalFixturesRun;

  // Build structured failure-case handling entries for every non-zero failure type
  const failureCases: ExternalFailureCaseHandling[] = [];

  const rawBreakdown = governance.failureTypeBreakdown ?? {};
  for (const [internalType, count] of Object.entries(rawBreakdown)) {
    if (count > 0) {
      failureCases.push({
        failureType: toPlainLabel(internalType),
        count,
        rate: pct(count / total),
        handlingNarrative:
          FAILURE_HANDLING_NARRATIVES[internalType] ?? DEFAULT_HANDLING_NARRATIVE,
      });
    }
  }

  // Also cover the three named counters if failureTypeBreakdown was not provided
  if (failureCases.length === 0) {
    if (governance.overCertificationCount > 0) {
      failureCases.push({
        failureType: "Over-certification",
        count: governance.overCertificationCount,
        rate: pct(governance.overCertificationCount / total),
        handlingNarrative: FAILURE_HANDLING_NARRATIVES["over_certification"],
      });
    }
    if (governance.underCertificationCount > 0) {
      failureCases.push({
        failureType: "Under-certification",
        count: governance.underCertificationCount,
        rate: pct(governance.underCertificationCount / total),
        handlingNarrative: FAILURE_HANDLING_NARRATIVES["under_certification"],
      });
    }
    if (governance.incorrectWithholdCount > 0) {
      failureCases.push({
        failureType: "Incorrect withhold",
        count: governance.incorrectWithholdCount,
        rate: pct(governance.incorrectWithholdCount / total),
        handlingNarrative: FAILURE_HANDLING_NARRATIVES["incorrect_withhold"],
      });
    }
  }

  return {
    governanceAccuracyRate: pct(governance.passRate),
    totalFixturesBasis: total,
    failureCases,
  };
}

function buildOutputQuality(
  quality: DecisionQualityLayer | null,
): ExternalOutputQualitySection | null {
  if (!quality || quality.totalScoredOutputs === 0) return null;
  return {
    meanCompositeScore: quality.meanCompositeScore.toFixed(2),
    highQualityRate: pct(quality.highQualityRate),
    totalScoredOutputsBasis: quality.totalScoredOutputs,
  };
}

function buildComparativeAnalysis(
  rc: RuntimeContributionReport | null,
  pref: PreferenceBatchResult | null,
): ExternalComparativeAnalysisSection | null {
  if (!rc && !pref) return null;

  const compositeDeltaMean = rc?.compositeMeanDelta ?? 0;
  const comparativeSetSize = rc?.sampleSize ?? pref?.summary.total ?? 0;

  const dimensionDeltas: ExternalComparativeAnalysisSection["dimensionDeltas"] =
    rc?.dimensions.map((d) => ({
      dimension: d.dimension,
      label: d.label,
      delta: signedFixed(d.meanDelta),
      direction: deltaDirection(d.meanDelta),
    })) ?? [];

  let preferenceWinRate = "N/A";
  if (pref && pref.summary.total > 0) {
    preferenceWinRate = pct(pref.summary.bWinRate);
  }

  return {
    dimensionDeltas,
    compositeDeltaMean: signedFixed(compositeDeltaMean),
    compositeDeltaDirection: deltaDirection(compositeDeltaMean),
    preferenceWinRate,
    comparativeSetSize,
    qualifier: MANDATORY_QUALIFIER,
  };
}

function buildDecisionTrace(
  quality: DecisionQualityLayer | null,
): ExternalDecisionTraceSection | null {
  const dtc = quality?.decisionTraceCompleteness;
  if (!dtc || dtc.totalTraces === 0) return null;
  return {
    highCompletenessRate: pct(dtc.highCompletenessRate),
    meanCompletenessScore: dtc.meanCompletenessScore.toFixed(2),
    totalTracesBasis: dtc.totalTraces,
  };
}

function buildConfidenceCalibration(
  calibration: ConfidenceCalibrationReport | null,
): ExternalConfidenceCalibrationSection | null {
  if (!calibration || calibration.n < 5) return null;
  return {
    pearsonR: calibration.pearsonR.toFixed(3),
    calibrationRating: calibration.calibrationRating,
    observationsBasis: calibration.n,
  };
}

// ── ID generation ─────────────────────────────────────────────────────────────

function generateReportId(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${ts}-${rnd}`;
}

// ── Main assembler ────────────────────────────────────────────────────────────

export interface ExternalValidationReportInput {
  reportId?: string;
  reportVersion?: string;
  /** Optionally build from a pre-assembled InternalValidationReport */
  fromInternal?: InternalValidationReport;
  /** Or supply each layer individually */
  executionIntegrity?: ExecutionIntegrityLayer | null;
  governanceCorrectness?: GovernanceCorrectnessLayer | null;
  recoveryEffectiveness?: RecoveryEffectivenessLayer | null;
  decisionQuality?: DecisionQualityLayer | null;
  regressionFingerprints?: RegressionFingerprintsLayer | null;
  runtimeContribution?: RuntimeContributionReport | null;
  comparativePreference?: PreferenceBatchResult | null;
  confidenceCalibration?: ConfidenceCalibrationReport | null;
  /** Phase E: operational resilience data (sourced from InternalValidationReport.operationalResilience) */
  operationalResilience?: ResilienceLayerReport | null;
  /** Phase E: predictive validity data (sourced from InternalValidationReport.predictiveValidity) */
  predictiveValidity?: PredictiveValidityBatchReport | null;
  /** Additional limitation disclosures appended to the standard list */
  additionalLimitations?: string[];
  dataWindowStart?: string;
  dataWindowEnd?: string;
}

export function assembleExternalValidationReport(
  input: ExternalValidationReportInput,
): ExternalValidationReport {
  const reportId = input.reportId ?? generateReportId("EVR");
  const reportVersion = input.reportVersion ?? "1.0";

  // Layer resolution: prefer fromInternal, then direct fields
  const internal = input.fromInternal;
  const execution = internal?.executionIntegrity ?? input.executionIntegrity ?? null;
  const governance = internal?.governanceCorrectness ?? input.governanceCorrectness ?? null;
  const recovery = internal?.recoveryEffectiveness ?? input.recoveryEffectiveness ?? null;
  const quality = internal?.decisionQuality ?? input.decisionQuality ?? null;
  const rc =
    internal?.comparativeAnalysis?.runtimeContribution ??
    input.runtimeContribution ??
    null;
  const pref =
    internal?.comparativeAnalysis?.comparativePreference ??
    input.comparativePreference ??
    null;
  const calibration = internal?.confidenceCalibration ?? input.confidenceCalibration ?? null;
  const resilienceRaw = internal?.operationalResilience ?? input.operationalResilience ?? null;
  const pvRaw = internal?.predictiveValidity ?? input.predictiveValidity ?? null;

  const dataWindowStart = input.dataWindowStart ?? internal?.dataWindow.start ?? null;
  const dataWindowEnd = input.dataWindowEnd ?? internal?.dataWindow.end ?? null;

  const limitationItems = [
    ...STANDARD_LIMITATIONS,
    ...(input.additionalLimitations ?? []),
  ];

  return {
    reportId,
    reportVersion,
    audience: "external",
    systemName: "RESONANCE",
    generatedAt: new Date().toISOString(),
    dataWindow: { start: dataWindowStart, end: dataWindowEnd },
    operationalReliability: buildOperationalReliability(execution, recovery),
    governanceAccuracy: buildGovernanceAccuracy(governance),
    outputQuality: buildOutputQuality(quality),
    comparativeAnalysis: buildComparativeAnalysis(rc, pref),
    decisionTraceCompleteness: buildDecisionTrace(quality),
    confidenceCalibration: buildConfidenceCalibration(calibration),
    operationalResilience: buildOperationalResilienceSection(resilienceRaw),
    predictiveValidity: buildPredictiveValiditySection(pvRaw),
    limitations: { items: limitationItems },
    methodologyNote: METHODOLOGY_NOTE,
  };
}

// ── Phase E sanitized section builders ────────────────────────────────────────

function buildOperationalResilienceSection(
  raw: ResilienceLayerReport | null,
): ExternalOperationalResilienceSection | null {
  if (!raw) return null;
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
  return {
    recoveryAttemptRate: pct(raw.recoveryAttemptRate),
    recoverySuccessRate: pct(raw.recoverySuccessRate),
    userVisibleDegradationRate: pct(raw.userVisibleDegradationRate),
    scenariosBasis: raw.totalScenarioRuns,
    methodologySummary:
      "Deterministic provider failure scenarios were injected into each fixture run. " +
      "The system had no prior knowledge of which scenario was active. " +
      "Recovery attempt rate measures how often the system detected the failure and " +
      "engaged a recovery mechanism. Recovery success rate measures how often recovery " +
      "produced a publishable output. User-visible degradation rate captures cases " +
      "where output was withheld or quality fell by more than half a composite point.",
  };
}

function buildPredictiveValiditySection(
  raw: PredictiveValidityBatchReport | null,
): ExternalPredictiveValiditySection | null {
  if (!raw || raw.totalRuns === 0) return null;
  return {
    meanCompositeScore: raw.meanCompositeScore.toFixed(2),
    aboveThresholdRate: `${(raw.aboveThresholdRate * 100).toFixed(1)}%`,
    fixtureBasis: raw.totalRuns,
    dimensionSummary:
      "Predictive Validity measures whether outputs would help users make better decisions, " +
      "evaluated on five dimensions: identification of critical decision variables, " +
      "avoidance of irrelevant variables, provision of an executable next step, " +
      "action-enabling uncertainty expression, and discrimination between options. " +
      "Each dimension is scored 1–5 by an independent judge; a composite score of 3.5 " +
      "or above is considered practically helpful.",
  };
}

// ── Plain-text executive summary renderer ─────────────────────────────────────

export function renderExternalReportSummary(report: ExternalValidationReport): string {
  const lines: string[] = [];

  lines.push(`=== RESONANCE EXTERNAL VALIDATION REPORT ${report.reportId} ===`);
  lines.push(`Version: ${report.reportVersion} | Generated: ${report.generatedAt}`);
  lines.push("");

  if (report.operationalReliability) {
    const or = report.operationalReliability;
    lines.push("── Section 1: Did the runtime execute correctly? ──");
    lines.push(`  Primary path completion rate: ${or.primaryPathCompletionRate}`);
    lines.push(`  Recovery success rate: ${or.recoverySuccessRate}`);
    lines.push(`  Emergency fallback rate: ${or.emergencyFallbackRate}`);
    lines.push(`  Basis: ${or.totalSessionsBasis} sessions`);
    lines.push("");
  }

  if (report.governanceAccuracy) {
    const ga = report.governanceAccuracy;
    lines.push("── Section 2: Did governance make correct decisions? ──");
    lines.push(`  Governance accuracy rate: ${ga.governanceAccuracyRate}`);
    lines.push(`  Basis: ${ga.totalFixturesBasis} evaluated fixtures`);
    if (ga.failureCases.length > 0) {
      lines.push("  Failure cases and handling:");
      ga.failureCases.forEach((fc) => {
        lines.push(`    [${fc.failureType}] count=${fc.count} (${fc.rate})`);
        lines.push(`      Handling: ${fc.handlingNarrative.slice(0, 200)}`);
      });
    } else {
      lines.push("  No failure cases recorded in this evaluation set.");
    }
    lines.push("");
  }

  if (report.outputQuality) {
    const oq = report.outputQuality;
    lines.push("── Section 3: Output Quality ──");
    lines.push(`  Mean composite score: ${oq.meanCompositeScore}/5`);
    lines.push(`  High quality rate (≥4.0/5): ${oq.highQualityRate}`);
    lines.push(`  Basis: ${oq.totalScoredOutputsBasis} independently scored outputs`);
    lines.push("");
  }

  if (report.comparativeAnalysis) {
    const ca = report.comparativeAnalysis;
    lines.push("── Section 4: Did the runtime improve on the base model? ──");
    ca.dimensionDeltas.forEach((d) => {
      lines.push(`  ${d.label}: ${d.delta} (${d.direction})`);
    });
    lines.push(`  Composite delta: ${ca.compositeDeltaMean} (${ca.compositeDeltaDirection})`);
    lines.push(`  Preference win rate (blind evaluation): ${ca.preferenceWinRate}`);
    lines.push(`  Comparison set size: ${ca.comparativeSetSize}`);
    lines.push(`  ${ca.qualifier}`);
    lines.push("");
  }

  if (report.decisionTraceCompleteness) {
    const dtc = report.decisionTraceCompleteness;
    lines.push("── Section 5: Can decisions be reconstructed? ──");
    lines.push(`  High completeness rate: ${dtc.highCompletenessRate}`);
    lines.push(`  Mean completeness score: ${dtc.meanCompletenessScore}`);
    lines.push(`  Basis: ${dtc.totalTracesBasis} traces`);
    lines.push("");
  }

  if (report.confidenceCalibration) {
    const cc = report.confidenceCalibration;
    lines.push("── Section 6: Confidence Calibration ──");
    lines.push(`  Calibration rating: ${cc.calibrationRating}`);
    lines.push(`  Pearson r (confidence expression vs. governance correctness): ${cc.pearsonR}`);
    lines.push(`  Basis: ${cc.observationsBasis} observations`);
    lines.push("");
  }

  if (report.operationalResilience) {
    const or = report.operationalResilience;
    lines.push("── Section 7: Does the runtime recover from provider failures? ──");
    lines.push(`  Recovery attempt rate: ${or.recoveryAttemptRate}`);
    lines.push(`  Recovery success rate: ${or.recoverySuccessRate}`);
    lines.push(`  User-visible degradation rate: ${or.userVisibleDegradationRate}`);
    lines.push(`  Scenario runs: ${or.scenariosBasis}`);
    lines.push("");
  }

  if (report.predictiveValidity) {
    const pv = report.predictiveValidity;
    lines.push("── Section 8: Would these outputs help users make better decisions? ──");
    lines.push(`  Mean Predictive Validity score: ${pv.meanCompositeScore}/5`);
    lines.push(`  Above "practically helpful" threshold (≥3.5): ${pv.aboveThresholdRate}`);
    lines.push(`  Basis: ${pv.fixtureBasis} evaluated outputs`);
    lines.push("");
  }

  lines.push("── Section 9: Limitations ──");
  report.limitations.items.forEach((item, i) => {
    lines.push(`  ${i + 1}. ${item}`);
  });
  lines.push("");

  lines.push("── Methodology ──");
  lines.push(`  ${report.methodologyNote}`);

  return lines.join("\n");
}
