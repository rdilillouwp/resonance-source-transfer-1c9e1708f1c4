import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Circle, Clock, Mail, Shield, Square } from "lucide-react";
import type { ExecutionTraceSignal, PhaseTimelineEntry, PublicStatus, RunState } from "./types";
import type { EtaResult } from "./shared-ui";

type RunUiState =
  | "initializing"
  | "analyzing"
  | "retrying"
  | "validating"
  | "adjusting"
  | "synthesizing"
  | "finalizing"
  | "completed"
  | "withheld"
  | "failed";

type StatusBadge = "Working" | "Re-checking" | "Validating" | "Preparing" | "Complete" | "Unavailable" | "Interrupted";

interface ActivityEntry {
  id: number;
  label: string;
  state: "completed" | "active" | "pending";
}

const RUN_UI_COPY: Record<RunUiState, { badge: StatusBadge; title: string; subtext: string }> = {
  initializing: {
    badge: "Working",
    title: "Preparing the analysis",
    subtext: "Organizing your question and the information you provided.",
  },
  analyzing: {
    badge: "Working",
    title: "Working through your question",
    subtext: "Examining the situation from multiple angles.",
  },
  retrying: {
    badge: "Re-checking",
    title: "Re-checking an inconsistency",
    subtext: "Something did not hold up cleanly, so RESONANCE is testing it again.",
  },
  adjusting: {
    badge: "Re-checking",
    title: "Re-checking an inconsistency",
    subtext: "Something did not hold up cleanly, so RESONANCE is testing it again.",
  },
  validating: {
    badge: "Validating",
    title: "Testing the answer before delivery",
    subtext: "Checking the strongest conclusion against the remaining uncertainty.",
  },
  synthesizing: {
    badge: "Preparing",
    title: "Bringing the strongest findings together",
    subtext: "Combining the parts that held up into one coherent answer.",
  },
  finalizing: {
    badge: "Preparing",
    title: "Preparing your answer",
    subtext: "Final checks are being completed.",
  },
  completed: {
    badge: "Complete",
    title: "Your analysis is ready",
    subtext: "Opening the result now.",
  },
  withheld: {
    badge: "Unavailable",
    title: "No answer was published",
    subtext: "The analysis completed, but the available evidence did not support a reliable answer.",
  },
  failed: {
    badge: "Interrupted",
    title: "This analysis could not be completed",
    subtext: "RESONANCE could not support a reliable answer for this run.",
  },
};

const LIVE_STEPS = [
  "Understanding the question",
  "Evaluating context",
  "Testing possible answers",
  "Checking consistency",
  "Validating the conclusion",
  "Preparing the result",
];

export function deriveRunUiState(
  runState: RunState,
  completedCount: number,
  routePhaseCount: number,
  totalRetries: number,
  synthesisInProgress: boolean,
  phaseTimeline: PhaseTimelineEntry[],
  outputStatus?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null,
): RunUiState {
  // Keep explicit server execution outcomes intact during the brief
  // active-panel transition lock. A withheld publication is distinct from a
  // failed or hardlocked execution.
  if (
    runState === "hardlocked"
    || runState === "hardlocked_reviewable"
    || runState === "error"
    || runState === "failed"
    || runState === "recovery-failed"
  ) {
    return "failed";
  }

  // Publication is server-authoritative: knowledge-gap and completed
  // withholding must not be restyled as an execution interruption.
  if (outputStatus === "withheld") return "withheld";

  if (runState === "completed") {
    if (outputStatus === "missing" || outputStatus === "partial" || outputStatus === "failed_structural") return "failed";
    return "completed";
  }
  if (runState === "knowledge_gap") return "failed";

  if (synthesisInProgress) return "synthesizing";

  const synthesis = phaseTimeline.find((phase) => phase.phaseId === "_synthesis");
  if (synthesis?.state === "complete") return "finalizing";

  const hasActiveRetry = phaseTimeline.some((phase) => phase.state === "retry");
  const hasProcessing = phaseTimeline.some((phase) => phase.state === "processing");
  const progress = completedCount / Math.max(routePhaseCount, 1);

  if (hasActiveRetry) return progress < 0.85 ? "adjusting" : "retrying";
  if (hasProcessing) {
    if (progress >= 0.7 && totalRetries === 0) return "validating";
    return completedCount === 0 ? "initializing" : "analyzing";
  }

  if (completedCount === 0) return "initializing";
  if (progress >= 0.7 && totalRetries === 0) return "validating";
  if (totalRetries > 0) return "adjusting";
  return "analyzing";
}

function getCurrentStepIndex(uiState: RunUiState, progress: number): number {
  switch (uiState) {
    case "initializing":
      return 0;
    case "analyzing":
      return Math.min(3, Math.max(1, Math.floor(progress * 4)));
    case "adjusting":
    case "retrying":
      return Math.min(3, Math.max(2, Math.floor(progress * 4)));
    case "validating":
      return 4;
    case "synthesizing":
    case "finalizing":
      return 5;
    case "completed":
      return LIVE_STEPS.length;
    case "withheld":
      return LIVE_STEPS.length;
    case "failed":
      return Math.min(LIVE_STEPS.length - 1, Math.max(0, Math.floor(progress * LIVE_STEPS.length)));
  }
}

function deriveActivityFeed(uiState: RunUiState, progress: number): ActivityEntry[] {
  const currentStepIndex = getCurrentStepIndex(uiState, progress);

  return LIVE_STEPS.map((label, index) => ({
    id: index + 1,
    label: index === currentStepIndex && (uiState === "adjusting" || uiState === "retrying")
      ? "Re-checking consistency"
      : label,
    state: index < currentStepIndex
      ? "completed"
      : index === currentStepIndex && uiState !== "completed"
        ? "active"
        : "pending",
  }));
}

function badgeStyles(badge: StatusBadge): { color: string; background: string; border: string } {
  if (badge === "Complete") {
    return { color: "rgba(134,239,172,0.95)", background: "rgba(74,222,128,0.10)", border: "rgba(74,222,128,0.22)" };
  }
  if (badge === "Interrupted" || badge === "Unavailable") {
    return { color: "rgba(253,186,116,0.95)", background: "rgba(251,146,60,0.10)", border: "rgba(251,146,60,0.22)" };
  }
  if (badge === "Re-checking") {
    return { color: "rgba(253,230,138,0.95)", background: "rgba(250,204,21,0.10)", border: "rgba(250,204,21,0.22)" };
  }
  return { color: "rgba(165,243,252,0.95)", background: "rgba(45,212,216,0.08)", border: "rgba(45,212,216,0.20)" };
}

function fmtTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0s";
  const rounded = Math.round(seconds);
  const minutes = Math.floor(rounded / 60);
  const remainingSeconds = rounded % 60;
  return minutes > 0 ? `${minutes}m ${remainingSeconds.toString().padStart(2, "0")}s` : `${remainingSeconds}s`;
}

function etaLabel(etaSecs: EtaResult): string {
  if (etaSecs === "calculating") return "Estimating time remaining";
  if (etaSecs === "imminent") return "Almost ready";
  return typeof etaSecs === "number" ? `About ${fmtTime(etaSecs)} remaining` : "Estimating time remaining";
}

function ConvergenceField({ progress }: { progress: number }) {
  const settledNodes = Math.round(Math.max(0, Math.min(1, progress)) * 6);
  const nodePositions = [
    [40, 70], [76, 35], [76, 105], [164, 35], [164, 105], [200, 70],
  ];

  return (
    <div className="w-full max-w-[340px] mx-auto" aria-hidden="true" data-testid="convergence-field">
      <svg viewBox="0 0 240 140" className="w-full h-auto">
        <path d="M40 70C75 10 165 10 200 70C165 130 75 130 40 70Z" fill="none" stroke="rgba(45,212,216,0.16)" strokeWidth="1" />
        <path d="M54 70C86 30 154 30 186 70C154 110 86 110 54 70Z" fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="1" />
        <path d="M68 70C96 45 144 45 172 70C144 95 96 95 68 70Z" fill="none" stroke="rgba(45,212,216,0.18)" strokeWidth="1" />
        <line x1="40" y1="70" x2="120" y2="70" stroke="rgba(45,212,216,0.14)" strokeWidth="1" />
        <line x1="200" y1="70" x2="120" y2="70" stroke="rgba(45,212,216,0.14)" strokeWidth="1" />
        <circle cx="120" cy="70" r="11" fill="rgba(45,212,216,0.09)" stroke="rgba(45,212,216,0.45)" strokeWidth="1.25" />
        <circle cx="120" cy="70" r="3.5" fill="rgba(165,243,252,0.90)" />
        {nodePositions.map(([cx, cy], index) => {
          const settled = index < settledNodes;
          return (
            <circle
              key={`${cx}-${cy}`}
              cx={cx}
              cy={cy}
              r={settled ? 4.5 : 3}
              fill={settled ? "rgba(165,243,252,0.90)" : "rgba(255,255,255,0.24)"}
              stroke={settled ? "rgba(45,212,216,0.70)" : "rgba(255,255,255,0.14)"}
              strokeWidth="1"
              style={{ transition: "fill 700ms ease, stroke 700ms ease, r 700ms ease" }}
            />
          );
        })}
      </svg>
    </div>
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
  notifyEmail,
  onNotifyEmailChange,
  userInput,
  stopping,
  onStop,
}: {
  runState: RunState;
  status: PublicStatus | null;
  elapsedSeconds: number;
  etaSecs: EtaResult;
  isAdmin: boolean;
  sessionId?: number | null;
  synthesizing?: boolean;
  notifyEmail?: string;
  onNotifyEmailChange?: (email: string) => void;
  userInput?: string;
  stopping?: boolean;
  onStop?: () => void;
}) {
  const [liveDetailsOpen, setLiveDetailsOpen] = useState(false);
  const [adminExpanded, setAdminExpanded] = useState(false);
  const [emailSaved, setEmailSaved] = useState(false);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const prevUserInputRef = useRef<string | undefined>(undefined);
  const emailSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (prevUserInputRef.current !== userInput) {
      prevUserInputRef.current = userInput;
      setPromptExpanded(false);
    }
  }, [userInput]);

  useEffect(() => {
    return () => {
      if (emailSaveTimeoutRef.current) clearTimeout(emailSaveTimeoutRef.current);
    };
  }, []);

  const completedCount = status?.effectiveCompletedCount ?? status?.completedCount ?? 0;
  const routePhaseCount = status?.effectiveTotalPhases ?? status?.routePhaseCount ?? 1;
  const totalRetries = status?.totalRetries ?? 0;
  const synthesisInProgress = synthesizing ?? !!status?.synthesisInProgress;
  const phaseTimeline = status?.phaseTimeline ?? [];
  const executionTrace = status?.executionTrace ?? null;
  const uiState = useMemo(
    () => deriveRunUiState(runState, completedCount, routePhaseCount, totalRetries, synthesisInProgress, phaseTimeline, status?.outputStatus),
    [runState, completedCount, routePhaseCount, totalRetries, synthesisInProgress, phaseTimeline, status?.outputStatus],
  );
  const copy = RUN_UI_COPY[uiState];
  const badgeStyle = badgeStyles(copy.badge);
  const progress = useMemo(() => {
    if (routePhaseCount <= 0) return 0;
    if (runState === "completed") return 1;
    return Math.min(completedCount / routePhaseCount, 1);
  }, [completedCount, routePhaseCount, runState]);
  const activityFeed = useMemo(() => deriveActivityFeed(uiState, progress), [uiState, progress]);
  const activeStepIndex = getCurrentStepIndex(uiState, progress);
  const isActiveRun = runState === "running";
  const hasEta = etaSecs === "calculating" || etaSecs === "imminent" || (typeof etaSecs === "number" && etaSecs > 0);
  const hasValidEmail = Boolean(notifyEmail?.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(notifyEmail.trim()));
  const validationLoops = useMemo(() => phaseTimeline.filter((phase) => phase.retries > 0).length, [phaseTimeline]);
  const perStageTiming = useMemo(() => (
    executionTrace?.map((trace: ExecutionTraceSignal) => ({
      phase: trace.phase,
      durationMs: trace.finished - trace.started,
      status: trace.status,
    })) ?? []
  ), [executionTrace]);

  const commitNotifyEmail = async (email: string) => {
    if (emailSaveTimeoutRef.current) clearTimeout(emailSaveTimeoutRef.current);
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) return;
    try {
      const response = await fetch("/api/public/active-session/notify-email", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      if (response.ok) {
        setEmailSaved(true);
        emailSaveTimeoutRef.current = setTimeout(() => setEmailSaved(false), 3000);
      }
    } catch (error) {
      console.warn("[analysis-panel] Email save failed:", error);
    }
  };

  return (
    <section
      className="rounded-2xl overflow-hidden max-w-3xl mx-auto"
      style={{ background: "linear-gradient(180deg, #10151c 0%, #0b0f14 100%)", border: "1px solid rgba(255,255,255,0.10)" }}
      data-testid="panel-analysis-in-progress"
      aria-label="Analysis in progress"
    >
      {userInput?.trim() && (
        <div className="px-4 sm:px-6 py-3 border-b border-white/[0.07]" data-testid="panel-user-prompt">
          <div className="text-[11px] uppercase tracking-[0.16em] mb-1.5" style={{ color: "rgba(165,243,252,0.62)" }}>
            Your question
          </div>
          <div
            className="text-sm leading-relaxed"
            style={{
              color: "rgba(229,233,240,0.78)",
              overflow: "hidden",
              display: "-webkit-box",
              WebkitBoxOrient: "vertical",
              ...(promptExpanded ? {} : { WebkitLineClamp: 2 }),
            } as CSSProperties}
            data-testid="text-user-prompt"
          >
            {userInput.trim()}
          </div>
          {userInput.trim().length > 160 && (
            <button
              type="button"
              className="mt-1.5 text-xs inline-flex items-center gap-1 transition-opacity hover:opacity-80"
              style={{ color: "rgba(165,243,252,0.72)" }}
              onClick={() => setPromptExpanded((open) => !open)}
              data-testid="button-prompt-expand"
            >
              {promptExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              {promptExpanded ? "Show less" : "Show more"}
            </button>
          )}
        </div>
      )}

      <div className="px-4 sm:px-8 pt-7 sm:pt-9 pb-6 text-center">
        <span
          className="inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-medium tracking-wide"
          style={{ color: badgeStyle.color, background: badgeStyle.background, border: `1px solid ${badgeStyle.border}` }}
          data-testid="badge-status"
          aria-live="polite"
        >
          {copy.badge}
        </span>
        <h2 className="mt-4 text-xl sm:text-2xl font-semibold tracking-tight text-white" data-testid="text-analysis-title">
          {copy.title}
        </h2>
        <p className="mt-2 max-w-md mx-auto text-sm leading-relaxed" style={{ color: "rgba(229,233,240,0.62)" }} data-testid="text-subheader">
          {copy.subtext}
        </p>

        <div className="mt-4 sm:mt-5">
          <ConvergenceField progress={progress} />
        </div>

        <div className="mt-2 flex items-center justify-center gap-1.5 sm:gap-2.5" data-testid="stage-progress-rail" aria-label={`Current analysis step: ${LIVE_STEPS[Math.min(activeStepIndex, LIVE_STEPS.length - 1)]}`}>
          {LIVE_STEPS.map((label, index) => {
            const complete = index < activeStepIndex || uiState === "completed";
            const active = index === activeStepIndex && uiState !== "completed";
            return (
              <span
                key={label}
                title={label}
                className="rounded-full transition-colors duration-700 motion-reduce:transition-none"
                style={{
                  width: active ? 28 : 8,
                  height: 8,
                  background: complete
                    ? "rgba(165,243,252,0.78)"
                    : active
                      ? "rgba(45,212,216,0.95)"
                      : "rgba(255,255,255,0.14)",
                }}
              />
            );
          })}
        </div>
      </div>

      <div className="px-4 sm:px-6 py-3 border-y border-white/[0.07] flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs" style={{ color: "rgba(229,233,240,0.62)" }}>
        <span className="inline-flex items-center gap-1.5" data-testid="text-elapsed">
          <Clock className="w-3.5 h-3.5" style={{ color: "rgba(165,243,252,0.65)" }} />
          {elapsedSeconds > 0 ? `${fmtTime(elapsedSeconds)} elapsed` : "Just started"}
        </span>
        {isActiveRun && hasEta && (
          <span
            className="inline-flex items-center gap-1.5"
            data-testid="text-session-eta"
            data-eta-seconds={etaSecs === "calculating" ? -1 : etaSecs === "imminent" ? 0 : etaSecs}
          >
            {etaLabel(etaSecs)}
          </span>
        )}
        {isActiveRun && (
          <span className="inline-flex items-center gap-1.5" data-testid="panel-safe-to-close">
            <Shield className="w-3.5 h-3.5" style={{ color: "rgba(134,239,172,0.78)" }} />
            Safe to leave this page
          </span>
        )}
      </div>

      {isActiveRun && (
        <div className="px-4 sm:px-6 py-3 border-b border-white/[0.07]">
          {hasValidEmail ? (
            <div className="flex items-center justify-center gap-2 text-xs" style={{ color: "rgba(229,233,240,0.64)" }} data-testid="text-notify-email-status">
              <Mail className="w-3.5 h-3.5" style={{ color: "rgba(165,243,252,0.62)" }} />
              We’ll email you at {notifyEmail?.trim()} when it’s ready.
            </div>
          ) : onNotifyEmailChange ? (
            <div className="max-w-md mx-auto">
              <label className="sr-only" htmlFor="notify-email">Email me when it is ready</label>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs shrink-0" style={{ color: "rgba(229,233,240,0.62)" }}>
                  <Mail className="w-3.5 h-3.5" style={{ color: "rgba(165,243,252,0.62)" }} />
                  Email me when it’s ready
                </span>
                <input
                  id="notify-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  data-testid="input-notify-email-inline"
                  placeholder="you@example.com"
                  value={notifyEmail ?? ""}
                  onChange={(event) => onNotifyEmailChange(event.target.value)}
                  onBlur={(event) => commitNotifyEmail(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      commitNotifyEmail((event.target as HTMLInputElement).value);
                    }
                  }}
                  className="min-w-0 flex-1 rounded-lg px-3 py-2 text-sm outline-none"
                  style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.11)", color: "rgba(255,255,255,0.82)", fontSize: "16px" }}
                />
              </div>
              {emailSaved && <div className="mt-1.5 text-center text-xs" style={{ color: "rgba(134,239,172,0.82)" }} data-testid="text-email-saved">Email saved</div>}
            </div>
          ) : null}
        </div>
      )}

      <div>
        <button
          type="button"
          className="w-full px-4 sm:px-6 py-3 flex items-center justify-between text-left transition-colors hover:bg-white/[0.02]"
          onClick={() => setLiveDetailsOpen((open) => !open)}
          data-testid="button-live-details-toggle"
          aria-expanded={liveDetailsOpen}
        >
          <span className="text-sm font-medium" style={{ color: "rgba(229,233,240,0.78)" }}>See live details</span>
          {liveDetailsOpen ? <ChevronUp className="w-4 h-4 text-white/50" /> : <ChevronDown className="w-4 h-4 text-white/50" />}
        </button>
        {liveDetailsOpen && (
          <div className="px-4 sm:px-6 pb-4 space-y-2" data-testid="panel-live-details">
            {activityFeed.map((entry) => (
              <div key={entry.id} className="flex items-center gap-2.5 text-sm" data-testid={`activity-${entry.state}-${entry.id}`}>
                {entry.state === "completed" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: "rgba(134,239,172,0.86)" }} />
                ) : entry.state === "active" ? (
                  <span className="w-4 h-4 rounded-full shrink-0 border-2" style={{ borderColor: "rgba(45,212,216,0.88)", background: "rgba(45,212,216,0.18)" }} />
                ) : (
                  <Circle className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(255,255,255,0.22)" }} />
                )}
                <span style={{ color: entry.state === "pending" ? "rgba(229,233,240,0.38)" : "rgba(229,233,240,0.76)" }}>{entry.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {isActiveRun && onStop && (
        <div className="px-4 sm:px-6 pb-4 flex justify-center">
          <button
            type="button"
            onClick={onStop}
            disabled={stopping}
            data-testid="button-stop-run"
            aria-busy={stopping}
            className="inline-flex items-center gap-1.5 text-xs transition-colors disabled:opacity-40"
            style={{ color: "rgba(229,233,240,0.48)" }}
          >
            <Square className="w-3 h-3 fill-current" />
            {stopping ? "Stopping analysis…" : "Stop this analysis"}
          </button>
        </div>
      )}

      {isAdmin && (
        <div className="border-t border-white/[0.07]">
          <button
            type="button"
            className="w-full px-4 sm:px-6 py-3 flex items-center justify-between text-left"
            style={{ color: "rgba(165,243,252,0.70)" }}
            onClick={() => setAdminExpanded((open) => !open)}
            data-testid="button-admin-trace-toggle"
            aria-expanded={adminExpanded}
          >
            <span className="text-xs uppercase tracking-[0.14em]">Technical details</span>
            {adminExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          {adminExpanded && (
            <div className="px-4 sm:px-6 pb-4 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <AdminStat label="Steps" value={`${completedCount} / ${routePhaseCount}`} testId="admin-phase-count" />
                <AdminStat label="Retries" value={String(totalRetries)} testId="admin-retries" />
                <AdminStat label="Re-checks" value={String(validationLoops)} testId="admin-validation-loops" />
                <AdminStat label="Elapsed" value={elapsedSeconds > 0 ? fmtTime(elapsedSeconds) : "--"} testId="admin-elapsed" />
              </div>
              {sessionId != null && <div className="text-xs text-white/35">Session #{sessionId}</div>}
              {perStageTiming.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs uppercase tracking-[0.14em] text-white/40">Per-step timing</div>
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {perStageTiming.map((timing, index) => (
                      <div key={`${timing.phase}-${index}`} className="flex items-center gap-2 text-xs text-white/55" data-testid={`admin-stage-timing-${index}`}>
                        <span>Phase {timing.phase}</span>
                        <span>{timing.status}</span>
                        <span className="text-white/35">{timing.durationMs > 0 ? `${(timing.durationMs / 1000).toFixed(1)}s` : "--"}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function AdminStat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-lg px-2.5 py-2" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}>
      <div className="text-[10px] uppercase tracking-wider text-white/40">{label}</div>
      <div className="mt-0.5 text-sm font-medium text-white/80" data-testid={testId}>{value}</div>
    </div>
  );
}