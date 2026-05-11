import { useState } from "react";
import { Activity, Shield, CheckCircle, XCircle, Loader2, Info } from "lucide-react";
import { type PhaseTimelineEntry, type ExecutionTraceSignal, type ExecutionProof } from "./types";
import { SystemBundleCard, SystemBundleField } from "./system-mode";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { PHASE_INFO } from "@shared/constants";

const TRACE_PHASE_NAMES: Record<string, string> = Object.fromEntries(
  Object.entries(PHASE_INFO).map(([k, v]) => [k, v.name])
);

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

  if (allValidation) return "All checks and validation complete";
  if (allSynthesis) return "Synthesis complete. Moving to validation";
  if (allDeep) return "Deep pass complete. Entering synthesis stage";
  if (allStructural) return "Initial pass complete. Beginning deeper scrutiny";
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

export function ExecutionTracePanel({ signals, isAdmin = false }: { signals: ExecutionTraceSignal[]; isAdmin?: boolean }) {
  const statusColors: Record<string, string> = {
    PASS: "rgba(0,229,255,0.95)",
    FAILED: "rgba(255,92,92,0.8)",
    BLOCKED: "rgba(225,29,72,0.7)",
    SKIPPED: "rgba(255,255,255,0.2)",
    PARTIAL: "rgba(139,92,246,0.7)",
  };

  const standardStatusLabels: Record<string, string> = {
    PASS: "Complete",
    FAILED: "Incomplete",
    BLOCKED: "Held",
    SKIPPED: "Not Run",
    PARTIAL: "Partial",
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
    const phaseName = s.phaseName || TRACE_PHASE_NAMES[phaseKey] || `Step ${s.phase}`;
    const displayReason = s.blockReason ? humanizeReason(s.blockReason) : s.failureReason ? humanizeReason(s.failureReason) : s.skipReason ? humanizeReason(s.skipReason) : null;

    return (
      <div key={`${s.phaseId}-${s.started}-${idx}`} className="flex flex-col gap-0.5 py-1" style={{ borderBottom: "1px solid rgba(0,229,255,0.04)" }} data-testid={`trace-signal-${s.phaseId || s.phase}`}>
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded flex items-center justify-center text-[12px] font-mono font-bold shrink-0"
            style={{ background: statusColors[s.status] || "rgba(255,255,255,0.08)", color: s.status === "SKIPPED" ? "rgba(255,255,255,0.3)" : "#0a0e14" }}>
            {s.phase}
          </div>
          <span className="text-[12px] font-mono font-bold shrink-0 w-16" style={{ color: statusColors[s.status] || "rgba(255,255,255,0.3)" }}>
            {isAdmin ? s.status : (standardStatusLabels[s.status] || s.status)}
          </span>
          <span className="text-[12px] font-mono text-white/55 flex-1 truncate">{phaseName}</span>
          {isAdmin && (
            <span className="text-[12px] font-mono text-white/55 shrink-0">
              {s.dependenciesVerified ? "ok" : "check"}
            </span>
          )}
          <span className="text-[12px] font-mono text-white/55 shrink-0">
            {s.finished - s.started}ms
          </span>
        </div>
        {isAdmin && s.stepHash && (
          <span className="text-[10px] font-mono pl-7 truncate" style={{ color: "rgba(0,229,255,0.4)" }} title={s.stepHash} data-testid={`text-step-hash-${s.phaseId || s.phase}`}>
            hash: {s.stepHash}
          </span>
        )}
        {isAdmin && displayReason && (
          <span className="text-[12px] font-mono pl-7 truncate" style={{ color: s.blockReason ? "rgba(225,29,72,0.5)" : s.failureReason ? "rgba(255,92,92,0.5)" : "rgba(255,255,255,0.15)" }}>
            {displayReason}
          </span>
        )}
      </div>
    );
  };

  return (
    <SystemBundleCard title={isAdmin ? "Step Execution Trace" : "Execution Steps"} icon={Activity}>
      {coreSignals.length > 0 && (
        <div>
          <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>{isAdmin ? "Core Analysis (1-16)" : "Analysis Steps"}</div>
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
          <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>{isAdmin ? "Quality Assurance (17-21)" : "Quality Checks"}</div>
          {isAdmin && hasIncompleteCore && (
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
  const [verifyState, setVerifyState] = useState<"idle" | "loading" | "valid" | "invalid">("idle");
  const [verifyDetails, setVerifyDetails] = useState<{ stepCount?: number; failedAtStep?: number | null; reason?: string | null; verifiedAt?: string } | null>(null);

  const handleVerify = async () => {
    if (!proof.hashChain) return;
    setVerifyState("loading");
    setVerifyDetails(null);
    try {
      const response = await fetch("/v1/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chain: proof.hashChain.chain,
          rootHash: proof.hashChain.rootHash,
          steps: proof.hashChain.steps,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setVerifyState("invalid");
        setVerifyDetails({ reason: result.error || `Server error (${response.status})` });
        return;
      }
      setVerifyState(result.valid ? "valid" : "invalid");
      setVerifyDetails(result);
    } catch {
      setVerifyState("invalid");
      setVerifyDetails({ reason: "Failed to reach verification endpoint" });
    }
  };

  return (
    <SystemBundleCard title="Verification / Checksums" icon={Shield}>
      <SystemBundleField label="Run ID" value={proof.runId} />
      <SystemBundleField label="Version" value={proof.protocolVersion} />
      <SystemBundleField label="Provider" value={proof.provider} />
      <SystemBundleField label="Input Hash" value={proof.inputHash} />
      <SystemBundleField label="Verification ID" value={proof.executionHash} />
      {proof.hashChain?.rootHash && (
        <SystemBundleField label="Root Hash" value={proof.hashChain.rootHash} data-testid="text-root-hash" />
      )}
      {proof.hashChain?.chain && proof.hashChain.chain.length > 0 && (
        <SystemBundleField label="Chain Length" value={String(proof.hashChain.chain.length)} data-testid="text-chain-length" />
      )}
      <SystemBundleField label="Completion Progress" value={integrityScore != null ? `${(integrityScore * 100).toFixed(1)}%` : undefined} />
      <SystemBundleField label="Quality Checks" value={String(proof.totalRetries)} />
      <SystemBundleField label="Paused Steps" value={String(proof.hardlocks)} />
      <SystemBundleField label="Result" value={proof.validationResult} />
      {proof.hashChain && (
        <SystemBundleField label="Chain Root" value={proof.hashChain.rootHash.slice(0, 16) + "..."} />
      )}
      {proof.hashChain && (
        <div className="mt-2 pt-2" style={{ borderTop: "1px solid rgba(0,229,255,0.08)" }}>
          <div className="flex items-center gap-2">
            <button
              data-testid="button-verify-proof"
              onClick={handleVerify}
              disabled={verifyState === "loading"}
              className="flex items-center gap-2 px-3 py-1.5 rounded text-[12px] font-mono font-bold transition-colors"
              style={{
                background: verifyState === "valid" ? "rgba(0,229,255,0.15)" : verifyState === "invalid" ? "rgba(255,92,92,0.15)" : "rgba(0,229,255,0.08)",
                border: `1px solid ${verifyState === "valid" ? "rgba(0,229,255,0.3)" : verifyState === "invalid" ? "rgba(255,92,92,0.3)" : "rgba(0,229,255,0.15)"}`,
                color: verifyState === "valid" ? "rgba(0,229,255,0.95)" : verifyState === "invalid" ? "rgba(255,92,92,0.9)" : "rgba(0,229,255,0.7)",
                cursor: verifyState === "loading" ? "wait" : "pointer",
              }}
            >
              {verifyState === "loading" && <Loader2 className="w-3 h-3 animate-spin" />}
              {verifyState === "valid" && <CheckCircle className="w-3 h-3" />}
              {verifyState === "invalid" && <XCircle className="w-3 h-3" />}
              {verifyState === "idle" && <Shield className="w-3 h-3" />}
              {verifyState === "idle" ? "Verify Integrity (Internal)" : verifyState === "loading" ? "Verifying..." : verifyState === "valid" ? "Integrity Verified" : "Verification Failed"}
            </button>
            <Popover>
              <PopoverTrigger asChild>
                <button type="button" className="inline-flex items-center justify-center" aria-label="Verification info" data-testid="tooltip-verify-info">
                  <Info className="w-3 h-3 cursor-help" style={{ color: "rgba(0,229,255,0.4)" }} />
                </button>
              </PopoverTrigger>
              <PopoverContent side="top" className="max-w-[220px] text-[11px] px-3 py-2 border-cyan-500/20 bg-[#0b1018] text-cyan-200/70">
                Confirms internal data integrity by re-checking stored hashes. This is not a third-party validation.
              </PopoverContent>
            </Popover>
          </div>
          {verifyDetails && (
            <div className="mt-1.5 text-[11px] font-mono" style={{ color: verifyState === "valid" ? "rgba(0,229,255,0.6)" : "rgba(255,92,92,0.6)" }}>
              {verifyState === "valid" && (
                <span data-testid="text-verify-success">{verifyDetails.stepCount} steps verified at {verifyDetails.verifiedAt ? new Date(verifyDetails.verifiedAt).toLocaleTimeString() : "now"}</span>
              )}
              {verifyState === "invalid" && (
                <span data-testid="text-verify-failure">
                  {verifyDetails.failedAtStep ? `Failed at step ${verifyDetails.failedAtStep}: ` : ""}
                  {verifyDetails.reason || "Unknown error"}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </SystemBundleCard>
  );
}
