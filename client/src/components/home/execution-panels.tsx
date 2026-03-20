import { useState } from "react";
import { Activity, Shield } from "lucide-react";
import { type PhaseTimelineEntry, type ExecutionTraceSignal, type ExecutionProof } from "./types";
import { SystemBundleCard, SystemBundleField } from "./system-mode";

const TRACE_PHASE_NAMES: Record<string, string> = {
  "1": "Content Reading",
  "2": "Structural Examination",
  "3": "Voice & Style Detection",
  "4": "Emotional Tone Calibration",
  "5": "Deep Pattern Scan",
  "6": "Theme & Motif Matching",
  "7": "Perspective Analysis",
  "8": "Fact Cross-Check",
  "9": "Consistency Review",
  "9b": "Evidence Credibility Check",
  "10": "Contextual Reference Mapping",
  "11": "In-Depth Analysis",
  "12": "Idea Flow Tracing",
  "13": "Source Evaluation",
  "14": "Depth & Quality Assessment",
  "15": "Quality Benchmarking",
  "15b": "Signal Combination",
  "16": "Validation Checks",
  "17": "Review Pass",
  "18": "Quality Assurance",
  "19": "Verification Generation",
  "20": "Results Assembly",
  "21": "Final Quality Gate",
  "22": "Weak Point Localization",
  "23": "Residual Signal Extraction",
  "24": "Output Delivery",
  "P1": "Literal Observation Cataloguing",
  "P2": "Symbolic Structure Parsing",
  "P3": "Emotional Tone Mapping",
  "P4": "Experiential Signal Detection",
  "P5": "Identity Layer Detection",
  "P6": "Resonance Mapping",
  "P7": "Readiness Assessment",
  "P8": "Experiential Sequence Analysis",
  "P9": "Psychological Synthesis",
  "P10": "Profile Compilation",
};

function humanizeReason(reason: string): string {
  if (/prerequisite.*has not passed/i.test(reason)) {
    return "Waiting for a prior analysis step to complete";
  }
  if (/dependency.*not met/i.test(reason)) {
    return "Required earlier steps have not finished yet";
  }
  if (/timeout/i.test(reason)) {
    return "This step took longer than expected and was stopped";
  }
  if (/skipped.*not required/i.test(reason) || /not applicable/i.test(reason)) {
    return "This step was not needed for your content";
  }
  if (/skipped.*optional/i.test(reason)) {
    return "This optional step was bypassed";
  }
  if (/hardlock/i.test(reason)) {
    return "A content boundary prevented this step from completing";
  }
  if (/empty.*output/i.test(reason) || /no.*output/i.test(reason)) {
    return "This step did not produce results for your content";
  }
  if (/retry.*exceeded/i.test(reason) || /max.*retries/i.test(reason)) {
    return "Quality standards could not be met after multiple attempts";
  }
  if (/input.*too.*short/i.test(reason) || /insufficient.*input/i.test(reason)) {
    return "Not enough content was available for this analytical step";
  }
  if (/phase_\w+|phase \d+/i.test(reason)) {
    return "Waiting for a prior analysis step to finish";
  }
  return "This step could not complete due to internal validation conditions";
}

function getPhaseGroupSummary(signals: ExecutionTraceSignal[]): string | null {
  const passedIds = new Set(
    signals
      .filter(s => s.status === "PASS")
      .map(s => s.phaseId ? s.phaseId.replace(/^phase_/, "") : String(s.phase))
  );
  const structuralIds = ["1", "2", "3", "4"];
  const deepAnalysisIds = ["5", "6", "7", "8", "9"];
  const synthesisIds = ["10", "11", "12", "13", "14"];
  const validationIds = ["15", "16"];

  const allStructural = structuralIds.every(id => passedIds.has(id));
  const allDeep = deepAnalysisIds.every(id => passedIds.has(id));
  const allSynthesis = synthesisIds.every(id => passedIds.has(id));
  const allValidation = validationIds.every(id => passedIds.has(id));

  if (allValidation) return "All core analysis and validation complete";
  if (allSynthesis) return "Synthesis and integration complete — moving to validation";
  if (allDeep) return "Deep analysis complete — entering synthesis stage";
  if (allStructural) return "Structural analysis complete — beginning deep analysis";
  return null;
}

export function PhaseExecutionTimeline({ phases }: { phases: PhaseTimelineEntry[] }) {
  const stateColor: Record<string, string> = {
    complete: "rgba(0,229,255,0.95)",
    processing: "rgba(0,229,255,0.90)",
    pending: "rgba(255,255,255,0.12)",
    skipped: "rgba(255,255,255,0.06)",
    hardlock: "rgba(255,92,92,0.7)",
    retry: "rgba(225,29,72,0.7)",
  };
  const stateLabel: Record<string, string> = {
    complete: "Done", processing: "Running", pending: "Waiting",
    skipped: "Skipped", hardlock: "Blocked", retry: "Rechecked",
  };

  return (
    <SystemBundleCard title="Step Execution Timeline" icon={Activity}>
      <div className="grid grid-cols-4 sm:grid-cols-7 gap-1">
        {phases.map(p => (
          <div key={p.phaseNumber} className="flex flex-col items-center gap-0.5">
            <div className="w-6 h-6 rounded flex items-center justify-center text-[12px] font-mono font-bold"
              style={{ background: stateColor[p.state] || "rgba(255,255,255,0.08)", color: p.state === "skipped" || p.state === "pending" ? "rgba(255,255,255,0.55)" : "#0a0e14" }}>
              {p.phaseNumber}
            </div>
            <span className="text-[12px] font-mono" style={{ color: stateColor[p.state] || "rgba(255,255,255,0.2)" }}>
              {stateLabel[p.state] || p.state}
            </span>
            {p.retries > 0 && (
              <span className="text-[12px] font-mono" style={{ color: "rgba(225,29,72,0.6)" }}>×{p.retries}</span>
            )}
          </div>
        ))}
      </div>
    </SystemBundleCard>
  );
}

export function ExecutionTracePanel({ signals }: { signals: ExecutionTraceSignal[] }) {
  const statusColors: Record<string, string> = {
    PASS: "rgba(0,229,255,0.95)",
    FAILED: "rgba(255,92,92,0.8)",
    BLOCKED: "rgba(225,29,72,0.7)",
    SKIPPED: "rgba(255,255,255,0.2)",
    PARTIAL: "rgba(139,92,246,0.7)",
  };

  const coreSignals = signals.filter(s => s.pipeline === "core");
  const packagingSignals = signals.filter(s => s.pipeline === "packaging");

  const expectedCoreCount = 16;
  const passedCoreCount = coreSignals.filter(s => s.status === "PASS").length;
  const hasIncompleteCore = passedCoreCount < expectedCoreCount || coreSignals.some(s => s.status !== "PASS" && s.status !== "SKIPPED");

  const coreGroupSummary = getPhaseGroupSummary(coreSignals);

  const normalizePhaseKey = (signal: ExecutionTraceSignal): string => {
    if (signal.phaseId) {
      const normalized = signal.phaseId.replace(/^phase_/, "");
      if (TRACE_PHASE_NAMES[normalized]) return normalized;
    }
    return String(signal.phase);
  };

  const renderSignalRow = (s: ExecutionTraceSignal, idx: number) => {
    const phaseKey = normalizePhaseKey(s);
    const phaseName = TRACE_PHASE_NAMES[phaseKey] || s.phaseName || `Step ${s.phase}`;
    const displayReason = s.blockReason ? humanizeReason(s.blockReason) : s.failureReason ? humanizeReason(s.failureReason) : s.skipReason ? humanizeReason(s.skipReason) : null;

    return (
      <div key={`${s.phaseId}-${s.started}-${idx}`} className="flex flex-col gap-0.5 py-1" style={{ borderBottom: "1px solid rgba(0,229,255,0.04)" }}>
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded flex items-center justify-center text-[12px] font-mono font-bold shrink-0"
            style={{ background: statusColors[s.status] || "rgba(255,255,255,0.08)", color: s.status === "SKIPPED" ? "rgba(255,255,255,0.3)" : "#0a0e14" }}>
            {s.phase}
          </div>
          <span className="text-[12px] font-mono font-bold shrink-0 w-12" style={{ color: statusColors[s.status] || "rgba(255,255,255,0.3)" }}>
            {s.status}
          </span>
          <span className="text-[12px] font-mono text-white/55 flex-1 truncate">{phaseName}</span>
          <span className="text-[12px] font-mono text-white/55 shrink-0">
            {s.dependenciesVerified ? "ok" : "check"}
          </span>
          <span className="text-[12px] font-mono text-white/55 shrink-0">
            {s.finished - s.started}ms
          </span>
        </div>
        {displayReason && (
          <span className="text-[12px] font-mono pl-7 truncate" style={{ color: s.blockReason ? "rgba(225,29,72,0.5)" : s.failureReason ? "rgba(255,92,92,0.5)" : "rgba(255,255,255,0.15)" }}>
            {displayReason}
          </span>
        )}
      </div>
    );
  };

  return (
    <SystemBundleCard title="Step Execution Trace" icon={Activity}>
      {coreSignals.length > 0 && (
        <div>
          <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Core Analysis (1-16)</div>
          {coreSignals.map(renderSignalRow)}
          {coreGroupSummary && (
            <div className="text-[12px] font-mono px-2 py-1.5 mt-1 rounded" style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.12)", color: "rgba(0,229,255,0.7)" }}>
              {coreGroupSummary}
            </div>
          )}
        </div>
      )}
      {packagingSignals.length > 0 && (
        <div className="mt-2">
          <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Quality Assurance (17-21)</div>
          {hasIncompleteCore && (
            <div className="text-[12px] font-mono px-2 py-1 rounded mb-1" style={{ background: "rgba(225,29,72,0.08)", border: "1px solid rgba(225,29,72,0.15)", color: "rgba(225,29,72,0.6)" }}>
              Quality checks running on partial analysis results
            </div>
          )}
          {packagingSignals.map(renderSignalRow)}
        </div>
      )}
      {signals.length === 0 && (
        <div className="text-[12px] font-mono text-white/55">No execution signals recorded yet.</div>
      )}
    </SystemBundleCard>
  );
}

export function ExecutionProofPanel({ proof, integrityScore }: { proof: ExecutionProof; integrityScore?: number }) {
  return (
    <SystemBundleCard title="Verification / Checksums" icon={Shield}>
      <SystemBundleField label="Run ID" value={proof.runId} />
      <SystemBundleField label="Version" value={proof.protocolVersion} />
      <SystemBundleField label="Provider" value={proof.provider} />
      <SystemBundleField label="Input Hash" value={proof.inputHash} />
      <SystemBundleField label="Verification ID" value={proof.executionHash} />
      <SystemBundleField label="Quality Score" value={integrityScore != null ? `${(integrityScore * 100).toFixed(1)}%` : undefined} />
      <SystemBundleField label="Quality Checks" value={String(proof.totalRetries)} />
      <SystemBundleField label="Paused Steps" value={String(proof.hardlocks)} />
      <SystemBundleField label="Result" value={proof.validationResult} />
    </SystemBundleCard>
  );
}
