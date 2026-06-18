import { useState, useMemo, useEffect, useRef, type CSSProperties } from "react";
import { CheckCircle2, ArrowRight, Circle, ChevronDown, ChevronUp, Clock, Shield, Mail } from "lucide-react";
import type { RunState, PublicStatus, ExecutionTraceSignal, PhaseTimelineEntry } from "./types";
import { DEFAULT_SECS_PER_PHASE } from "./types";
import type { EtaResult } from "./shared-ui";

// Canonical RunUiState — explicit state machine for all UI labels and activity feed.
// Each state is deterministically derived from server-authoritative runtime signals,
// not from heuristic thresholds. All badge labels, subheader copy, and feed entries
// are driven exclusively from this type.
type RunUiState =
  | "initializing"   // run started, no phases completed yet
  | "analyzing"      // active protocol phase executing (processing state)
  | "retrying"       // a phase is in retry state
  | "validating"     // ≥70% phases complete, final validation window
  | "adjusting"      // retry detected early-to-mid run (consistency correction)
  | "synthesizing"   // synthesis phase is active
  | "finalizing"     // synthesis phase passed, completing
  | "completed"      // run completed with delivered output
  | "failed";        // hardlocked, error, or withheld output

type StatusBadge = "Running" | "Validating" | "Adjusting" | "Synthesizing" | "Finalizing" | "Complete" | "Interrupted" | "Error";

interface ActivityEntry {
  id: number;
  label: string;
  state: "completed" | "active" | "pending";
}

// Canonical mapping: RunUiState → StatusBadge label shown in UI
const RUN_UI_STATE_BADGE: Record<RunUiState, StatusBadge> = {
  initializing: "Running",
  analyzing:    "Running",
  retrying:     "Adjusting",
  validating:   "Validating",
  adjusting:    "Adjusting",
  synthesizing: "Synthesizing",
  finalizing:   "Finalizing",
  completed:    "Complete",
  failed:       "Interrupted",
};

// Canonical mapping: RunUiState → subheader message
const RUN_UI_STATE_SUBHEADER: Record<RunUiState, string> = {
  initializing: "Starting up",
  analyzing:    "Working through your question", // appended with phase label below
  retrying:     "Checking the answer again for consistency",
  validating:   "Running final checks before delivery",
  adjusting:    "Checking the answer again for consistency",
  synthesizing: "Pulling it all together",
  finalizing:   "Finishing up",
  completed:    "Here's what holds up — and what doesn't.",
  failed:       "Something stopped it — output not available",
};

// Canonical mapping: RunUiState → activity feed active entry label
const RUN_UI_STATE_ACTIVITY_LABEL: Partial<Record<RunUiState, string>> = {
  retrying:     "Adjusting response for consistency",
  adjusting:    "Adjusting response for consistency",
  synthesizing: "Synthesizing final answer",
  finalizing:   "Finalizing output",
};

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

// Derive canonical RunUiState from server-authoritative runtime signals.
// This is the single source of truth for all UI state labels.
function deriveRunUiState(
  runState: RunState,
  completedCount: number,
  routePhaseCount: number,
  totalRetries: number,
  synthesisInProgress: boolean,
  phaseTimeline: PhaseTimelineEntry[],
  outputStatus?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null,
): RunUiState {
  // Terminal states
  if (runState === "completed") {
    if (outputStatus === "withheld" || outputStatus === "missing" || outputStatus === "partial" || outputStatus === "failed_structural") return "failed";
    return "completed";
  }
  if (runState === "hardlocked" || runState === "hardlocked_reviewable") return "failed";
  if (runState === "error" || runState === "knowledge_gap") return "failed";
  if (runState === "failed" || runState === "recovery-failed") return "failed";

  // Synthesis phase active
  if (synthesisInProgress) return "synthesizing";

  // Synthesis passed but session not yet marked completed — brief finalizing window
  const synthEntry = phaseTimeline.find(p => p.phaseId === "_synthesis");
  if (synthEntry?.state === "complete") return "finalizing";

  // Check explicit phase states from timeline
  const hasActiveRetry = phaseTimeline.some(p => p.state === "retry");
  const hasProcessing = phaseTimeline.some(p => p.state === "processing");

  if (hasActiveRetry) {
    // Retry detected: distinguish early-mid (adjusting) vs late (retrying)
    const pct = completedCount / Math.max(routePhaseCount, 1);
    return pct < 0.85 ? "adjusting" : "retrying";
  }
  if (hasProcessing) {
    // A real phase is processing — check if we're in the validation window
    const pct = completedCount / Math.max(routePhaseCount, 1);
    if (pct >= 0.7 && totalRetries === 0) return "validating";
    if (completedCount === 0) return "initializing";
    return "analyzing";
  }

  // No explicit phase state — fall back to count-based signals
  if (completedCount === 0) return "initializing";
  const pct = completedCount / Math.max(routePhaseCount, 1);
  if (pct >= 0.7 && totalRetries === 0) return "validating";
  if (totalRetries > 0) return "adjusting";
  return "analyzing";
}

function deriveStatusBadge(uiState: RunUiState): StatusBadge {
  return RUN_UI_STATE_BADGE[uiState];
}

// Drive activity feed entries from canonical RunUiState — no heuristic badge checks.
function deriveActivityFeed(
  completedCount: number,
  routePhaseCount: number,
  uiState: RunUiState,
  phaseTimeline: PhaseTimelineEntry[],
  activePhaseLabel?: string | null,
): ActivityEntry[] {
  const totalSteps = Math.max(Math.min(routePhaseCount, SAFE_STEPS.length), 1);
  const stepsPerSafe = Math.max(routePhaseCount / totalSteps, 1);
  const processingPhase = phaseTimeline.find(p => p.state === "processing");

  const entries: ActivityEntry[] = [];
  let idCounter = 0;

  for (let i = 0; i < totalSteps; i++) {
    const thresholdComplete = Math.floor((i + 1) * stepsPerSafe);
    const thresholdActive = Math.floor(i * stepsPerSafe);
    let state: "completed" | "active" | "pending" = "pending";

    if (completedCount >= thresholdComplete) {
      state = "completed";
    } else if (completedCount >= thresholdActive || (processingPhase && completedCount >= thresholdActive)) {
      state = "active";
    }

    // When analyzing with an active phase label, show "Analyzing — [phase]" for the active step.
    const label = (state === "active" && uiState === "analyzing" && activePhaseLabel)
      ? `Analyzing — ${activePhaseLabel}`
      : SAFE_STEPS[i];

    entries.push({ id: ++idCounter, label, state });
  }

  // Inject state-specific activity entries driven by RunUiState — not heuristics.
  const stateActivityLabel = RUN_UI_STATE_ACTIVITY_LABEL[uiState];
  if (stateActivityLabel && (uiState === "adjusting" || uiState === "retrying")) {
    const adjustIdx = entries.findIndex(e => e.state === "active");
    if (adjustIdx >= 0) {
      entries.splice(adjustIdx + 1, 0, { id: ++idCounter, label: stateActivityLabel, state: "active" });
    } else {
      entries.push({ id: ++idCounter, label: stateActivityLabel, state: "active" });
    }
  } else if (stateActivityLabel && (uiState === "synthesizing" || uiState === "finalizing")) {
    entries.push({ id: ++idCounter, label: stateActivityLabel, state: "active" });
  }

  if (uiState === "failed") {
    entries.push({ id: ++idCounter, label: "Analysis interrupted — output not available", state: "active" });
  }

  if (uiState === "completed") {
    entries.push({ id: ++idCounter, label: "This is where the answer holds up — and where it doesn't.", state: "completed" });
  }

  return entries;
}

function badgeColor(badge: StatusBadge): string {
  switch (badge) {
    case "Running":      return "rgba(0,229,255,0.90)";
    case "Validating":   return "rgba(102,240,255,0.90)";
    case "Adjusting":    return "rgba(251,191,36,0.90)";
    case "Synthesizing": return "rgba(139,92,246,0.90)";
    case "Finalizing":   return "rgba(0,229,255,0.95)";
    case "Complete":     return "rgba(74,222,128,0.95)";
    case "Interrupted":  return "rgba(255,92,92,0.90)";
    case "Error":        return "rgba(255,92,92,0.90)";
  }
}

function badgeBg(badge: StatusBadge): string {
  switch (badge) {
    case "Running":      return "rgba(0,229,255,0.08)";
    case "Validating":   return "rgba(102,240,255,0.08)";
    case "Adjusting":    return "rgba(251,191,36,0.08)";
    case "Synthesizing": return "rgba(139,92,246,0.10)";
    case "Finalizing":   return "rgba(0,229,255,0.10)";
    case "Complete":     return "rgba(74,222,128,0.10)";
    case "Interrupted":  return "rgba(255,92,92,0.10)";
    case "Error":        return "rgba(255,92,92,0.10)";
  }
}

function fmtTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "0s";
  const rounded = Math.round(secs);
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return m > 0 ? `${m}m ${s.toString().padStart(2, "0")}s` : `${s}s`;
}

// SubheaderMessage is driven entirely by RunUiState — no heuristic badge checks.
function SubheaderMessage({
  uiState,
  completedCount,
  routePhaseCount,
  activePhaseLabel,
  isAdmin,
}: {
  uiState: RunUiState;
  completedCount: number;
  routePhaseCount: number;
  activePhaseLabel?: string | null;
  isAdmin?: boolean;
}) {
  const baseMessage = RUN_UI_STATE_SUBHEADER[uiState];

  if (uiState === "analyzing") {
    if (isAdmin && activePhaseLabel) {
      return <span>{baseMessage} — {activePhaseLabel}</span>;
    }
    if (isAdmin) {
      return <span>Step {Math.min(completedCount + 1, routePhaseCount)} of {routePhaseCount} — {baseMessage.toLowerCase()}</span>;
    }
    return <span>{baseMessage}</span>;
  }

  return <span>{baseMessage}</span>;
}

const ETA_DELTA_THRESHOLD = 10;

function fmtDelta(deltaSecs: number): string {
  const abs = Math.abs(Math.round(deltaSecs));
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  const sign = deltaSecs > 0 ? "+" : "−";
  if (m > 0 && s > 0) return `${sign}${m}m ${s}s`;
  if (m > 0) return `${sign}${m}m`;
  return `${sign}${s}s`;
}

function EtaDeltaIndicator({ deltaEvent }: { deltaEvent: { value: number; seq: number } | null }) {
  const [visible, setVisible] = useState(false);
  const [displayDelta, setDisplayDelta] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (deltaEvent === null) {
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
      setVisible(false);
      return;
    }
    if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    setDisplayDelta(deltaEvent.value);
    setMounted(true);
    setVisible(true);
    fadeTimerRef.current = setTimeout(() => setVisible(false), 3000);
    return () => { if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current); };
  }, [deltaEvent]);

  if (!mounted || displayDelta === null) return null;

  const isPositive = displayDelta > 0;
  const color = isPositive ? "rgba(251,146,60,0.90)" : "rgba(74,222,128,0.90)";

  return (
    <span
      className="text-[10px] font-mono font-bold ml-1.5 transition-opacity duration-700"
      style={{ color, opacity: visible ? 1 : 0 }}
      onTransitionEnd={() => { if (!visible) setMounted(false); }}
      data-testid="text-eta-delta"
    >
      {fmtDelta(displayDelta)}
    </span>
  );
}

export function AnalysisInProgressPanel({
  runState,
  status,
  elapsedSeconds,
  etaSecs,
  isAdmin,
  sessionId,
  synthesizing,
  synthesisPassed: _synthesisPassed,
  notifyEmail,
  onNotifyEmailChange,
  userInput,
}: {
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
  userInput?: string;
}) {
  const [adminExpanded, setAdminExpanded] = useState(false);
  const [emailSaved, setEmailSaved] = useState(false);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const feedRef = useRef<HTMLDivElement>(null);
  const prevUserInputRef = useRef<string | undefined>(undefined);
  if (prevUserInputRef.current !== userInput) {
    prevUserInputRef.current = userInput;
    if (promptExpanded) setPromptExpanded(false);
  }
  const emailSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const prevNumericEtaRef = useRef<number | null>(null);
  const isFirstEtaRef = useRef<boolean>(true);
  const [etaDeltaEvent, setEtaDeltaEvent] = useState<{ value: number; seq: number } | null>(null);
  const etaDeltaSeqRef = useRef<number>(0);

  useEffect(() => {
    if (runState !== "running") {
      prevNumericEtaRef.current = null;
      isFirstEtaRef.current = true;
      setEtaDeltaEvent(null);
      return;
    }
    const numericEta = typeof etaSecs === "number" ? etaSecs : null;
    if (numericEta === null) return;

    if (isFirstEtaRef.current) {
      isFirstEtaRef.current = false;
      prevNumericEtaRef.current = numericEta;
      return;
    }

    const prev = prevNumericEtaRef.current;
    if (prev !== null) {
      const diff = numericEta - prev;
      if (Math.abs(diff) >= ETA_DELTA_THRESHOLD) {
        setEtaDeltaEvent({ value: diff, seq: ++etaDeltaSeqRef.current });
      }
    }
    prevNumericEtaRef.current = numericEta;
  }, [etaSecs, runState]);

  const completedCount = status?.effectiveCompletedCount ?? status?.completedCount ?? 0;
  // Task #598: effectiveTotalPhases already includes synthesis as phase N+1 (server-side).
  // Use it directly — no UI-side adjustment needed.
  const routePhaseCount = status?.effectiveTotalPhases ?? status?.routePhaseCount ?? 1;
  const totalRetries = status?.totalRetries ?? 0;
  const synthesisInProgress = synthesizing ?? !!status?.synthesisInProgress;
  const phaseTimeline = status?.phaseTimeline ?? [];
  const executionTrace = status?.executionTrace ?? null;

  // Task #598: Derive active phase label for subheader — "Analyzing — [phaseName]"
  // Only "processing" state provides the active phase label (retry holds stable, not new phase).
  const activePhaseLabel = phaseTimeline.find(p => p.state === "processing")?.label ?? null;

  const outputStatus = status?.outputStatus;

  // Canonical RunUiState — single source of truth for all UI labels, badge, and feed.
  const uiState = useMemo(
    () => deriveRunUiState(runState, completedCount, routePhaseCount, totalRetries, synthesisInProgress, phaseTimeline, outputStatus),
    [runState, completedCount, routePhaseCount, totalRetries, synthesisInProgress, phaseTimeline, outputStatus],
  );
  const badge = useMemo(() => deriveStatusBadge(uiState), [uiState]);

  const isTerminalFailure = runState === "hardlocked" || runState === "hardlocked_reviewable" || runState === "error" || runState === "knowledge_gap";
  const isActiveRun = runState === "running";
  const hasValidEmail = !!(notifyEmail && notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(notifyEmail.trim()));

  const commitNotifyEmail = async (email: string) => {
    if (emailSaveTimeoutRef.current) clearTimeout(emailSaveTimeoutRef.current);
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) return;
    try {
      const res = await fetch("/api/public/active-session/notify-email", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      if (res.ok) {
        setEmailSaved(true);
        setTimeout(() => setEmailSaved(false), 3000);
      }
    } catch (err) {
      console.warn("[analysis-panel] Email save failed:", err);
    }
  };

  useEffect(() => {
    return () => { if (emailSaveTimeoutRef.current) clearTimeout(emailSaveTimeoutRef.current); };
  }, []);

  const progressPct = useMemo(() => {
    if (routePhaseCount <= 0) return 0;
    if (runState === "completed") return 1;
    if (runState === "running") return Math.min((completedCount + 0.5) / Math.max(routePhaseCount, 1), 1);
    return Math.min(completedCount / Math.max(routePhaseCount, 1), 1);
  }, [completedCount, routePhaseCount, runState]);

  const activityFeed = useMemo(
    () => deriveActivityFeed(completedCount, routePhaseCount, uiState, phaseTimeline, activePhaseLabel),
    [completedCount, routePhaseCount, uiState, phaseTimeline, activePhaseLabel],
  );

  useEffect(() => {
    if (feedRef.current) {
      const activeEl = feedRef.current.querySelector('[data-active="true"]');
      if (activeEl) {
        activeEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  }, [activityFeed]);

  const validationLoops = useMemo(() => {
    if (!phaseTimeline) return 0;
    return phaseTimeline.filter(p => p.retries > 0).length;
  }, [phaseTimeline]);

  const perStageTiming = useMemo(() => {
    if (!executionTrace) return [];
    return executionTrace.map((t: ExecutionTraceSignal) => ({
      phase: t.phase,
      durationMs: t.finished - t.started,
      status: t.status,
    }));
  }, [executionTrace]);

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ background: "#080b10", border: "1px solid rgba(0,229,255,0.12)" }}
      data-testid="panel-analysis-in-progress"
    >
      <div
        className="px-4 py-3 flex items-center justify-between flex-wrap gap-2"
        style={{ borderBottom: "1px solid rgba(0,229,255,0.08)", background: "#0b0f14" }}
      >
        <div className="flex items-center gap-3">
          <span
            className="font-orbitron text-[13px] uppercase tracking-[0.18em] font-semibold"
            style={{ color: "rgba(0,229,255,0.95)" }}
            data-testid="text-analysis-title"
          >
            Checking Your Thinking
          </span>
          {sessionId != null && (
            <span
              className="font-mono text-[11px] font-bold tracking-wider px-1.5 py-0.5 rounded whitespace-nowrap"
              style={{ color: "rgba(0,229,255,0.80)", background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)" }}
              data-testid="text-analysis-session-id"
            >
              <span className="hidden sm:inline">Session </span>#{sessionId}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span
            className="text-[11px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
            style={{
              color: badgeColor(badge),
              background: badgeBg(badge),
              border: `1px solid ${badgeColor(badge).replace(/[\d.]+\)$/, "0.25)")}`,
            }}
            data-testid="badge-status"
          >
            {badge === "Running" && (
              <span className="inline-block w-1.5 h-1.5 rounded-full mr-1.5 animate-pulse" style={{ background: badgeColor(badge), verticalAlign: "middle" }} />
            )}
            {badge}
          </span>
        </div>
      </div>

      <div className="px-4 py-2" style={{ borderBottom: "1px solid rgba(0,229,255,0.06)" }}>
        <div className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.60)" }} data-testid="text-subheader">
          <SubheaderMessage uiState={uiState} completedCount={completedCount} routePhaseCount={routePhaseCount} activePhaseLabel={activePhaseLabel} isAdmin={isAdmin} />
        </div>
      </div>

      {userInput && userInput.trim().length > 0 && (
        <div className="px-4 py-2.5" style={{ borderBottom: "1px solid rgba(0,229,255,0.06)" }} data-testid="panel-user-prompt">
          <div className="text-[10px] font-mono uppercase tracking-wider mb-1.5" style={{ color: "rgba(0,229,255,0.45)" }}>
            Your question
          </div>
          <div
            className="text-[12px] font-mono leading-relaxed"
            style={{
              color: "rgba(229,233,240,0.55)",
              overflow: "hidden",
              display: "-webkit-box",
              WebkitBoxOrient: "vertical",
              ...(promptExpanded ? {} : { WebkitLineClamp: 3 }),
            } as CSSProperties}
            data-testid="text-user-prompt"
          >
            {userInput.trim()}
          </div>
          {userInput.trim().length > 160 && (
            <button
              className="mt-1 text-[10px] font-mono flex items-center gap-1"
              style={{ color: "rgba(0,229,255,0.50)", background: "transparent", border: "none", cursor: "pointer", padding: 0 }}
              onClick={() => setPromptExpanded(prev => !prev)}
              data-testid="button-prompt-expand"
            >
              {promptExpanded ? (
                <><ChevronUp className="w-3 h-3" /> Show less</>
              ) : (
                <><ChevronDown className="w-3 h-3" /> Show more</>
              )}
            </button>
          )}
        </div>
      )}

      <span data-testid="text-session-phase-progress" style={{ display: "none" }} aria-hidden="true">{completedCount}/{routePhaseCount}</span>

      <div className="px-4 py-2.5" style={{ borderBottom: "1px solid rgba(0,229,255,0.06)" }}>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-mono uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.70)" }}>
            Progress
          </span>
          <span className="text-[11px] font-mono" style={{ color: "rgba(0,229,255,0.80)" }} data-testid="text-progress-pct">
            {Math.round(progressPct * 100)}%
          </span>
        </div>
        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(0,229,255,0.06)" }}>
          <div
            className="h-full rounded-full transition-all duration-700 ease-out"
            style={{
              width: `${progressPct * 100}%`,
              background: badge === "Complete"
                ? "linear-gradient(90deg, rgba(74,222,128,0.85), rgba(74,222,128,1))"
                : isTerminalFailure
                  ? "linear-gradient(90deg, rgba(255,92,92,0.70), rgba(255,92,92,1))"
                  : "linear-gradient(90deg, rgba(0,229,255,0.70), rgba(0,229,255,1))",
            }}
            data-testid="progress-bar-analysis"
          />
        </div>
        <div className="flex items-center justify-between mt-1.5">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3 h-3" style={{ color: "rgba(0,229,255,0.55)" }} />
            <span className="text-[11px] font-mono" style={{ color: "rgba(0,229,255,0.70)" }} data-testid="text-elapsed">
              {elapsedSeconds > 0 ? fmtTime(elapsedSeconds) : "--"}
            </span>
          </div>
          {runState === "running" && (etaSecs === "calculating" || etaSecs === "imminent" || (typeof etaSecs === "number" && etaSecs > 0)) && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-mono uppercase" style={{ color: "rgba(0,229,255,0.50)" }}>ETA</span>
              <span className="text-[11px] font-mono" style={{ color: "rgba(0,229,255,0.70)" }} data-testid="text-session-eta" data-eta-seconds={etaSecs === "calculating" ? -1 : etaSecs === "imminent" ? 0 : etaSecs as number}>
                {etaSecs === "calculating" ? "Calculating…" : etaSecs === "imminent" ? "Any moment…" : `~${fmtTime(etaSecs as number)}`}
              </span>
              {typeof etaSecs === "number" && etaSecs > 0 && (
                <EtaDeltaIndicator deltaEvent={etaDeltaEvent} />
              )}
            </div>
          )}
        </div>
      </div>

      <div className="px-4 py-2.5">
        <div className="text-[11px] font-mono uppercase tracking-wider mb-2" style={{ color: "rgba(0,229,255,0.60)" }}>
          Activity
        </div>
        <div ref={feedRef} className="space-y-1 max-h-[180px] overflow-y-auto" style={{ scrollbarWidth: "none" }}>
          {activityFeed.map((entry) => (
            <div
              key={entry.id}
              className="flex items-center gap-2 py-0.5"
              data-active={entry.state === "active" ? "true" : undefined}
              data-testid={`activity-${entry.state}-${entry.id}`}
            >
              {entry.state === "completed" && (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(74,222,128,0.85)" }} />
              )}
              {entry.state === "active" && (
                <ArrowRight className="w-3.5 h-3.5 shrink-0 animate-pulse" style={{ color: "rgba(0,229,255,0.90)" }} />
              )}
              {entry.state === "pending" && (
                <Circle className="w-3 h-3 shrink-0" style={{ color: "rgba(255,255,255,0.18)" }} />
              )}
              <span
                className="text-[12px] font-mono"
                style={{
                  color: entry.state === "completed"
                    ? "rgba(229,233,240,0.70)"
                    : entry.state === "active"
                      ? "rgba(0,229,255,0.90)"
                      : "rgba(255,255,255,0.30)",
                }}
              >
                {entry.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      {isActiveRun && (
        <div className="px-4 py-3" style={{ borderTop: "1px solid rgba(0,229,255,0.08)" }} data-testid="panel-safe-to-close">
          <div className="flex items-center gap-2 mb-2">
            <Shield className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(74,222,128,0.70)" }} />
            <span className="text-[12px] font-mono" style={{ color: "rgba(74,222,128,0.80)" }}>
              Running server-side — you can safely close this tab.
            </span>
          </div>
          {hasValidEmail ? (
            <div className="flex items-center gap-2 ml-5">
              <Mail className="w-3 h-3 shrink-0" style={{ color: "rgba(0,229,255,0.55)" }} />
              <span className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.60)" }} data-testid="text-notify-email-status">
                We'll email {notifyEmail} when results are ready.
              </span>
            </div>
          ) : onNotifyEmailChange ? (
            <div className="ml-5 mt-1">
              <div className="flex items-center gap-2 mb-1.5">
                <Mail className="w-3 h-3 shrink-0" style={{ color: "rgba(0,229,255,0.45)" }} />
                <span className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.50)" }}>
                  Add your email to get notified when done:
                </span>
              </div>
              <input
                type="text"
                inputMode="email"
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                data-testid="input-notify-email-inline"
                placeholder="your@email.com"
                value={notifyEmail ?? ""}
                onChange={e => onNotifyEmailChange(e.target.value)}
                onBlur={e => commitNotifyEmail(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); commitNotifyEmail((e.target as HTMLInputElement).value); } }}
                className="w-full bg-transparent text-[12px] font-mono text-white/70 placeholder:text-white/25 outline-none rounded px-2 py-1.5"
                style={{ border: "1px solid rgba(0,229,255,0.15)", background: "rgba(0,229,255,0.03)", fontSize: "16px" }}
              />
              {emailSaved && (
                <span className="text-[10px] font-mono mt-1" style={{ color: "rgba(74,222,128,0.70)" }} data-testid="text-email-saved">
                  Email saved
                </span>
              )}
            </div>
          ) : null}
        </div>
      )}

      {isAdmin && (
        <div style={{ borderTop: "1px solid rgba(0,229,255,0.08)" }}>
          <button
            className="w-full px-4 py-2 flex items-center justify-between text-[11px] font-mono uppercase tracking-wider"
            style={{ color: "rgba(0,229,255,0.60)", background: "transparent" }}
            onClick={() => setAdminExpanded(prev => !prev)}
            data-testid="button-admin-trace-toggle"
          >
            <span>Admin Trace</span>
            {adminExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          {adminExpanded && (
            <div className="px-4 pb-3 space-y-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <AdminStat label="Phases" value={`${completedCount} / ${routePhaseCount}`} testId="admin-phase-count" />
                <AdminStat label="Retries" value={String(totalRetries)} testId="admin-retries" />
                <AdminStat label="Validation Loops" value={String(validationLoops)} testId="admin-validation-loops" />
                <AdminStat label="Elapsed" value={elapsedSeconds > 0 ? fmtTime(elapsedSeconds) : "--"} testId="admin-elapsed" />
              </div>
              {perStageTiming.length > 0 && (
                <div className="mt-2">
                  <div className="text-[10px] font-mono uppercase tracking-wider mb-1" style={{ color: "rgba(0,229,255,0.50)" }}>
                    Per-Stage Timing
                  </div>
                  <div className="space-y-0.5 max-h-[120px] overflow-y-auto" style={{ scrollbarWidth: "none" }}>
                    {perStageTiming.map((t, i) => (
                      <div key={i} className="flex items-center gap-2 text-[10px] font-mono" data-testid={`admin-stage-timing-${i}`}>
                        <span style={{ color: "rgba(0,229,255,0.55)" }}>Phase {t.phase}</span>
                        <span style={{
                          color: t.status === "PASS" ? "rgba(74,222,128,0.75)"
                            : t.status === "BLOCKED" || t.status === "FAILED" ? "rgba(255,92,92,0.75)"
                            : "rgba(255,255,255,0.45)",
                        }}>
                          {t.status}
                        </span>
                        <span style={{ color: "rgba(255,255,255,0.40)" }}>
                          {t.durationMs > 0 ? `${(t.durationMs / 1000).toFixed(1)}s` : "--"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AdminStat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded px-2 py-1.5" style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.08)" }}>
      <div className="text-[9px] font-mono uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.50)" }}>
        {label}
      </div>
      <div className="text-[12px] font-mono font-bold mt-0.5" style={{ color: "rgba(0,229,255,0.85)" }} data-testid={testId}>
        {value}
      </div>
    </div>
  );
}
