import { useState, useMemo, useRef, useEffect } from "react";
import { Loader2, Square } from "lucide-react";
import type { RunState, PublicStatus, PhaseTimelineEntry } from "./types";
import type { EtaResult } from "./shared-ui";

type StatusBadge = "Running" | "Validating" | "Adjusting" | "Finalizing" | "Complete" | "Interrupted" | "Error";

const SAFE_STEPS = [
  "Understanding input",
  "Evaluating context",
  "Building initial response",
  "Checking structural integrity",
  "Verifying content accuracy",
  "Refining output quality",
  "Cross-referencing patterns",
  "Validating consistency",
  "Applying final adjustments",
  "Preparing results",
];

function deriveBadge(
  runState: RunState,
  completedCount: number,
  routePhaseCount: number,
  totalRetries: number,
  synthesisInProgress: boolean,
): StatusBadge {
  if (runState === "completed") return "Complete";
  if (runState === "hardlocked" || runState === "hardlocked_reviewable") return "Interrupted";
  if (runState === "error" || runState === "knowledge_gap") return "Error";
  if (synthesisInProgress) return "Finalizing";
  if (totalRetries > 0 && completedCount < routePhaseCount * 0.85) return "Adjusting";
  const pct = completedCount / Math.max(routePhaseCount, 1);
  if (pct >= 0.7) return "Validating";
  return "Running";
}

function badgeColor(badge: StatusBadge): string {
  switch (badge) {
    case "Running":    return "rgba(0,229,255,0.90)";
    case "Validating": return "rgba(102,240,255,0.90)";
    case "Adjusting":  return "rgba(251,191,36,0.90)";
    case "Finalizing": return "rgba(0,229,255,0.95)";
    case "Complete":   return "rgba(74,222,128,0.95)";
    case "Interrupted":return "rgba(255,92,92,0.90)";
    case "Error":      return "rgba(255,92,92,0.90)";
  }
}

function deriveActivity(
  completedCount: number,
  routePhaseCount: number,
  totalRetries: number,
  synthesisInProgress: boolean,
  synthesisPassed: boolean,
  phaseTimeline: PhaseTimelineEntry[],
): { id: number; label: string; state: "completed" | "active" | "pending" }[] {
  const totalSteps = Math.max(Math.min(routePhaseCount, SAFE_STEPS.length), 1);
  const stepsPerSafe = Math.max(routePhaseCount / totalSteps, 1);
  const hasActiveRetry = phaseTimeline.some(p => p.state === "retry");
  const hasHardlock = phaseTimeline.some(p => p.state === "hardlock");
  const entries: { id: number; label: string; state: "completed" | "active" | "pending" }[] = [];
  let id = 0;
  for (let i = 0; i < totalSteps; i++) {
    const threshC = Math.floor((i + 1) * stepsPerSafe);
    const threshA = Math.floor(i * stepsPerSafe);
    let state: "completed" | "active" | "pending" = "pending";
    if (completedCount >= threshC) state = "completed";
    else if (completedCount >= threshA) state = "active";
    entries.push({ id: ++id, label: SAFE_STEPS[i], state });
  }
  if (hasActiveRetry && totalRetries > 0) {
    const adjIdx = entries.findIndex(e => e.state === "active");
    if (adjIdx >= 0) entries.splice(adjIdx + 1, 0, { id: ++id, label: "Adjusting for consistency", state: "active" });
  }
  if (synthesisPassed) entries.push({ id: ++id, label: "Synthesizing output", state: "completed" });
  else if (synthesisInProgress) entries.push({ id: ++id, label: "Synthesizing output", state: "active" });
  if (hasHardlock) entries.push({ id: ++id, label: "Analysis interrupted", state: "active" });
  return entries;
}

function fmtMM_SS(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "--:--";
  const r = Math.round(secs);
  return `${String(Math.floor(r / 60)).padStart(2, "0")}:${String(r % 60).padStart(2, "0")}`;
}

interface AnalysisSpineProps {
  runState: RunState;
  status: PublicStatus | null;
  elapsedSeconds: number;
  etaSecs: EtaResult;
  isAdmin: boolean;
  sessionId?: number | null;
  synthesizing?: boolean;
  synthesisPassed?: boolean;
  notifyEmail?: string;
  onNotifyEmailChange?: (email: string) => void;
  stopping: boolean;
  onStop: () => void;
}

export function AnalysisSpine({
  runState,
  status,
  elapsedSeconds,
  etaSecs,
  synthesizing,
  synthesisPassed,
  stopping,
  onStop,
}: AnalysisSpineProps) {
  const [collapsed, setCollapsed] = useState(false);
  const feedRef = useRef<HTMLDivElement>(null);

  const completedCount    = status?.completedCount    ?? 0;
  const routePhaseCount   = status?.routePhaseCount   ?? 1;
  const totalRetries      = status?.totalRetries      ?? 0;
  const synthesisInProg   = synthesizing ?? !!status?.synthesisInProgress;
  const synthDone         = synthesisPassed ?? !!status?.synthesisPassed;
  const phaseTimeline     = (status?.phaseTimeline ?? []) as PhaseTimelineEntry[];

  const badge = useMemo(
    () => deriveBadge(runState, completedCount, routePhaseCount, totalRetries, synthesisInProg),
    [runState, completedCount, routePhaseCount, totalRetries, synthesisInProg],
  );

  const progressPct = useMemo(() => {
    if (routePhaseCount <= 0) return 0;
    if (runState === "completed") return 1;
    if (runState === "running") return Math.min((completedCount + 0.5) / Math.max(routePhaseCount, 1), 1);
    return Math.min(completedCount / Math.max(routePhaseCount, 1), 1);
  }, [completedCount, routePhaseCount, runState]);

  const activity = useMemo(
    () => deriveActivity(completedCount, routePhaseCount, totalRetries, synthesisInProg, synthDone, phaseTimeline),
    [completedCount, routePhaseCount, totalRetries, synthesisInProg, synthDone, phaseTimeline],
  );

  const etaLabel = useMemo(() => {
    if (etaSecs === "calculating") return "…";
    if (etaSecs === "imminent" || etaSecs === 0) return "~0:15";
    if (typeof etaSecs === "number" && etaSecs > 0) return fmtMM_SS(etaSecs);
    return null;
  }, [etaSecs]);

  const elapsedLabel = fmtMM_SS(elapsedSeconds);

  useEffect(() => {
    if (feedRef.current) {
      const el = feedRef.current;
      el.scrollTop = el.scrollHeight;
    }
  }, [activity.length]);

  const bColor = badgeColor(badge);
  const TRACK_H = 200;

  if (collapsed) {
    return (
      <div
        className="flex flex-col items-center gap-3 pt-2 cursor-pointer"
        style={{ width: 24, minWidth: 24 }}
        onClick={() => setCollapsed(false)}
        data-testid="analysis-spine-collapsed"
        title="Expand analysis spine"
      >
        <div style={{ width: 8, height: 8, borderRadius: "50%", background: bColor, boxShadow: `0 0 6px ${bColor}80` }} />
        <div
          style={{
            width: 3, height: TRACK_H, borderRadius: 2,
            background: "rgba(0,229,255,0.06)",
            position: "relative", overflow: "hidden",
          }}
        >
          <div style={{
            position: "absolute", bottom: 0, left: 0, right: 0,
            height: `${progressPct * 100}%`,
            background: `linear-gradient(to top, ${bColor}60, ${bColor})`,
            borderRadius: 2,
            transition: "height 0.6s ease",
          }} />
        </div>
        <span className="font-mono text-[8px] tabular-nums" style={{ color: bColor, writingMode: "vertical-rl" }}>
          {Math.round(progressPct * 100)}%
        </span>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col gap-2"
      style={{ width: 168, minWidth: 168 }}
      data-testid="analysis-spine"
    >
      {/* Header row: STOP + badge */}
      <div className="flex items-center justify-between gap-2 px-1">
        <button
          onClick={onStop}
          disabled={stopping}
          data-testid="spine-stop-button"
          className="flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[9px] uppercase tracking-widest transition-colors"
          style={{
            background: stopping ? "rgba(255,59,48,0.04)" : "rgba(255,59,48,0.08)",
            border: `1px solid ${stopping ? "rgba(255,59,48,0.15)" : "rgba(255,59,48,0.30)"}`,
            color: stopping ? "rgba(255,59,48,0.40)" : "rgba(255,59,48,0.80)",
            cursor: stopping ? "not-allowed" : "pointer",
          }}
        >
          <Square className="w-2.5 h-2.5" />
          {stopping ? "…" : "Stop"}
        </button>
        <span
          className="font-orbitron text-[8px] uppercase tracking-widest px-1.5 py-0.5 rounded"
          style={{
            color: bColor,
            background: `${bColor}12`,
            border: `1px solid ${bColor}25`,
          }}
        >
          {badge}
        </span>
        <button
          onClick={() => setCollapsed(true)}
          className="text-[10px] leading-none"
          style={{ color: "rgba(0,229,255,0.30)", background: "none", border: "none", cursor: "pointer", padding: 0 }}
          title="Collapse"
          data-testid="spine-collapse"
        >
          ›
        </button>
      </div>

      {/* Thermometer + labels */}
      <div className="flex items-stretch gap-2 px-1">
        {/* Elapsed label on left */}
        <div className="flex flex-col justify-between items-end" style={{ minWidth: 28 }}>
          <span className="font-orbitron text-[7px] uppercase tracking-[0.12em]" style={{ color: "rgba(0,229,255,0.35)" }}>
            ELA
          </span>
          <span className="font-mono text-[8.5px] tabular-nums" style={{ color: "rgba(0,229,255,0.75)" }}>
            {elapsedLabel}
          </span>
        </div>

        {/* Thermometer track */}
        <div style={{ position: "relative", flex: 1, height: TRACK_H }}>
          {/* Background track */}
          <div style={{
            position: "absolute", inset: 0,
            borderRadius: 4,
            background: "rgba(0,229,255,0.05)",
            border: "1px solid rgba(0,229,255,0.10)",
            overflow: "hidden",
          }}>
            {/* Phase ticks */}
            {Array.from({ length: routePhaseCount - 1 }, (_, i) => {
              const pct = ((i + 1) / routePhaseCount) * 100;
              return (
                <div key={i} style={{
                  position: "absolute",
                  bottom: `${pct}%`,
                  left: 0, right: 0,
                  height: 1,
                  background: "rgba(0,229,255,0.08)",
                }} />
              );
            })}
            {/* Fill */}
            <div style={{
              position: "absolute",
              bottom: 0, left: 0, right: 0,
              height: `${progressPct * 100}%`,
              background: `linear-gradient(to top, rgba(0,80,100,0.80) 0%, ${bColor}90 100%)`,
              borderRadius: "0 0 4px 4px",
              transition: "height 0.6s ease",
            }} />
            {/* Glow tip */}
            {runState === "running" && (
              <div style={{
                position: "absolute",
                bottom: `${progressPct * 100}%`,
                left: 0, right: 0,
                height: 3,
                background: bColor,
                boxShadow: `0 0 6px ${bColor}, 0 0 12px ${bColor}60`,
                transform: "translateY(50%)",
              }} />
            )}
          </div>

          {/* Step counter centered */}
          <div style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            zIndex: 2,
          }}>
            <span className="font-orbitron text-[8px] tabular-nums" style={{ color: "rgba(0,229,255,0.50)" }}>
              {completedCount}/{routePhaseCount}
            </span>
          </div>
        </div>

        {/* ETA label on right */}
        <div className="flex flex-col justify-between items-start" style={{ minWidth: 28 }}>
          <span className="font-orbitron text-[7px] uppercase tracking-[0.12em]" style={{ color: "rgba(0,229,255,0.35)" }}>
            ETA
          </span>
          {etaLabel && (
            <span className="font-mono text-[8.5px] tabular-nums" style={{ color: "rgba(0,229,255,0.60)" }}>
              {etaLabel}
            </span>
          )}
        </div>
      </div>

      {/* Activity feed */}
      <div
        ref={feedRef}
        className="flex flex-col gap-0.5 overflow-y-auto"
        style={{ maxHeight: 120, scrollbarWidth: "none" }}
        data-testid="spine-activity-feed"
      >
        {activity.slice(-8).map(entry => (
          <div
            key={entry.id}
            className="flex items-center gap-1.5 px-1"
            style={{ opacity: entry.state === "pending" ? 0.25 : 1 }}
          >
            {entry.state === "completed" ? (
              <div style={{ width: 5, height: 5, borderRadius: "50%", background: "rgba(74,222,128,0.70)", flexShrink: 0 }} />
            ) : entry.state === "active" ? (
              <Loader2 className="animate-spin" style={{ width: 5, height: 5, color: bColor, flexShrink: 0 }} />
            ) : (
              <div style={{ width: 5, height: 5, borderRadius: "50%", background: "rgba(255,255,255,0.08)", flexShrink: 0 }} />
            )}
            <span
              className="font-mono text-[8px] leading-tight"
              style={{
                color: entry.state === "active" ? bColor : entry.state === "completed" ? "rgba(255,255,255,0.50)" : "rgba(255,255,255,0.18)",
              }}
            >
              {entry.label}
            </span>
          </div>
        ))}
      </div>

      {/* Safe-to-close note */}
      {runState === "running" && (
        <p className="px-1 font-mono text-[7.5px] leading-tight" style={{ color: "rgba(255,255,255,0.20)" }}>
          Safe to close — run continues in background.
        </p>
      )}
    </div>
  );
}
