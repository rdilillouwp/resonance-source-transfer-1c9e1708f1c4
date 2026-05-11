import { Square } from "lucide-react";
import type { RunState, ComparisonGroupStatus } from "./types";
import type { EtaResult } from "./shared-ui";

export function TelemetryConsole({ runState, completedCount, totalPhases, elapsedSeconds, provider, outputStatus, finalStatus, comparisonGroupStatus }: {
  runState: RunState;
  completedCount: number;
  totalPhases: number;
  elapsedSeconds?: number;
  provider?: string;
  outputStatus?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  finalStatus?: string | null;
  comparisonGroupStatus?: ComparisonGroupStatus | null;
}) {
  const isRunning = runState === "running";
  const isComplete = runState === "completed";
  const isLocked = runState === "hardlocked";
  const isIdle = runState === "idle" || runState === "error";

  const isFullyDelivered = outputStatus === "delivered";
  const isHonestComplete = isComplete && isFullyDelivered;

  const stateLabel = isRunning ? "ANALYZING"
    : isHonestComplete ? "COMPLETE"
    : isComplete && outputStatus === "withheld" ? "WITHHELD"
    : isComplete && outputStatus === "partial" ? "PARTIAL"
    : isComplete && outputStatus === "missing" ? "INCOMPLETE"
    : isLocked ? "BLOCKED" : "READY";
  const stateColor = isRunning ? "rgba(102,240,255,0.85)"
    : isHonestComplete ? "rgba(0,229,255,0.95)"
    : isComplete && !isFullyDelivered ? "rgba(251,191,36,0.85)"
    : isLocked ? "rgba(255,92,92,0.80)" : "rgba(0,229,255,0.88)";
  const protoState = isRunning ? "PROCESSING"
    : isHonestComplete ? "COMPLETE"
    : isComplete && outputStatus === "partial" ? "PARTIAL"
    : isComplete && !isFullyDelivered ? "INCOMPLETE"
    : isLocked ? "ERROR" : "STANDBY";

  const compSessions = comparisonGroupStatus?.sessions ?? null;
  const isActiveComparisonConsole = compSessions != null
    && compSessions.filter(s => s.routePhaseCount > 0).length >= 2;
  const compAgg = isActiveComparisonConsole
    ? compSessions!.reduce(
        (acc, s) => {
          const eff = s.status === "running" ? Math.min(s.completedCount + 1, s.routePhaseCount) : s.completedCount;
          return { completed: acc.completed + eff, total: acc.total + s.routePhaseCount };
        },
        { completed: 0, total: 0 }
      )
    : null;
  const sealCompleted = compAgg && compAgg.total > 0 ? compAgg.completed : (isRunning ? completedCount + 0.5 : completedCount);
  const sealTotal = compAgg && compAgg.total > 0 ? compAgg.total : totalPhases;

  const sealFilled = isIdle || sealTotal <= 0 ? 0 : Math.round(8 * Math.min(1, sealCompleted / sealTotal));

  const fmtTime = (s: number) => {
    if (!Number.isFinite(s) || s < 0) return "--:--";
    const r = Math.round(s);
    return `${String(Math.floor(r / 60)).padStart(2, "0")}:${String(r % 60).padStart(2, "0")}`;
  };

  const stepCompleted = compAgg && compAgg.total > 0 ? compAgg.completed : (isRunning ? Math.min(completedCount + 1, totalPhases) : completedCount);
  const stepTotal = compAgg && compAgg.total > 0 ? compAgg.total : totalPhases;

  const modules = [
    { label: "ENGINE STATUS", value: stateLabel, color: stateColor },
    { label: "ANALYSIS STATE", value: protoState, color: isRunning ? "rgba(102,240,255,0.70)" : "rgba(0,229,255,0.92)" },
    { label: "STEP PROGRESS", value: isIdle ? "READY" : `${stepCompleted} / ${stepTotal}`, color: "rgba(0,229,255,0.62)" },
    { label: "QUALITY", value: "ENFORCED", color: "rgba(0,229,255,0.88)" },
    { label: "RUNTIME", value: elapsedSeconds !== undefined && elapsedSeconds > 0 ? fmtTime(elapsedSeconds) : "ACTIVE", color: "rgba(0,229,255,0.88)" },
  ];

  const sealSegments = Array.from({ length: 8 }, (_, i) => {
    const filled = i < sealFilled;
    return (
      <div key={i} style={{
        width: 6, height: 10, borderRadius: 1,
        background: filled
          ? (isRunning ? "rgba(225,29,72,0.85)" : isComplete ? "rgba(0,229,255,0.88)" : "rgba(0,229,255,0.88)")
          : "rgba(0,229,255,0.10)",
        boxShadow: filled ? `0 0 4px ${isRunning ? "rgba(225,29,72,0.40)" : "rgba(0,229,255,0.38)"}` : "none",
        transition: "background 0.3s ease",
      }} />
    );
  });

  return (
    <div className="shrink-0 flex flex-wrap" role="status" aria-label={`Engine status: ${stateLabel}. Step progress: ${stepCompleted} of ${stepTotal}`} style={{ background: "#06080c", borderTop: "1px solid rgba(0,229,255,0.88)" }}>
      {modules.map(({ label, value, color }) => (
        <div key={label} className="telem-module" style={{ minWidth: 0 }}>
          <div className="text-[12px] sm:text-[12px] font-mono font-semibold uppercase tracking-[0.08em] sm:tracking-[0.16em] mb-0.5 whitespace-nowrap" style={{ color: "rgba(0,229,255,0.90)" }}>
            {label}
          </div>
          <div
            className={`font-mono text-[12px] sm:text-[12px] font-bold whitespace-nowrap ${isRunning ? "animate-telemetry" : ""}`}
            style={{ color, fontFamily: "'JetBrains Mono', monospace", letterSpacing: "0.08em" }}
          >
            {value}
          </div>
        </div>
      ))}
      <div className="telem-module" style={{ minWidth: 0 }} title="Completion seal: fills as analysis progresses">
        <div className="text-[12px] sm:text-[12px] font-mono font-semibold uppercase tracking-[0.08em] sm:tracking-[0.16em] mb-0.5 whitespace-nowrap" style={{ color: "rgba(0,229,255,0.90)" }}>
          SEAL
        </div>
        <div className="flex items-center gap-[2px]">
          {sealSegments}
        </div>
      </div>
    </div>
  );
}

export function EngineTelemetryStrip({ runState, completedCount, totalPhases, elapsedSeconds, provider, executionHash, hasRetried, stopping, onStop, sessionId, etaSecs, synthesizing, outputStatus, finalStatus, comparisonGroupStatus }: {
  runState: RunState;
  completedCount: number;
  totalPhases: number;
  elapsedSeconds: number;
  provider: string;
  executionHash?: string | null;
  hasRetried?: boolean;
  stopping?: boolean;
  onStop?: () => void;
  sessionId?: number | null;
  etaSecs?: EtaResult;
  synthesizing?: boolean;
  outputStatus?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  finalStatus?: string | null;
  comparisonGroupStatus?: ComparisonGroupStatus | null;
}) {
  const isRunning = runState === "running";
  const isComplete = runState === "completed";
  const isLocked = runState === "hardlocked";

  const isFullyDelivered = outputStatus === "delivered";
  const isHonestComplete = isComplete && isFullyDelivered;

  const stateLabel = isRunning ? (synthesizing ? "SYNTHESIZING" : "ANALYZING")
    : isHonestComplete ? "COMPLETE"
    : isComplete && outputStatus === "withheld" ? "WITHHELD"
    : isComplete && outputStatus === "partial" ? "PARTIAL"
    : isComplete && outputStatus === "missing" ? "INCOMPLETE"
    : isLocked ? "BLOCKED" : "READY";
  const stateColor = isRunning ? "rgba(102,240,255,0.85)"
    : isHonestComplete ? "rgba(0,229,255,0.92)"
    : isComplete && !isFullyDelivered ? "rgba(251,191,36,0.85)"
    : isLocked ? "rgba(255,92,92,0.80)" : "rgba(0,229,255,0.95)";

  const compSessions = comparisonGroupStatus?.sessions ?? null;
  const isActiveComparison = compSessions != null
    && compSessions.filter(s => s.routePhaseCount > 0).length >= 2;
  const compStepAggregate = isActiveComparison
    ? compSessions!.reduce(
        (acc, s) => {
          const eff = s.status === "running" ? Math.min(s.completedCount + 1, s.routePhaseCount) : s.completedCount;
          return { completed: acc.completed + eff, total: acc.total + s.routePhaseCount };
        },
        { completed: 0, total: 0 }
      )
    : null;

  const sealCompletedStrip = compStepAggregate && compStepAggregate.total > 0 ? compStepAggregate.completed : (isRunning ? completedCount + 0.5 : completedCount);
  const sealTotalStrip = compStepAggregate && compStepAggregate.total > 0 ? compStepAggregate.total : totalPhases;
  const sealFilled = sealTotalStrip <= 0 ? 0 : Math.round(8 * Math.min(1, sealCompletedStrip / sealTotalStrip));

  const fmtTime = (s: number) => {
    if (!Number.isFinite(s) || s < 0) return "--:--";
    const r = Math.round(s);
    return `${String(Math.floor(r / 60)).padStart(2, "0")}:${String(r % 60).padStart(2, "0")}`;
  };

  const providerShort = provider === "openai" ? "GPT-5" : provider === "anthropic" ? "CLAUDE" : provider === "google" ? "GEMINI" : provider.toUpperCase().slice(0, 6);

  const sep = <span style={{ color: "rgba(0,229,255,0.14)", margin: "0 10px" }}>|</span>;

  const sealSegmentsStrip = Array.from({ length: 8 }, (_, i) => {
    const filled = i < sealFilled;
    return (
      <div key={i} style={{
        width: 5, height: 8, borderRadius: 1,
        background: filled
          ? (isRunning ? "rgba(225,29,72,0.85)" : isComplete ? "rgba(0,229,255,0.88)" : "rgba(0,229,255,0.88)")
          : "rgba(0,229,255,0.10)",
        boxShadow: filled ? `0 0 3px ${isRunning ? "rgba(225,29,72,0.40)" : "rgba(0,229,255,0.38)"}` : "none",
        transition: "background 0.3s ease",
      }} />
    );
  });
  const compStepText = compStepAggregate && compStepAggregate.total > 0
    ? `${compStepAggregate.completed}/${compStepAggregate.total}`
    : null;

  return (
    <div
      className="shrink-0 flex items-center px-3 sm:px-5 py-2 flex-wrap gap-y-1"
      role="status"
      aria-live="polite"
      aria-atomic="false"
      aria-label={`Engine ${stateLabel}. Step ${compStepText ? compStepText.replace("/", " of ") : synthesizing ? `${totalPhases} of ${totalPhases} — synthesizing` : isRunning ? `${Math.min(completedCount + 1, totalPhases)} of ${totalPhases}` : `${completedCount} of ${totalPhases}`}. Elapsed ${elapsedSeconds > 0 ? fmtTime(elapsedSeconds) : "not started"}.`}
      data-testid="telemetry-strip"
      style={{ background: "#06080c", borderTop: "1px solid rgba(0,229,255,0.12)" }}
    >
      <div className="flex items-center flex-wrap gap-y-1 flex-1 min-w-0 overflow-hidden">
        <span className="text-[11px] sm:text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>SYSTEM</span>
        <span className="text-[11px] sm:text-[12px] font-mono font-bold ml-1" style={{ color: stateColor }}>
          {stateLabel}
        </span>
        {sep}
        <span className="text-[11px] sm:text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>STEP</span>
        <span className={`text-[11px] sm:text-[12px] font-mono ml-1 ${isRunning ? "animate-telemetry" : ""}`} style={{ color: "rgba(0,229,255,0.90)" }}>
          {compStepText
            ? compStepText
            : synthesizing ? `${totalPhases}/${totalPhases}`
            : isRunning ? `${Math.min(completedCount + 1, totalPhases)}/${totalPhases}`
            : `${completedCount}/${totalPhases}`}
        </span>
        {sep}
        <span className="text-[11px] sm:text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>TIME</span>
        <span className={`text-[11px] sm:text-[12px] font-mono ml-1 ${isRunning ? "animate-telemetry" : ""}`} style={{ color: "rgba(0,229,255,0.92)" }}>
          {elapsedSeconds > 0 ? fmtTime(elapsedSeconds) : "--:--"}
        </span>
        {isRunning && (etaSecs === "calculating" || etaSecs === "imminent" || (typeof etaSecs === "number" && etaSecs > 0)) && (
          <>
            {sep}
            <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>ETA</span>
            <span className="text-[12px] font-mono ml-1.5 animate-telemetry" data-testid="text-eta" style={{ color: "rgba(0,229,255,0.92)" }}>
              {etaSecs === "calculating" ? "Calculating…" : etaSecs === "imminent" ? "Any moment…" : `~${fmtTime(etaSecs as number)}`}
            </span>
          </>
        )}
        <span className="hidden sm:inline">
          {sep}
          <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>ENGINE</span>
          <span className="text-[12px] font-mono ml-1.5" style={{ color: "rgba(0,229,255,0.92)" }}>{providerShort}</span>
        </span>
        {sep}
        <span className="flex items-center gap-[1.5px]" title="Completion seal: fills as analysis progresses">
          {sealSegmentsStrip}
        </span>
        {sessionId != null && (
          <><span className="hidden sm:inline">{sep}</span><span className="text-[11px] sm:text-[13px] font-mono font-bold uppercase tracking-widest px-1.5 py-0.5 rounded ml-1 sm:ml-0" data-testid="text-session-id" style={{ color: "rgba(0,229,255,1)", background: "rgba(0,229,255,0.08)", border: "1px solid rgba(0,229,255,0.18)" }}>#{sessionId}</span></>
        )}
        {hasRetried && (
          <><span className="hidden sm:inline">{sep}</span><span className="text-[11px] font-mono ml-1" style={{ color: "rgba(251,191,36,0.65)" }}>RETRY</span></>
        )}
      </div>
      {isRunning && onStop && (
        <button
          onClick={onStop}
          disabled={stopping}
          data-testid="button-stop-run"
          aria-label="Stop analysis"
          aria-busy={stopping}
          className="ml-auto flex items-center gap-1.5 text-red-400/70 hover:text-red-400 border border-red-500/30 hover:border-red-500/60 px-2.5 py-1 rounded transition-colors font-mono text-[11px] sm:text-[12px] uppercase tracking-widest shrink-0 disabled:opacity-40 disabled:cursor-not-allowed min-h-[32px]"
        >
          <Square className="w-2.5 h-2.5 fill-current" />
          <span className="hidden sm:inline ml-1">{stopping ? "Stopping…" : "Stop"}</span>
        </button>
      )}
    </div>
  );
}
