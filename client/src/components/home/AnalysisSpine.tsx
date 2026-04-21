import { useState, useMemo, useRef, useEffect } from "react";
import { Loader2, Square, Shield, Mail, ChevronDown, ChevronUp } from "lucide-react";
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

const STEP_DESCRIPTIONS: Record<string, string> = {
  "Understanding input":           "Parsing and mapping the input document structure",
  "Evaluating context":            "Building semantic context and relevance model",
  "Building initial response":     "Constructing initial draft from evaluated context",
  "Checking structural integrity": "Validating argument flow and logical coherence",
  "Verifying content accuracy":    "Cross-checking facts, citations and key claims",
  "Refining output quality":       "Improving clarity, depth and tone of output",
  "Cross-referencing patterns":    "Identifying cross-domain patterns and relationships",
  "Validating consistency":        "Ensuring internal consistency across all sections",
  "Applying final adjustments":    "Making targeted refinements based on validation",
  "Preparing results":             "Packaging and formatting the final output",
  "Adjusting for consistency":     "Re-aligning sections after retry or validation loop",
  "Synthesizing output":           "Fusing all section outputs into a unified report",
  "Analysis interrupted":          "Run was stopped or a hard-lock condition was reached",
};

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

function saveNotifyEmail(email: string) {
  try { localStorage.setItem("resonance_notify_email", email); } catch {}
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
  initialCollapsed?: boolean;
}

export function AnalysisSpine({
  runState,
  status,
  elapsedSeconds,
  etaSecs,
  isAdmin,
  sessionId,
  synthesizing,
  synthesisPassed,
  notifyEmail,
  onNotifyEmailChange,
  stopping,
  onStop,
  initialCollapsed = false,
}: AnalysisSpineProps) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [emailSaved, setEmailSaved] = useState(false);
  const [expandedRow, setExpandedRow] = useState<number | null>(null);
  const [adminExpanded, setAdminExpanded] = useState(false);
  const feedRef = useRef<HTMLDivElement>(null);

  const completedCount    = status?.completedCount    ?? 0;
  const routePhaseCount   = status?.routePhaseCount   ?? 1;
  const totalRetries      = status?.totalRetries      ?? 0;
  const synthesisInProg   = synthesizing ?? !!status?.synthesisInProgress;
  const synthDone         = synthesisPassed ?? !!status?.synthesisPassed;
  const phaseTimeline     = (status?.phaseTimeline ?? []) as PhaseTimelineEntry[];

  const hasValidEmail = !!(notifyEmail && notifyEmail.includes("@"));
  const isActiveRun   = runState === "running";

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

  const activeStep = useMemo(
    () => activity.find(e => e.state === "active") ?? null,
    [activity],
  );

  const etaLabel = useMemo(() => {
    if (etaSecs === "calculating") return "…";
    if (etaSecs === "imminent" || etaSecs === 0) return "~0:15";
    if (typeof etaSecs === "number" && etaSecs > 0) return fmtMM_SS(etaSecs);
    return null;
  }, [etaSecs]);

  const elapsedLabel = fmtMM_SS(elapsedSeconds);

  const activeStepId = activeStep?.id ?? null;

  useEffect(() => {
    if (feedRef.current) {
      const activeEl = feedRef.current.querySelector('[data-active="true"]');
      if (activeEl) activeEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      else feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [activity.length, activeStepId]);

  const bColor = badgeColor(badge);
  const TRACK_H = 200;

  const handleEmailChange = (val: string) => {
    onNotifyEmailChange?.(val);
  };

  const handleEmailCommit = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) return;
    saveNotifyEmail(trimmed);
    setEmailSaved(true);
    setTimeout(() => setEmailSaved(false), 2000);
  };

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
      {/* Header row: STOP + badge + collapse */}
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
          data-testid="spine-status-badge"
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
          <span className="font-mono text-[8.5px] tabular-nums" style={{ color: "rgba(0,229,255,0.75)" }} data-testid="spine-elapsed">
            {elapsedLabel}
          </span>
        </div>

        {/* Thermometer track */}
        <div style={{ position: "relative", flex: 1, height: TRACK_H }}>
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

          {/* Step counter + current step name centered in rail */}
          <div style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            zIndex: 2,
            textAlign: "center",
            width: "90%",
          }}>
            {/* Task #888 — on terminal runs the spine collapses to a
                static count and hides the live "current step" label so
                no progress chrome contradicts the locked Run Outcome
                card below. */}
            {runState === "running" && (
              <div className="font-orbitron text-[8px] tabular-nums" style={{ color: "rgba(0,229,255,0.50)" }} data-testid="spine-phase-count">
                {completedCount}/{routePhaseCount}
              </div>
            )}
            {activeStep && runState === "running" && (
              <div
                className="font-mono text-[7px] leading-tight mt-0.5 break-words"
                style={{ color: "rgba(0,229,255,0.38)", maxWidth: "100%" }}
                data-testid="spine-current-step"
              >
                {activeStep.label}
              </div>
            )}
          </div>
        </div>

        {/* ETA label on right */}
        <div className="flex flex-col justify-between items-start" style={{ minWidth: 28 }}>
          <span className="font-orbitron text-[7px] uppercase tracking-[0.12em]" style={{ color: "rgba(0,229,255,0.35)" }}>
            ETA
          </span>
          {etaLabel && (
            <span className="font-mono text-[8.5px] tabular-nums" style={{ color: "rgba(0,229,255,0.60)" }} data-testid="spine-eta">
              {etaLabel}
            </span>
          )}
        </div>
      </div>

      {/* Activity feed — clickable rows with inline description */}
      <div
        ref={feedRef}
        className="flex flex-col gap-0.5 overflow-y-auto"
        style={{ maxHeight: 140, scrollbarWidth: "none" }}
        data-testid="spine-activity-feed"
      >
        {activity.map(entry => {
          const desc = STEP_DESCRIPTIONS[entry.label];
          const isExpanded = expandedRow === entry.id;
          return (
            <div key={entry.id} data-active={entry.state === "active" ? "true" : undefined}>
              <div
                className="flex items-center gap-1.5 px-1 py-0.5 rounded cursor-pointer"
                style={{
                  opacity: entry.state === "pending" ? 0.28 : 1,
                  background: isExpanded ? "rgba(0,229,255,0.05)" : "transparent",
                  transition: "background 0.15s",
                }}
                onClick={() => setExpandedRow(isExpanded ? null : entry.id)}
                title={desc}
                data-testid={`spine-activity-${entry.state}-${entry.id}`}
              >
                {entry.state === "completed" ? (
                  <div style={{ width: 5, height: 5, borderRadius: "50%", background: "rgba(74,222,128,0.70)", flexShrink: 0 }} />
                ) : entry.state === "active" ? (
                  <Loader2 className="animate-spin" style={{ width: 5, height: 5, color: bColor, flexShrink: 0 }} />
                ) : (
                  <div style={{ width: 5, height: 5, borderRadius: "50%", background: "rgba(255,255,255,0.08)", flexShrink: 0 }} />
                )}
                <span
                  className="font-mono text-[8px] leading-tight flex-1"
                  style={{
                    color: entry.state === "active" ? bColor : entry.state === "completed" ? "rgba(255,255,255,0.50)" : "rgba(255,255,255,0.18)",
                  }}
                >
                  {entry.label}
                </span>
              </div>
              {isExpanded && desc && (
                <div
                  className="px-3 pb-1 font-mono text-[7px] leading-snug"
                  style={{ color: "rgba(255,255,255,0.30)" }}
                  data-testid={`spine-activity-desc-${entry.id}`}
                >
                  {desc}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Safe-to-close + email notification */}
      {isActiveRun && (
        <div className="px-1 pt-1" style={{ borderTop: "1px solid rgba(0,229,255,0.07)" }}>
          <div className="flex items-center gap-1 mb-1">
            <Shield style={{ width: 9, height: 9, color: "rgba(74,222,128,0.65)", flexShrink: 0 }} />
            <p className="font-mono text-[7.5px] leading-tight" style={{ color: "rgba(255,255,255,0.22)" }} data-testid="spine-safe-to-close">
              Safe to close — run continues server-side.
            </p>
          </div>
          {hasValidEmail ? (
            <div className="flex items-start gap-1 ml-3">
              <Mail style={{ width: 8, height: 8, color: "rgba(0,229,255,0.45)", flexShrink: 0, marginTop: 1 }} />
              <span className="font-mono text-[7px] leading-tight break-all" style={{ color: "rgba(229,233,240,0.45)" }} data-testid="spine-notify-email-status">
                Will email {notifyEmail} when done.
              </span>
            </div>
          ) : onNotifyEmailChange ? (
            <div className="ml-3">
              <div className="flex items-center gap-1 mb-1">
                <Mail style={{ width: 8, height: 8, color: "rgba(0,229,255,0.35)", flexShrink: 0 }} />
                <span className="font-mono text-[7px]" style={{ color: "rgba(229,233,240,0.40)" }}>
                  Notify when done:
                </span>
              </div>
              <input
                type="text"
                inputMode="email"
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                data-testid="spine-input-notify-email"
                placeholder="your@email.com"
                value={notifyEmail ?? ""}
                onChange={e => handleEmailChange(e.target.value)}
                onBlur={e => handleEmailCommit(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); handleEmailCommit((e.target as HTMLInputElement).value); } }}
                className="w-full bg-transparent text-[11px] font-mono text-white/60 placeholder:text-white/20 outline-none rounded px-2 py-1"
                style={{ border: "1px solid rgba(0,229,255,0.12)", background: "rgba(0,229,255,0.03)", fontSize: "16px" }}
              />
              {emailSaved && (
                <span className="font-mono text-[7px] mt-0.5" style={{ color: "rgba(74,222,128,0.65)" }} data-testid="spine-email-saved">
                  Saved
                </span>
              )}
            </div>
          ) : null}
        </div>
      )}

      {/* Admin trace — collapsible, only for admins */}
      {isAdmin && (
        <div style={{ borderTop: "1px solid rgba(0,229,255,0.07)" }}>
          <button
            className="w-full px-1 py-1 flex items-center justify-between font-mono text-[7.5px] uppercase tracking-wider"
            style={{ color: "rgba(0,229,255,0.45)", background: "transparent", border: "none", cursor: "pointer" }}
            onClick={() => setAdminExpanded(p => !p)}
            data-testid="spine-admin-trace-toggle"
          >
            <span>Admin Trace</span>
            {adminExpanded ? <ChevronUp style={{ width: 9, height: 9 }} /> : <ChevronDown style={{ width: 9, height: 9 }} />}
          </button>
          {adminExpanded && (
            <div className="px-1 pb-2 grid grid-cols-2 gap-1" data-testid="spine-admin-trace">
              {[
                { label: "Session", value: sessionId != null ? String(sessionId) : "—" },
                { label: "Phases", value: `${completedCount}/${routePhaseCount}` },
                { label: "Retries", value: String(totalRetries) },
                { label: "Elapsed", value: elapsedSeconds > 0 ? fmtMM_SS(elapsedSeconds) : "—" },
              ].map(s => (
                <div key={s.label} className="rounded px-1.5 py-1" style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.08)" }}>
                  <div className="font-mono text-[6.5px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.40)" }}>{s.label}</div>
                  <div className="font-mono text-[9px] font-bold tabular-nums" style={{ color: "rgba(0,229,255,0.75)" }} data-testid={`spine-admin-${s.label.toLowerCase()}`}>{s.value}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
