import * as fs from "node:fs";
import * as path from "node:path";
import type { ModelId, RubricScoresWithTotal } from "./model-types";
import type {
  BenchmarkFailureStage,
  BenchmarkMethodologyIdentity,
  HistoricalComparisonResult,
  ModelSectionSummary,
  ObservedNumber,
  Observability,
  UnifiedBenchmarkFixture,
  UnifiedBenchmarkManifest,
  UnifiedBenchmarkReport,
  UnifiedCollectedAnswer,
  UnifiedJudgeResult,
} from "./types";
import { UNIFIED_BENCHMARK_SCHEMA_VERSION } from "./types";
import { atomicWriteJson, atomicWriteText, type DurableCompletionRecord } from "./durable-state";

const DIMENSIONS = [
  "usefulness",
  "trustworthiness",
  "specificity",
  "emotional_intelligence",
  "actionability",
  "decisiveness",
  "nuance",
  "after_effect",
] as const;

export function buildUnifiedReport(input: {
  manifest: UnifiedBenchmarkManifest;
  fixtures: UnifiedBenchmarkFixture[];
  answers: UnifiedCollectedAnswer[];
  scores: UnifiedJudgeResult[];
  judgeFailureCount: number;
  baselinePath: string | null;
  durability?: DurableCompletionRecord;
}): UnifiedBenchmarkReport {
  const sections = {
    historical: buildSection("historical", input.fixtures, input.answers, input.scores),
    real_life: buildSection("real_life", input.fixtures, input.answers, input.scores),
  };
  const historicalComparison = buildHistoricalComparison({
    currentMethodology: input.manifest.methodologyIdentity,
    currentScores: sections.historical.models,
    configuredModels: input.manifest.config.models,
    baselinePath: input.baselinePath,
  });

  const deliveryOutcomes = {
    certified: 0,
    advisory: 0,
    withheld: 0,
    failed: 0,
    incomplete: 0,
    unknown: 0,
  };
  const resonanceAnswers = input.answers.filter((answer) => answer.model === "resonance");
  for (const answer of resonanceAnswers) {
    const state = answer.resonance?.publicationState;
    if (state === "certified") deliveryOutcomes.certified += 1;
    else if (state === "advisory") deliveryOutcomes.advisory += 1;
    else if (state === "withheld" || answer.status === "withheld") deliveryOutcomes.withheld += 1;
    else if (answer.status === "failed" || answer.status === "infrastructure_error") deliveryOutcomes.failed += 1;
    else if (answer.status === "incomplete") deliveryOutcomes.incomplete += 1;
    else deliveryOutcomes.unknown += 1;
  }

  const phaseDurations = new Map<string, number[]>();
  const retryMetrics: ObservedNumber[] = [];
  const timeoutMetrics: ObservedNumber[] = [];
  const continuationMetrics: ObservedNumber[] = [];
  const verifierMetrics: ObservedNumber[] = [];
  const repairMetrics: ObservedNumber[] = [];
  const rerunMetrics: ObservedNumber[] = [];
  for (const answer of resonanceAnswers) {
    const diagnostics = answer.resonance;
    if (!diagnostics) continue;
    retryMetrics.push(diagnostics.retryCount);
    timeoutMetrics.push(diagnostics.timeoutCount);
    continuationMetrics.push(diagnostics.continuationCount);
    verifierMetrics.push(diagnostics.semanticVerifierUnavailableCount);
    repairMetrics.push(diagnostics.semanticRepairCount);
    rerunMetrics.push(diagnostics.semanticWholePhaseRerunCount);
    for (const phase of diagnostics.phaseTimings) {
      if (phase.totalDurationMs === null) continue;
      const values = phaseDurations.get(phase.phaseId) ?? [];
      values.push(phase.totalDurationMs);
      phaseDurations.set(phase.phaseId, values);
    }
  }
  const phaseAveragesMs: Record<string, number | null> = {};
  for (const [phaseId, values] of [...phaseDurations.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    phaseAveragesMs[phaseId] = average(values);
  }

  const failures: Record<BenchmarkFailureStage, number> = {
    pre_order: 0,
    kitchen: 0,
    judging: input.judgeFailureCount,
    reporting: 0,
  };
  for (const answer of input.answers) if (answer.failureStage) failures[answer.failureStage] += 1;

  const actualModelsA = new Set<string>();
  const actualModelsB = new Set<string>();
  let authoritativePanels = 0;
  let diagnosticPanels = 0;
  let failedPanels = input.judgeFailureCount;
  for (const panel of input.scores) {
    if (panel.judgeA?.authority.actualModel) actualModelsA.add(panel.judgeA.authority.actualModel);
    if (panel.judgeB?.authority.actualModel) actualModelsB.add(panel.judgeB.authority.actualModel);
    if (panel.authorityStatus === "authoritative") authoritativePanels += 1;
    else if (panel.authorityStatus === "diagnostic") diagnosticPanels += 1;
    else failedPanels += 1;
  }

  const proofBearing = resonanceAnswers.filter((answer) => {
    const proof = answer.resonance?.proof;
    return Boolean(
      proof?.publicationHashVerified === true &&
      proof.publicationLengthVerified === true &&
      proof.publicationIdVerified === true,
    );
  }).length;
  const publicationPresent = resonanceAnswers.filter((answer) => Boolean(answer.resonance?.publicationState)).length;
  const normalPath = resonanceAnswers.filter((answer) => answer.runtimePath === "public_session_api").length;
  const authoritativeJudging = !input.manifest.config.skipJudges &&
    input.scores.length > 0 &&
    input.scores.every((panel) => panel.authorityStatus === "authoritative") &&
    input.judgeFailureCount === 0;

  const retryTotal = sumObserved(retryMetrics);
  const timeoutTotal = sumObserved(timeoutMetrics);
  const continuationTotal = sumObserved(continuationMetrics);
  const verifierTotal = sumObserved(verifierMetrics);
  const repairTotal = sumObserved(repairMetrics);
  const rerunTotal = sumObserved(rerunMetrics);

  return {
    schemaVersion: UNIFIED_BENCHMARK_SCHEMA_VERSION,
    runId: input.manifest.runId,
    generatedAtIso: new Date().toISOString(),
    manifest: input.manifest,
    sections,
    historicalComparison,
    deliveryOutcomes,
    judgeResults: input.scores.map((panel) => ({
      fixtureId: panel.fixtureId,
      section: panel.section,
      category: panel.category,
      repetition: panel.repetition,
      authorityStatus: panel.authorityStatus,
      judgeMode: panel.judgeMode,
      judgeA: panel.judgeA?.authority ?? null,
      judgeB: panel.judgeB?.authority ?? null,
      rankings: {
        judgeA: panel.judgeA?.ranking ?? null,
        judgeB: panel.judgeB?.ranking ?? null,
        consensus: panel.consensusRanking,
      },
      pairwise: {
        judgeA: panel.judgeA?.pairwisePreferences ?? null,
        judgeB: panel.judgeB?.pairwisePreferences ?? null,
        consensus: panel.consensusPairwisePreferences,
      },
      members: panel.panelMembers.map((member) => ({
        model: member.model,
        blindLabel: member.blindLabel,
        answerStatus: member.answerStatus,
        consensusTotal: member.consensus?.total ?? null,
      })),
    })),
    judgeSummary: {
      totalPanels: input.scores.length + input.judgeFailureCount,
      authoritativePanels,
      diagnosticPanels,
      failedPanels,
      actualModelsA: [...actualModelsA].sort(),
      actualModelsB: [...actualModelsB].sort(),
    },
    runtime: {
      totalOrders: resonanceAnswers.length,
      averageOrderDurationMs: average(resonanceAnswers.map((answer) => answer.durationMs)),
      phaseAveragesMs,
      retries: retryTotal.value,
      timeouts: timeoutTotal.value,
      continuations: continuationTotal.value,
      verifierUnavailable: verifierTotal.value,
      semanticRepairs: repairTotal.value,
      wholePhaseReruns: rerunTotal.value,
      observability: {
        retries: retryTotal.observability,
        timeouts: timeoutTotal.observability,
        continuations: continuationTotal.observability,
        verifierUnavailable: verifierTotal.observability,
        semanticRepairs: repairTotal.observability,
        wholePhaseReruns: rerunTotal.observability,
      },
      orders: resonanceAnswers.map((answer) => ({
        fixtureId: answer.fixtureId,
        section: answer.section,
        category: answer.category,
        repetition: answer.repetition,
        status: answer.status,
        durationMs: answer.durationMs,
        publicationState: answer.resonance?.publicationState ?? null,
        terminalStatus: answer.resonance?.terminalStatus ?? null,
        phaseCount: answer.resonance?.phaseTimings.length ?? 0,
        retries: answer.resonance?.retryCount.value ?? null,
        timeouts: answer.resonance?.timeoutCount.value ?? null,
        verifierUnavailable: answer.resonance?.semanticVerifierUnavailableCount.value ?? null,
        wholePhaseReruns: answer.resonance?.semanticWholePhaseRerunCount.value ?? null,
      })),
    },
    failures,
    integrity: {
      resonanceOrders: resonanceAnswers.length,
      normalRuntimePathOrders: normalPath,
      proofBearingTerminalOrders: proofBearing,
      publicationStatePresentOrders: publicationPresent,
      allResonanceOrdersUsedNormalRuntimePath: normalPath === resonanceAnswers.length,
      authoritativeJudging,
    },
    ...(input.durability ? { durability: input.durability } : {}),
  };
}

function buildHistoricalComparison(input: {
  currentMethodology: BenchmarkMethodologyIdentity;
  currentScores: Partial<Record<ModelId, ModelSectionSummary>>;
  configuredModels: ModelId[];
  baselinePath: string | null;
}): HistoricalComparisonResult {
  const deltas: Partial<Record<ModelId, number | null>> = {};
  for (const model of input.configuredModels) deltas[model] = null;
  if (!input.baselinePath) {
    return { status: "no_baseline", baselinePath: null, methodologyMismatches: [], deltas };
  }
  const baseline = loadBaseline(input.baselinePath);
  const mismatches = compareMethodology(input.currentMethodology, baseline.methodologyIdentity);
  if (mismatches.length > 0) {
    return {
      status: "prompt_continuity_only",
      baselinePath: input.baselinePath,
      methodologyMismatches: mismatches,
      deltas,
    };
  }
  for (const model of input.configuredModels) {
    const current = input.currentScores[model]?.averageScore ?? null;
    const previous = baseline.modelScores[model] ?? null;
    deltas[model] = current !== null && previous !== null ? round(current - previous) : null;
  }
  return {
    status: "exact_match",
    baselinePath: input.baselinePath,
    methodologyMismatches: [],
    deltas,
  };
}

export function compareMethodology(
  current: BenchmarkMethodologyIdentity,
  baseline: BenchmarkMethodologyIdentity | null,
): string[] {
  if (!baseline) return ["baseline.methodologyIdentity is missing"];
  const comparisons: Array<[string, unknown, unknown]> = [
    ["version", current.version, baseline.version],
    ["fixtureCatalogHash", current.fixtureCatalogHash, baseline.fixtureCatalogHash],
    ["rubricVersion", current.rubricVersion, baseline.rubricVersion],
    ["rubricHash", current.rubricHash, baseline.rubricHash],
    ["judgePanelIdentity", current.judgePanelIdentity, baseline.judgePanelIdentity],
    ["judgeCalibrationVersion", current.judgeCalibrationVersion, baseline.judgeCalibrationVersion],
    ["judgeCalibrationHash", current.judgeCalibrationHash, baseline.judgeCalibrationHash],
    ["aggregationVersion", current.aggregationVersion, baseline.aggregationVersion],
    ["selectedModelSet", current.selectedModelSet, baseline.selectedModelSet],
    ["repetitionPolicy", current.repetitionPolicy, baseline.repetitionPolicy],
    ["publicOutputCollectionContractVersion", current.publicOutputCollectionContractVersion, baseline.publicOutputCollectionContractVersion],
  ];
  return comparisons
    .filter(([, left, right]) => stableJson(left) !== stableJson(right))
    .map(([field, left, right]) => `${field}: current=${stableJson(left)} baseline=${stableJson(right)}`);
}

function loadBaseline(filePath: string): {
  methodologyIdentity: BenchmarkMethodologyIdentity | null;
  modelScores: Partial<Record<ModelId, number | null>>;
} {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as any;
    const methodologyIdentity = parsed?.manifest?.methodologyIdentity ?? null;
    const modelScores: Partial<Record<ModelId, number | null>> = {};
    for (const [model, summary] of Object.entries(parsed?.sections?.historical?.models ?? {})) {
      modelScores[model as ModelId] = typeof (summary as any)?.averageScore === "number"
        ? (summary as any).averageScore
        : null;
    }
    return { methodologyIdentity, modelScores };
  } catch {
    return { methodologyIdentity: null, modelScores: {} };
  }
}

function buildSection(
  section: "historical" | "real_life",
  fixtures: UnifiedBenchmarkFixture[],
  answers: UnifiedCollectedAnswer[],
  panels: UnifiedJudgeResult[],
): UnifiedBenchmarkReport["sections"]["historical"] {
  const sectionFixtures = fixtures.filter((fixture) => fixture.section === section);
  const sectionAnswers = answers.filter((answer) => answer.section === section);
  const sectionPanels = panels.filter((panel) => panel.section === section);
  const scoredMembers = sectionPanels.flatMap((panel) => panel.panelMembers.map((member) => ({
    model: member.model,
    category: panel.category,
    score: member.consensus,
  })));
  const models = new Set<ModelId>(sectionAnswers.map((answer) => answer.model));
  const modelSummaries: Partial<Record<ModelId, ModelSectionSummary>> = {};
  for (const model of models) {
    const modelAnswers = sectionAnswers.filter((answer) => answer.model === model);
    const modelScores = scoredMembers.filter((member) => member.model === model && member.score !== null);
    const dimensionAverages: Record<string, number | null> = {};
    for (const dimension of DIMENSIONS) {
      dimensionAverages[dimension] = average(modelScores.map((member) => Number(member.score![dimension])));
    }
    modelSummaries[model] = {
      answered: modelAnswers.filter((answer) => answer.status === "answered").length,
      unscored: modelAnswers.filter((answer) => answer.status !== "answered").length,
      averageScore: average(modelScores.map((member) => member.score!.total)),
      dimensionAverages,
      averageDurationMs: average(modelAnswers.map((answer) => answer.durationMs)),
    };
  }

  const categories: Record<string, Partial<Record<ModelId, number | null>>> = {};
  for (const category of new Set(sectionFixtures.map((fixture) => fixture.category))) {
    const byModel: Partial<Record<ModelId, number | null>> = {};
    for (const model of models) {
      byModel[model] = average(
        scoredMembers
          .filter((member) => member.category === category && member.model === model && member.score !== null)
          .map((member) => member.score!.total),
      );
    }
    categories[category] = byModel;
  }
  return { fixtureCount: sectionFixtures.length, models: modelSummaries, categories };
}

export function writeUnifiedReport(outputDir: string, report: UnifiedBenchmarkReport): void {
  fs.mkdirSync(outputDir, { recursive: true });
  atomicWriteJson(path.join(outputDir, "benchmark-report.json"), report);
  atomicWriteText(path.join(outputDir, "BENCHMARK-REPORT.md"), renderMarkdown(report));
}

function renderMarkdown(report: UnifiedBenchmarkReport): string {
  const lines: string[] = [];
  lines.push("# RESONANCE Unified Benchmark Report", "");
  lines.push(`- Run: \`${report.runId}\``);
  lines.push(`- Commit: \`${report.manifest.commitHash}\``);
  lines.push(`- Generated: ${report.generatedAtIso}`);
  lines.push(`- Opening inspection: **${report.manifest.openingInspection.status.toUpperCase()}**`);
  lines.push(`- Every RESONANCE order used the normal restaurant path: **${report.integrity.allResonanceOrdersUsedNormalRuntimePath ? "YES" : "NO"}**`);
  lines.push(`- Judging authority: **${report.integrity.authoritativeJudging ? "AUTHORITATIVE" : "DIAGNOSTIC / FAILED"}**`, "");
  if (report.durability) {
    lines.push(`- Durable logical run: **${report.durability.status.toUpperCase()}**`);
    lines.push(`- Resumed after interruption: **${report.durability.resumed ? "YES" : "NO"}**`, "");
  }

  lines.push("## Section 1 — Historical comparison", "");
  lines.push(`Methodology status: **${report.historicalComparison.status}**`);
  if (report.historicalComparison.methodologyMismatches.length) {
    lines.push("Methodology mismatches:", ...report.historicalComparison.methodologyMismatches.map((value) => `- ${value}`), "");
  }
  lines.push("| Model | Score | Historical delta | Answered | Unscored |", "|---|---:|---:|---:|---:|");
  for (const [model, summary] of Object.entries(report.sections.historical.models)) {
    lines.push(`| ${model} | ${fmt(summary?.averageScore ?? null)} | ${fmtDelta(report.historicalComparison.deltas[model as ModelId] ?? null)} | ${summary?.answered ?? 0} | ${summary?.unscored ?? 0} |`);
  }
  lines.push("", "## Section 2 — Real-life application", "");
  for (const [category, scores] of Object.entries(report.sections.real_life.categories)) {
    lines.push(`### ${category}`, "", "| Model | Score |", "|---|---:|");
    for (const [model, score] of Object.entries(scores)) lines.push(`| ${model} | ${fmt(score)} |`);
    lines.push("");
  }

  lines.push("## Section 3 — Judges", "");
  lines.push(`- Panels: ${report.judgeSummary.totalPanels}`);
  lines.push(`- Authoritative dual-judge panels: ${report.judgeSummary.authoritativePanels}`);
  lines.push(`- Diagnostic panels: ${report.judgeSummary.diagnosticPanels}`);
  lines.push(`- Failed panels: ${report.judgeSummary.failedPanels}`);
  lines.push(`- Judge A actual models: ${report.judgeSummary.actualModelsA.join(", ") || "none"}`);
  lines.push(`- Judge B actual models: ${report.judgeSummary.actualModelsB.join(", ") || "none"}`, "");
  for (const panel of report.judgeResults) {
    lines.push(`### ${panel.fixtureId} / repetition ${panel.repetition}`);
    lines.push(`- Authority: ${panel.authorityStatus}`);
    lines.push(`- Consensus ranking: ${panel.rankings.consensus.join(" > ") || "none"}`);
    for (const member of panel.members) {
      lines.push(`- ${member.blindLabel} → ${member.model}: ${fmt(member.consensusTotal)} (${member.answerStatus})`);
    }
    lines.push("");
  }

  lines.push("## Publication-state distribution", "");
  lines.push(`- Certified: ${report.deliveryOutcomes.certified}`);
  lines.push(`- Advisory: ${report.deliveryOutcomes.advisory}`);
  lines.push(`- Withheld: ${report.deliveryOutcomes.withheld}`);
  lines.push(`- Failed: ${report.deliveryOutcomes.failed}`);
  lines.push(`- Incomplete: ${report.deliveryOutcomes.incomplete}`);
  lines.push(`- Unknown: ${report.deliveryOutcomes.unknown}`, "");

  lines.push("## Runtime", "");
  lines.push(`- Average RESONANCE order: ${fmtMs(report.runtime.averageOrderDurationMs)}`);
  lines.push(`- Retries: ${fmtObserved(report.runtime.retries, report.runtime.observability.retries)}`);
  lines.push(`- Timeouts: ${fmtObserved(report.runtime.timeouts, report.runtime.observability.timeouts)}`);
  lines.push(`- Continuations: ${fmtObserved(report.runtime.continuations, report.runtime.observability.continuations)}`);
  lines.push(`- Verifier unavailable: ${fmtObserved(report.runtime.verifierUnavailable, report.runtime.observability.verifierUnavailable)}`);
  lines.push(`- Semantic repairs: ${fmtObserved(report.runtime.semanticRepairs, report.runtime.observability.semanticRepairs)}`);
  lines.push(`- Whole-phase reruns: ${fmtObserved(report.runtime.wholePhaseReruns, report.runtime.observability.wholePhaseReruns)}`, "");

  lines.push("## Failure location", "");
  lines.push(`- Before order submission: ${report.failures.pre_order}`);
  lines.push(`- During kitchen work: ${report.failures.kitchen}`);
  lines.push(`- During judging: ${report.failures.judging}`);
  lines.push(`- During report assembly: ${report.failures.reporting}`, "");

  lines.push("## Proof and publication integrity", "");
  lines.push(`- RESONANCE orders: ${report.integrity.resonanceOrders}`);
  lines.push(`- Normal runtime-path orders: ${report.integrity.normalRuntimePathOrders}`);
  lines.push(`- Publication identity/hash/length verified: ${report.integrity.proofBearingTerminalOrders}`);
  lines.push(`- Publication state present: ${report.integrity.publicationStatePresentOrders}`, "");
  return `${lines.join("\n")}\n`;
}

function sumObserved(metrics: ObservedNumber[]): { value: number | null; observability: Observability } {
  if (metrics.length === 0 || metrics.some((metric) => metric.observability !== "observable" || metric.value === null)) {
    return { value: null, observability: "not_observable" };
  }
  return { value: metrics.reduce((sum, metric) => sum + (metric.value ?? 0), 0), observability: "observable" };
}

function average(values: number[]): number | null {
  return values.length ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}
function round(value: number): number { return Math.round(value * 100) / 100; }
function fmt(value: number | null | undefined): string { return value == null ? "—" : value.toFixed(2); }
function fmtDelta(value: number | null): string { return value === null ? "—" : `${value >= 0 ? "+" : ""}${value.toFixed(2)}`; }
function fmtMs(value: number | null): string {
  if (value === null) return "—";
  if (value >= 60_000) return `${(value / 60_000).toFixed(2)} min`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)} s`;
  return `${Math.round(value)} ms`;
}
function fmtObserved(value: number | null, observability: Observability): string {
  return observability === "observable" && value !== null ? String(value) : "not observable";
}
function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(",")}}`;
}
