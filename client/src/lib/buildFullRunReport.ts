// terminal-writer-uniqueness-allow-file: Task #1058 — buildFullRunReport is a
// client-side report builder that READS session columns to construct the
// export view. The client never writes terminal columns.
import type { PublicStatus, RunState as EngineRunState, PhaseTimelineEntry } from "@/components/home/types";
import { toAsciiSafe } from "./export-utils";
import { adaptLegacyRunToSections } from "./normalize-sections";
import { isAnswerCriticalPhase } from "@/components/resonance/wheelConfig";
import { type TerminalAssessment, type DeliveryTier, getDeliveryTierBanner } from "@shared/delivery-tier";

/** Task #674: canonical run result state type. */
import type { TerminalState } from "@shared/terminal-state";
/** @deprecated Task #993 — alias of canonical `TerminalState`. */
export type RunState = TerminalState;
/** @deprecated Use RunState instead. Kept for type compatibility. */
export type RunStateLabel = RunState;

/**
 * Task #674: Compute answerPathComplete and certificationPathComplete from phase trace data.
 * answerPathComplete: true only when ≥1 answer-critical phase exists in the timeline AND all
 *   answer-critical active phases are complete (or skipped). Zero answer-critical phases = NOT complete.
 * certificationPathComplete: true when all non-answer-critical active phases are complete or skipped.
 *   Vacuously true when no certification phases appear in the timeline (they did not run = not blocking).
 * Phases with state "skipped" never block either path.
 */
export function computePathBooleans(phaseTimeline: PhaseTimelineEntry[]): {
  answerPathComplete: boolean;
  certificationPathComplete: boolean;
} {
  if (!phaseTimeline || phaseTimeline.length === 0) {
    return { answerPathComplete: false, certificationPathComplete: false };
  }

  const activePhasesOnly = phaseTimeline.filter(p => p.state !== "skipped");
  if (activePhasesOnly.length === 0) {
    // All phases skipped — answer path has nothing to show; certification trivially clear.
    return { answerPathComplete: false, certificationPathComplete: true };
  }

  const toNum = (p: PhaseTimelineEntry) =>
    typeof p.phaseNumber === "string" ? parseInt(p.phaseNumber, 10) : p.phaseNumber;
  const toId = (p: PhaseTimelineEntry) => (p as { phaseId?: string }).phaseId;

  const answerCritical = activePhasesOnly.filter(p => isAnswerCriticalPhase(toNum(p), toId(p)));
  const certificationPhases = activePhasesOnly.filter(p => !isAnswerCriticalPhase(toNum(p), toId(p)));

  // Answer path: must have ≥1 answer-critical phase AND all of them must be complete/skipped.
  const answerPathComplete = answerCritical.length > 0
    && answerCritical.every(p => p.state === "complete" || p.state === "skipped");

  // Certification path: vacuously complete if no certification phases ran; otherwise all must be done.
  const certificationPathComplete = certificationPhases.length === 0
    || certificationPhases.every(p => p.state === "complete" || p.state === "skipped");

  return { answerPathComplete, certificationPathComplete };
}

/**
 * Task #674: Client-side derivation of the three-state run result label.
 * Mirrors server/lib/runtime/report-state.ts deriveRunState() strict precedence.
 *
 * When reportState (canonical five-field model) is available, it takes precedence over
 * heuristic outputStatus checks. "partial" is never treated as delivered.
 */
export function deriveRunStateLabel(params: {
  integrityScore: number | null;
  qualityGatePassed: boolean | null;
  outputStatus: string | null;
  answerPathComplete: boolean;
  certificationPathComplete: boolean;
  engineRunState: EngineRunState;
  reportState?: {
    releaseStatus: string;
    certificationStatus: string;
    structuralIntegrity?: string;
    runStatus?: string;
    answerQuality?: string;
  } | null;
  /** Task #911 — when present, this canonical assessment is the SOLE
   *  authority for the displayed tier. Heuristic derivation below is
   *  preserved only for the kill-switch-off fallback path. */
  terminalAssessment?: TerminalAssessment | null;
}): RunState {
  const {
    integrityScore,
    qualityGatePassed,
    outputStatus,
    answerPathComplete,
    certificationPathComplete,
    reportState,
    terminalAssessment,
    // engineRunState is accepted for API compatibility but delivery now requires explicit status
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    engineRunState: _engineRunState,
  } = params;
  const score = integrityScore ?? 0;

  // Task #911 — when the canonical assessment is present (kill switch on),
  // it is the SOLE authority. Heuristic logic below is reachable only when
  // the server omitted the assessment (kill switch off / legacy session).
  if (terminalAssessment) {
    return terminalAssessment.delivery_tier;
  }

  const rs = reportState;
  if (rs?.runStatus === "failed") return "withheld";
  if (rs?.answerQuality === "fail") return "withheld";
  if (rs?.structuralIntegrity === "fail") return "withheld";

  // Use canonical releaseStatus when available; fall back to outputStatus heuristic.
  // "partial" and null outputStatus are intentionally NOT treated as delivered.
  const finalAnswerDelivered = rs
    ? (rs.releaseStatus === "released" || rs.releaseStatus === "advisory_only")
    : (outputStatus === "delivered" || outputStatus === "certified");

  if (!finalAnswerDelivered || !answerPathComplete) return "withheld";

  const CERTIFICATION_THRESHOLD = 75;
  const isCertified = rs
    ? (rs.certificationStatus === "certified"
        && certificationPathComplete
        && score >= CERTIFICATION_THRESHOLD)
    : ((qualityGatePassed === true || (qualityGatePassed === null && score >= 70))
        && certificationPathComplete
        && score >= CERTIFICATION_THRESHOLD);

  return isCertified ? "certified" : "advisory";
}

export interface FullRunReportSection {
  label: string;
  content: string;
}

export interface FullRunReportScenarioTrack {
  label: string;
  content: string;
}

export interface FullRunReportProtocolOutput {
  answer: string | null;
  why: string | null;
  mainRisk: string | null;
  confidence: string | null;
  whatToDoNext: string | null;
  additionalSections: FullRunReportSection[];
  scenarioTracks: FullRunReportScenarioTrack[];
  rawOutput: string | null;
}

export interface FullRunReportTraceEntry {
  step: number;
  phaseKey: string;
  label: string;
  status: string;
  retries: number;
  startedAt: string | null;
  durationMs: number | null;
  notes?: string;
}

export interface FullRunReportComparisonDeltaRow {
  dimension: string;
  baseline: string;
  protocol: string;
}

export interface FullRunReportComparison {
  baselineOutput: string | null;
  baselineSummary: string | null;
  protocolOutput: string | null;
  delta: string[];
  deltaTable: FullRunReportComparisonDeltaRow[];
}

export interface FullRunReportScorecardFactor {
  name: string;
  rating: "pass" | "partial" | "fail" | "info";
  notes: string;
}

export interface FullRunReportScorecardDimension {
  name: string;
  score: number;
}

export interface FullRunReportScorecard {
  integrityScore: number | null;
  compositeScore: number | null;
  qualityGatePassed: boolean | null;
  certificationTier: string | null;
  verdict: string | null;
  totalRetries: number;
  dimensions: FullRunReportScorecardDimension[];
  decisiveFactors: FullRunReportScorecardFactor[];
}

export type VerdictClass = "PROTOCOL_WIN" | "BASELINE_WIN" | "TIE_OUTCOME_PROTOCOL_WIN_PROCESS" | "TRUE_TIE" | "INCONCLUSIVE";

export interface ObjectiveProcessMetricScore {
  key: string;
  name: string;
  baselineScore: number;
  protocolScore: number;
  winner: "baseline" | "protocol" | "tie";
  justification: string;
}

export interface ObjectiveOutcomeScore {
  conclusionQuality: number;
  relevance: number;
  clarity: number;
  usefulness: number;
  internalConsistency: number;
  composite: number;
}

export interface ObjectiveProcessScore {
  metrics: ObjectiveProcessMetricScore[];
  composite: number;
}

export interface ObjectiveScoreResult {
  baseline: { outcome: ObjectiveOutcomeScore; process: ObjectiveProcessScore; composite: number };
  protocol: { outcome: ObjectiveOutcomeScore; process: ObjectiveProcessScore; composite: number };
  verdict: VerdictClass;
  outcomeMargin: number;
  processMargin: number;
  compositeMargin: number;
  decisiveFactors: string[];
}

export interface FullRunReportFailureMetadata {
  synthesisFailureReason: string | null;
  synthesisRetryCount: number;
  retryOutcome: "none" | "succeeded" | "failed" | "pending";
  fallbackProvenance: string | null;
  fallbackLabel: string | null;
}

export interface FullRunReport {
  sessionId: number | null;
  createdAt: string;
  analysisType: string;
  model: string;
  runtimeVersion: string;
  durationMs: number | null;
  runState: RunState;
  /** Task #911 — canonical three-tier delivery assessment. Single source
   *  of truth for the displayed banner across every export surface. null
   *  when the server kill switch is off (legacy heuristic in use). */
  terminalAssessment: TerminalAssessment | null;
  /** Task #911 — proposed banner copy for the displayed delivery tier.
   *  Subject to product sign-off before flipping the kill switch on. */
  deliveryTier: DeliveryTier;
  /** Task #992 — canonical Public Outcome attached by the server. When
   *  present this is the authoritative source for the front-page banner
   *  copy and the JSON-block exporters; it collapses every run to one
   *  of three kinds (delivered_certified | delivered_advisory |
   *  withheld_refused). null only on legacy runs (no resolver wired). */
  publicOutcome: {
    kind: "delivered_certified" | "delivered_advisory" | "withheld_refused";
    title: string;
    summary: string;
    advisoryCauses: string[];
    provenanceNote?: string;
    refusalReasonCode?: string | null;
    refusalSummary?: string;
  } | null;
  answerPathComplete: boolean;
  certificationPathComplete: boolean;
  sessionMetadata: {
    prompt: string | null;
    status: string;
    route: string | null;
    executionMode: string;
    integrityScore: number | null;
    qualityGatePassed: boolean | null;
    outputStatus: string | null;
    runId: string | null;
    executionHash: string | null;
    totalRetries: number;
    // Task #672: Hard withhold enforcement
    terminalClass: string | null;
    isHardWithheld: boolean;
    withholdReasonCode: string | null;
    withholdReasonDetail: string | null;
    phaseCompletionRatio: number | null;
    // Task #747: plain-language certification depth for exported reports
    certificationDepth: "full" | "preliminary" | "none" | null;
    certificationStatusLabel: string | null;
    certificationStatusDetail: string | null;
    certificationPendingChecks: string[] | null;
  };
  protocolOutput: FullRunReportProtocolOutput;
  executionTrace: FullRunReportTraceEntry[];
  comparison: FullRunReportComparison;
  scorecard: FullRunReportScorecard;
  objectiveScoreResult?: ObjectiveScoreResult | null;
  // Failure provenance metadata — populated only for failed sessions.
  // Records original synthesis failure reason, retry history, and fallback output provenance.
  failureMetadata?: FullRunReportFailureMetadata | null;
}

function parseProtocolOutput(raw: string | null | undefined): FullRunReportProtocolOutput {
  if (!raw) {
    return { answer: null, why: null, mainRisk: null, confidence: null, whatToDoNext: null, additionalSections: [], scenarioTracks: [], rawOutput: null };
  }

  const KNOWN_SECTIONS: { patterns: RegExp[]; key: keyof Omit<FullRunReportProtocolOutput, "additionalSections" | "scenarioTracks" | "rawOutput"> }[] = [
    { patterns: [/^decision\s*$/i, /^answer\s*$/i], key: "answer" },
    { patterns: [/^why this is the right call\s*$/i, /^why\s*$/i, /^reasoning\s*$/i], key: "why" },
    { patterns: [/^main risk\s*$/i, /^risk\s*$/i, /^primary risk\s*$/i], key: "mainRisk" },
    { patterns: [/^trust line\s*$/i, /^decision signal\s*$/i, /^confidence\s*$/i], key: "confidence" },
    { patterns: [/^what to do next\s*$/i, /^next steps?\s*$/i, /^action\s*$/i], key: "whatToDoNext" },
  ];

  const SKIP_SECTIONS = [/^status strip\s*$/i, /^<!-- depth_preview -->/i];

  const result: FullRunReportProtocolOutput = {
    answer: null, why: null, mainRisk: null, confidence: null, whatToDoNext: null,
    additionalSections: [], scenarioTracks: [], rawOutput: raw,
  };

  // Remove depth preview markers
  const startMarker = "<!-- DEPTH_PREVIEW -->";
  const endMarker = "<!-- /DEPTH_PREVIEW -->";
  let cleanRaw = raw;
  const si = cleanRaw.indexOf(startMarker);
  const ei = cleanRaw.indexOf(endMarker);
  if (si !== -1 && ei !== -1) {
    cleanRaw = (cleanRaw.slice(0, si) + cleanRaw.slice(ei + endMarker.length)).trim();
  }

  // Detect scenario tracks (Scenario A / Scenario B format)
  const scenarioPattern = /^##?\s*scenario\s+[a-z]:?\s*/im;
  if (scenarioPattern.test(cleanRaw)) {
    const trackSplits = cleanRaw.split(/(?=^##?\s*scenario\s+[a-z]:?\s*)/im);
    for (const trackBlock of trackSplits) {
      const firstLine = trackBlock.split("\n")[0]?.trim() || "";
      if (/^##?\s*scenario\s+[a-z]:?\s*/i.test(firstLine)) {
        const label = firstLine.replace(/^#+\s*/, "").trim();
        const content = trackBlock.split("\n").slice(1).join("\n").trim();
        if (content) result.scenarioTracks.push({ label, content: toAsciiSafe(content) });
      }
    }
    if (result.scenarioTracks.length > 0) return result;
  }

  // Parse standard sections by heading
  const blocks = cleanRaw.split(/\n{2,}/);
  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const blockLines = trimmed.split("\n");
    const heading = blockLines[0]?.trim().replace(/^#+\s*/, "") ?? "";
    const content = blockLines.slice(1).join("\n").trim();
    if (!content) continue;

    if (SKIP_SECTIONS.some(p => p.test(heading))) continue;

    let matched = false;
    for (const section of KNOWN_SECTIONS) {
      if (section.patterns.some(p => p.test(heading))) {
        result[section.key] = toAsciiSafe(content);
        matched = true;
        break;
      }
    }
    if (!matched && heading) {
      result.additionalSections.push({ label: toAsciiSafe(heading), content: toAsciiSafe(content) });
    }
  }

  return result;
}

export function buildFullRunReport(params: {
  sessionId: number | null;
  userInput?: string | null;
  status: PublicStatus | null;
  runState: EngineRunState;
  objectiveScoreResult?: ObjectiveScoreResult | null;
}): FullRunReport {
  const { sessionId, userInput, status, runState, objectiveScoreResult } = params;

  const proof = status?.proof ?? null;
  const phaseTimeline = (status?.phaseTimeline ?? []) as PhaseTimelineEntry[];

  const { answerPathComplete, certificationPathComplete } = computePathBooleans(phaseTimeline);

  const startedAt = status?.serverStartedAt ?? null;
  const completedAt = status?.serverCompletedAt ?? null;
  const durationMs = startedAt && completedAt ? completedAt - startedAt : null;

  const protocolRaw = status?.protocolOutput ?? null;
  const protocolOutput = parseProtocolOutput(protocolRaw);

  // ── Execution Trace ─────────────────────────────────────────────────────────
  // Merge phaseTimeline (state/retries) with executionTrace signals (timestamps)
  // keyed by phase index so we can attach startedAt / durationMs per entry.
  const traceSignals = status?.executionTrace ?? [];
  const signalByIndex = new Map<number, typeof traceSignals[number]>();
  for (const sig of traceSignals) {
    signalByIndex.set(sig.phase - 1, sig);
  }

  const executionTrace: FullRunReportTraceEntry[] = phaseTimeline.map((p, i) => {
    const sig = signalByIndex.get(i);
    const sigStartedAt = sig ? new Date(sig.started).toISOString() : null;
    const sigDurationMs = sig ? sig.finished - sig.started : null;
    return {
      step: i + 1,
      phaseKey: String(p.phaseNumber),
      label: p.label ?? `Phase ${p.phaseNumber}`,
      status: p.state,
      retries: p.retries,
      startedAt: sigStartedAt,
      durationMs: sigDurationMs,
    };
  });

  const integrityScore = status?.integrityScore ?? null;
  const qualityGatePassed = status?.qualityGatePassed ?? (integrityScore !== null ? integrityScore >= 70 : null);
  const totalRetries = status?.totalRetries ?? 0;

  const runStateLabel = deriveRunStateLabel({
    integrityScore,
    qualityGatePassed,
    // terminal-write-allow: task-1058 client-side read of column field — projector-fed under V2
    outputStatus: status?.outputStatus ?? null,
    answerPathComplete,
    certificationPathComplete,
    engineRunState: runState,
    reportState: status?.reportState ?? null,
    terminalAssessment: status?.terminalAssessment ?? null,
  });

  // ── Comparison ─────────────────────────────────────────────────────────────
  const baselineOutput = status?.standardOutput ? toAsciiSafe(status.standardOutput) : null;
  const protocolClean = protocolOutput.rawOutput ? toAsciiSafe(protocolOutput.rawOutput) : null;

  const baselineSummary = baselineOutput
    ? baselineOutput.slice(0, 300).replace(/\s+/g, " ").trim() + (baselineOutput.length > 300 ? "…" : "")
    : null;

  const delta: string[] = [];
  const deltaTable: FullRunReportComparisonDeltaRow[] = [];

  if (baselineOutput && protocolClean) {
    if (protocolClean.length > baselineOutput.length * 1.2) {
      delta.push("Protocol output is significantly longer and more detailed than baseline.");
      deltaTable.push({ dimension: "Output Length", baseline: `${baselineOutput.length} chars`, protocol: `${protocolClean.length} chars` });
    } else if (baselineOutput.length > protocolClean.length * 1.2) {
      delta.push("Baseline output is longer; protocol output is more concise.");
      deltaTable.push({ dimension: "Output Length", baseline: `${baselineOutput.length} chars`, protocol: `${protocolClean.length} chars` });
    } else {
      deltaTable.push({ dimension: "Output Length", baseline: `${baselineOutput.length} chars`, protocol: `${protocolClean.length} chars` });
    }
    if (protocolOutput.additionalSections.length > 0) {
      delta.push(`Protocol includes ${protocolOutput.additionalSections.length} additional structured section(s) not present in baseline.`);
      deltaTable.push({ dimension: "Structured Sections", baseline: "None", protocol: `${protocolOutput.additionalSections.length} section(s)` });
    }
    if (protocolOutput.scenarioTracks.length > 0) {
      delta.push(`Protocol output contains ${protocolOutput.scenarioTracks.length} scenario track(s) (Scenario A/B split).`);
      deltaTable.push({ dimension: "Scenario Tracks", baseline: "None", protocol: `${protocolOutput.scenarioTracks.length} track(s)` });
    }
    if (protocolOutput.mainRisk) {
      delta.push("Protocol output includes an explicit risk analysis section.");
      deltaTable.push({ dimension: "Risk Analysis", baseline: "Not present", protocol: "Explicit section" });
    }
    if (protocolOutput.whatToDoNext) {
      delta.push("Protocol output includes a concrete next-steps recommendation.");
      deltaTable.push({ dimension: "Next-Steps Guidance", baseline: "Not structured", protocol: "Explicit section" });
    }
    deltaTable.push({ dimension: "Retries Required", baseline: "0 (baseline is single-pass)", protocol: `${totalRetries}` });
  } else if (protocolClean && !baselineOutput) {
    delta.push("Baseline output not available for this session type.");
  }

  const comparison: FullRunReportComparison = {
    baselineOutput,
    baselineSummary,
    protocolOutput: protocolClean,
    delta,
    deltaTable,
  };

  // ── Scorecard ──────────────────────────────────────────────────────────────
  const completedCount = status?.completedCount ?? 0;
  const routePhaseCount = status?.routePhaseCount ?? 0;
  const outputStatus = status?.outputStatus ?? null;

  // Derive composite score from weighted sub-scores
  const completionRate = routePhaseCount > 0 ? completedCount / routePhaseCount : 1;
  const retryPenalty = Math.max(0, 100 - Math.min(totalRetries * 10, 50));
  const gatePct = qualityGatePassed === null ? null : qualityGatePassed ? 100 : 0;
  const integrityPct = integrityScore ?? 0;
  const compositeScore = Math.round(
    completionRate * 40 + (gatePct !== null ? gatePct * 0.2 : integrityPct * 0.2) + retryPenalty * 0.1 + integrityPct * 0.3,
  );

  // Task #674: Verdict string from proof or derived from canonical three-state runStateLabel.
  // Legacy "Validated Analysis" and "BLOCKED" strings are replaced by the canonical label.
  const verdict = proof?.validationResult ?? runStateLabel;

  // Per-dimension scores from trace signals
  const dimensions: FullRunReportScorecardDimension[] = [];
  if (traceSignals.length > 0) {
    const passCount = traceSignals.filter(s => s.status === "PASS").length;
    const skipCount = traceSignals.filter(s => s.status === "SKIPPED").length;
    const failCount = traceSignals.filter(s => s.status === "FAILED" || s.status === "BLOCKED").length;
    const total = traceSignals.length;
    dimensions.push({ name: "Phase Pass Rate", score: Math.round((passCount / total) * 100) });
    dimensions.push({ name: "Skip Rate", score: Math.round((skipCount / total) * 100) });
    if (failCount > 0) dimensions.push({ name: "Failure Rate", score: Math.round((failCount / total) * 100) });
    const avgDuration = traceSignals.reduce((s, t) => s + (t.finished - t.started), 0) / total / 1000;
    dimensions.push({ name: "Avg Phase Duration (s)", score: Math.round(avgDuration * 10) / 10 });
  }
  if (integrityScore !== null) dimensions.push({ name: "Integrity Score", score: integrityScore });

  const decisiveFactors: FullRunReportScorecardFactor[] = [];

  if (routePhaseCount > 0) {
    const allPassed = completedCount >= routePhaseCount;
    decisiveFactors.push({
      name: "Phase Completion",
      rating: allPassed ? "pass" : completedCount > 0 ? "partial" : "fail",
      notes: `${completedCount} of ${routePhaseCount} phases completed.`,
    });
  }

  decisiveFactors.push({
    name: "Retry Load",
    rating: totalRetries === 0 ? "pass" : totalRetries <= 2 ? "partial" : "fail",
    notes: totalRetries === 0 ? "No retries required — clean execution." : `${totalRetries} retry attempt(s) across all phases.`,
  });

  if (qualityGatePassed !== null) {
    decisiveFactors.push({
      name: "Quality Gate",
      rating: qualityGatePassed ? "pass" : "fail",
      notes: qualityGatePassed ? "Output passed integrity quality gate." : "Output did not meet quality gate threshold.",
    });
  }

  if (outputStatus) {
    decisiveFactors.push({
      name: "Output Delivery",
      rating: outputStatus === "delivered" ? "pass" : outputStatus === "partial" ? "partial" : "fail",
      notes: `Output status: ${outputStatus}.`,
    });
  }

  if (integrityScore !== null) {
    decisiveFactors.push({
      name: "Integrity Score",
      rating: integrityScore >= 85 ? "pass" : integrityScore >= 70 ? "partial" : "fail",
      notes: `Scored ${integrityScore}/100 on structural integrity assessment.`,
    });
  }

  const scorecard: FullRunReportScorecard = {
    integrityScore,
    compositeScore,
    qualityGatePassed,
    // terminal-write-allow: task-1058 client-side read of column field — projector-fed under V2
    certificationTier: status?.certificationTier ?? null,
    verdict,
    totalRetries,
    dimensions,
    decisiveFactors,
  };

  return {
    sessionId,
    createdAt: new Date().toISOString(),
    analysisType: "Full Protocol Analysis",
    model: status?.provider ?? "openai",
    runtimeVersion: proof?.protocolVersion ?? "v1",
    durationMs,
    runState: runStateLabel,
    terminalAssessment: status?.terminalAssessment ?? null,
    deliveryTier: runStateLabel,
    // Task #992 — pass the canonical Public Outcome through unchanged.
    publicOutcome: (status as { publicOutcome?: FullRunReport["publicOutcome"] })?.publicOutcome ?? null,
    answerPathComplete,
    certificationPathComplete,
    sessionMetadata: {
      prompt: userInput ? toAsciiSafe(userInput.slice(0, 2000)) : null,
      status: runState,
      route: routePhaseCount > 0 ? `${routePhaseCount}-phase protocol route` : null,
      executionMode: "Full Protocol Analysis",
      integrityScore,
      qualityGatePassed,
      // terminal-write-allow: task-1058 client-side read of column field — projector-fed under V2
      outputStatus: status?.outputStatus ?? null,
      runId: proof?.runId ?? null,
      executionHash: proof?.executionHash ?? null,
      totalRetries,
      terminalClass: status?.terminalClass ?? null,
      isHardWithheld: !!(status?.isHardWithheld),
      withholdReasonCode: status?.withholdReasonCode ?? null,
      withholdReasonDetail: status?.withholdReasonDetail ?? null,
      phaseCompletionRatio: status?.phaseCompletionRatio ?? null,
      // Task #747: surface plain-language certification depth in exports
      certificationDepth: status?.certificationDepth ?? null,
      certificationStatusLabel: status?.certificationStatusLabel ?? null,
      certificationStatusDetail: status?.certificationStatusDetail ?? null,
      certificationPendingChecks: status?.certificationPendingChecks ?? null,
    },
    protocolOutput,
    executionTrace,
    comparison,
    scorecard,
    objectiveScoreResult: objectiveScoreResult ?? null,
    // failureMetadata: populated for any session with synthesis failure or retry history.
    // Includes original failure reason (server preserves it from before retries overwrite it),
    // retry count and outcome (computed from audit events server-side), and fallback provenance.
    failureMetadata: (() => {
      const retryCount = status?.synthesisRetryCount ?? 0;
      const hasSynthesisFailure = !!(status?.synthesisFailureReason);
      const hasRetryHistory = retryCount > 0;
      if (runState !== "failed" && !hasSynthesisFailure && !hasRetryHistory) return null;
      // Use server-computed retryOutcome (from audit events — accurate for all session states).
      const retryOutcome: FullRunReportFailureMetadata["retryOutcome"] =
        (status?.synthesisRetryOutcome as FullRunReportFailureMetadata["retryOutcome"]) ?? "none";
      return {
        synthesisFailureReason: status?.synthesisFailureReason ?? null,
        synthesisRetryCount: retryCount,
        retryOutcome,
        fallbackProvenance: status?.emergencyFallbackOutput ? "phase_outputs_or_emergency_recovery" : null,
        fallbackLabel: status?.emergencyFallbackLabel ?? null,
      } satisfies FullRunReportFailureMetadata;
    })(),
  };
}

// ── Canonical .txt exporter ───────────────────────────────────────────────────
// Converts a FullRunReport to the resonance-report-*.txt text format.
// This is the single source of truth for the .txt export path.
export function buildTxtFromReport(report: FullRunReport): string {
  const SEP = "=================================================================";
  const SEP_THIN = "-----------------------------------------------------------------";
  const lines: string[] = [];

  lines.push(SEP);
  lines.push("RESONANCE - FULL RUN REPORT");
  lines.push(SEP);
  lines.push("");
  lines.push("=== SESSION HEADER ===");
  lines.push("");
  lines.push(`Session ID:        ${report.sessionId ?? "—"}`);
  lines.push(`Generated:         ${report.createdAt}`);
  lines.push(`Analysis Type:     ${report.analysisType}`);
  lines.push(`Execution Mode:    ${report.sessionMetadata.executionMode}`);
  if (report.sessionMetadata.route) lines.push(`Route:             ${report.sessionMetadata.route}`);
  lines.push(`Status:            ${report.sessionMetadata.status.toUpperCase()}`);
  if (report.sessionMetadata.runId) lines.push(`Run ID:            ${report.sessionMetadata.runId}`);
  if (report.sessionMetadata.executionHash) lines.push(`Execution Hash:    ${report.sessionMetadata.executionHash}`);
  lines.push(`Model/Provider:    ${report.model}`);
  lines.push(`Runtime Version:   ${report.runtimeVersion}`);
  if (report.durationMs !== null) lines.push(`Total Duration:    ${report.durationMs >= 60000 ? `${Math.floor(report.durationMs / 60000)}m ${Math.round((report.durationMs % 60000) / 1000)}s` : `${(report.durationMs / 1000).toFixed(1)}s`}`);
  lines.push(`Total Retries:     ${report.sessionMetadata.totalRetries}`);
  if (report.sessionMetadata.integrityScore !== null) lines.push(`Integrity Score:   ${report.sessionMetadata.integrityScore}/100`);
  if (report.sessionMetadata.qualityGatePassed !== null) lines.push(`Quality Gate:      ${report.sessionMetadata.qualityGatePassed ? "PASS" : "FAIL"}`);
  if (report.sessionMetadata.outputStatus) lines.push(`Output Status:     ${report.sessionMetadata.outputStatus.toUpperCase()}`);
  lines.push("");

  // ── Public Outcome (Task #992) ─────────────────────────────────────────────
  // Canonical three-kind collapse: delivered_certified | delivered_advisory
  // | withheld_refused. When present, this block is the authoritative
  // user-facing summary of the run and is rendered ABOVE the legacy tier
  // block so every export surface leads with the same copy as the seal.
  if (report.publicOutcome) {
    lines.push("=== PUBLIC OUTCOME ===");
    lines.push("");
    lines.push(`Kind:    ${report.publicOutcome.kind}`);
    lines.push(`Title:   ${report.publicOutcome.title}`);
    lines.push(`Summary: ${report.publicOutcome.summary}`);
    if (report.publicOutcome.advisoryCauses.length > 0) {
      lines.push(`Causes:  ${report.publicOutcome.advisoryCauses.join(", ")}`);
    }
    if (report.publicOutcome.provenanceNote) {
      lines.push(`Provenance: ${report.publicOutcome.provenanceNote}`);
    }
    if (report.publicOutcome.kind === "withheld_refused") {
      if (report.publicOutcome.refusalReasonCode) {
        lines.push(`Refusal Code:    ${report.publicOutcome.refusalReasonCode}`);
      }
      if (report.publicOutcome.refusalSummary) {
        lines.push(`Refusal Summary: ${report.publicOutcome.refusalSummary}`);
      }
    }
    lines.push("");
  }

  // ── Delivery Tier (Task #911) ───────────────────────────────────────────────
  // Canonical three-tier classification (Task #993): certified / advisory / withheld.
  // Sourced from the same TerminalAssessment that drives the seal and PDF so
  // every export surface displays identical tier + banner copy.
  if (report.terminalAssessment) {
    const banner = getDeliveryTierBanner(report.terminalAssessment.delivery_tier);
    lines.push("=== DELIVERY TIER ===");
    lines.push("");
    lines.push(`Tier:    ${report.terminalAssessment.delivery_tier}`);
    lines.push(`Status:  ${banner.headline}`);
    lines.push(`Detail:  ${banner.explanation}`);
    lines.push(`Usable Answer:        ${report.terminalAssessment.usable_answer_exists ? "Yes" : "No"}`);
    lines.push(`Certification Passed: ${report.terminalAssessment.certification_passed ? "Yes" : "No"}`);
    lines.push("");
  }

  // ── Certification Status (Task #747) ───────────────────────────────────────
  // Plain-language certification depth: "Fully certified" vs "Preliminary — …"
  // vs "Not certified", with optional pending-checks line.
  if (report.sessionMetadata.certificationStatusLabel) {
    lines.push("=== CERTIFICATION STATUS ===");
    lines.push("");
    lines.push(report.sessionMetadata.certificationStatusLabel);
    if (report.sessionMetadata.certificationStatusDetail) {
      lines.push(report.sessionMetadata.certificationStatusDetail);
    }
    const pending = report.sessionMetadata.certificationPendingChecks;
    if (pending && pending.length > 0) {
      lines.push(`Pending checks: ${pending.join(", ")}`);
    }
    lines.push("");
  }

  // ── User Input ─────────────────────────────────────────────────────────────
  lines.push("=== USER INPUT ===");
  lines.push("");
  lines.push(report.sessionMetadata.prompt ?? "[No input recorded]");
  lines.push("");

  // ── Protocol Output ────────────────────────────────────────────────────────
  // Hard-withhold gate (Task #672): suppress all narrative content for hard-withheld sessions.
  if (report.sessionMetadata.isHardWithheld) {
    lines.push("=== HARD WITHHOLD ===");
    lines.push("");
    lines.push(`Gate:    ${report.sessionMetadata.terminalClass ?? "HARD_WITHHOLD"}`);
    if (report.sessionMetadata.withholdReasonDetail) {
      lines.push(`Reason:  ${report.sessionMetadata.withholdReasonDetail}`);
    }
    if (report.sessionMetadata.terminalClass === "FAILED_PHASE_GATE" && report.sessionMetadata.phaseCompletionRatio !== null) {
      lines.push(`Phase Completion: ${Math.round((report.sessionMetadata.phaseCompletionRatio ?? 0) * 100)}% (minimum required: 70%)`);
    }
    if (report.sessionMetadata.terminalClass === "FAILED_INTEGRITY_GATE" && report.sessionMetadata.integrityScore !== null) {
      lines.push(`Integrity Score: ${report.sessionMetadata.integrityScore}/100 (minimum required: 50)`);
    }
    lines.push("");
    lines.push("Protocol output withheld — session did not meet minimum quality thresholds.");
    lines.push("");
  } else {
  lines.push("=== PROTOCOL OUTPUT ===");
  lines.push("");
  const proto = report.protocolOutput;
  if (proto.scenarioTracks.length > 0) {
    for (const track of proto.scenarioTracks) {
      lines.push(`--- ${track.label} ---`);
      lines.push("");
      lines.push(track.content.trim());
      lines.push("");
    }
  } else {
    // Build canonical normalized section list — runs normalizeSections →
    // coalesceSections → sortNormalizedSections for canonical ordering/labels.
    const normalizedSections = adaptLegacyRunToSections({
      answer:            proto.answer,
      why:               proto.why,
      mainRisk:          proto.mainRisk,
      confidence:        proto.confidence,
      whatToDoNext:      proto.whatToDoNext,
      additionalSections: proto.additionalSections,
    });

    for (const sec of normalizedSections) {
      if (!sec.content) continue;
      lines.push(sec.renderLabel.toUpperCase());
      lines.push(SEP_THIN);
      lines.push(sec.content.trim());
      lines.push("");
    }

    // Fallback: if no structured sections parsed but rawOutput exists, emit it in full.
    // This guarantees the .txt export always contains complete protocol output.
    if (normalizedSections.length === 0 && proto.rawOutput) {
      lines.push("PROTOCOL OUTPUT");
      lines.push(SEP_THIN);
      lines.push(proto.rawOutput.trim());
      lines.push("");
    }
  }
  } // end: !isHardWithheld else block

  if (!report.sessionMetadata.isHardWithheld) {
  // ── Scorecard ──────────────────────────────────────────────────────────────
  lines.push("=== OBJECTIVE SCORECARD ===");
  lines.push("");
  const sc = report.scorecard;
  if (sc.verdict) lines.push(`Verdict:           ${sc.verdict.toUpperCase()}`);
  if (sc.integrityScore !== null) lines.push(`Integrity Score:   ${sc.integrityScore}/100`);
  if (sc.compositeScore !== null) lines.push(`Composite Score:   ${sc.compositeScore}/100`);
  if (sc.qualityGatePassed !== null) lines.push(`Quality Gate:      ${sc.qualityGatePassed ? "PASS" : "FAIL"}`);
  if (sc.certificationTier) lines.push(`Certification:     ${sc.certificationTier.toUpperCase()}`);
  lines.push(`Total Retries:     ${sc.totalRetries}`);
  lines.push("");
  if (sc.decisiveFactors.length > 0) {
    lines.push("Decisive Factors:");
    for (const f of sc.decisiveFactors) {
      lines.push(`  [${f.rating.toUpperCase().padEnd(7)}] ${f.name}: ${f.notes}`);
    }
    lines.push("");
  }
  if (sc.dimensions.length > 0) {
    lines.push("Performance Dimensions:");
    for (const d of sc.dimensions) {
      lines.push(`  ${d.name}: ${d.score}`);
    }
    lines.push("");
  }

  // ── Comparison ─────────────────────────────────────────────────────────────
  const cmp = report.comparison;
  if (cmp.delta.length > 0 || cmp.baselineSummary) {
    lines.push("=== BASELINE vs PROTOCOL COMPARISON ===");
    lines.push("");
    if (cmp.delta.length > 0) {
      lines.push("Key Differences:");
      for (const d of cmp.delta) lines.push(`  • ${d}`);
      lines.push("");
    }
    if (cmp.deltaTable.length > 0) {
      lines.push("Dimension Table:");
      lines.push(SEP_THIN);
      lines.push(`${"Dimension".padEnd(30)} ${"Baseline".padEnd(25)} Protocol`);
      lines.push(SEP_THIN);
      for (const row of cmp.deltaTable) {
        lines.push(`${row.dimension.padEnd(30)} ${row.baseline.padEnd(25)} ${row.protocol}`);
      }
      lines.push("");
    }
    if (cmp.baselineSummary) {
      lines.push("Baseline Summary:");
      lines.push(cmp.baselineSummary);
      lines.push("");
    }
  }
  } // end: !isHardWithheld scorecard+comparison block

  // ── Execution Trace ────────────────────────────────────────────────────────
  lines.push("=== EXECUTION TRACE ===");
  lines.push("");
  if (report.executionTrace.length > 0) {
    lines.push(`${"#".padEnd(4)} ${"Label".padEnd(40)} ${"Status".padEnd(12)} ${"Retries".padEnd(8)} Duration`);
    lines.push(SEP_THIN);
    for (const e of report.executionTrace) {
      const dur = e.durationMs !== null ? (e.durationMs >= 60000 ? `${Math.floor(e.durationMs / 60000)}m ${Math.round((e.durationMs % 60000) / 1000)}s` : `${(e.durationMs / 1000).toFixed(1)}s`) : "—";
      lines.push(`${String(e.step).padEnd(4)} ${e.label.slice(0, 39).padEnd(40)} ${e.status.padEnd(12)} ${String(e.retries).padEnd(8)} ${dur}`);
    }
  } else {
    lines.push("[No phase execution data available]");
  }
  lines.push("");

  // ── Failure Provenance Metadata (populated for failed sessions only) ─────────
  if (report.failureMetadata) {
    const fm = report.failureMetadata;
    lines.push("=== FAILURE PROVENANCE METADATA ===");
    lines.push("");
    if (fm.synthesisFailureReason) {
      lines.push(`Synthesis Failure:   ${fm.synthesisFailureReason}`);
    }
    lines.push(`Retry Attempts:      ${fm.synthesisRetryCount}`);
    lines.push(`Retry Outcome:       ${fm.retryOutcome.toUpperCase()}`);
    if (fm.fallbackLabel) {
      lines.push(`Fallback Source:     ${fm.fallbackLabel}`);
    }
    if (fm.fallbackProvenance) {
      lines.push(`Fallback Provenance: ${fm.fallbackProvenance}`);
    }
    lines.push("");
    lines.push("NOTE: Any fallback output displayed is NOT the final synthesized result.");
    lines.push("");
  }

  lines.push(SEP);
  lines.push("Generated by RESONANCE Protocol Runtime Engine");
  lines.push("This report is the canonical single-source export for this session.");
  lines.push(SEP);

  return lines.join("\n");
}
