import { useEffect, useCallback, useMemo, useState } from "react";
import { X, CheckCircle2, Loader2, Circle, AlertTriangle, SkipForward, RotateCw, ChevronDown, ChevronRight, ArrowLeftRight } from "lucide-react";
import type { PhaseTimelineEntry, RunState, PhaseState } from "./wheelTypes";
import { DEFAULT_PHASE_LABELS, PHASE_CATEGORY_MAP, PHASE_ID_CATEGORY_MAP, PHASE_STRING_ID_LABELS, CATEGORY_ORDER, CATEGORY_RING_COLORS, PHASE_DESCRIPTIONS, PHASE_STRING_ID_DESCRIPTIONS } from "./wheelConfig";

interface ComparisonSessionSummary {
  sessionId: number;
  provider: string;
  status: string;
  completedCount: number;
  routePhaseCount: number;
}

interface PhaseDetailPanelProps {
  open: boolean;
  onClose: () => void;
  phaseTimeline: PhaseTimelineEntry[];
  runState: RunState;
  comparisonSessions?: ComparisonSessionSummary[] | null;
}

const STATE_CONFIG: Record<PhaseState | "pending", { label: string; color: string; icon: typeof CheckCircle2 }> = {
  complete: { label: "Complete", color: "rgba(74,222,128,0.90)", icon: CheckCircle2 },
  processing: { label: "Processing", color: "rgba(45,212,216,0.95)", icon: Loader2 },
  pending: { label: "Pending", color: "rgba(255,255,255,0.30)", icon: Circle },
  retry: { label: "Retrying", color: "rgba(251,191,36,0.90)", icon: RotateCw },
  hardlock: { label: "Blocked", color: "rgba(255,92,92,0.90)", icon: AlertTriangle },
  skipped: { label: "Skipped", color: "rgba(255,255,255,0.25)", icon: SkipForward },
  timed_out: { label: "Timed Out", color: "rgba(251,146,60,0.90)", icon: AlertTriangle },
  degraded: { label: "Degraded", color: "rgba(245,158,11,0.90)", icon: AlertTriangle },
};

const ACTIVE_STATES: Set<PhaseState> = new Set(["processing", "retry", "hardlock", "timed_out"]);

function StatusIcon({ state }: { state: PhaseState }) {
  const cfg = STATE_CONFIG[state] ?? STATE_CONFIG.pending;
  const Icon = cfg.icon;
  const extraClass = state === "processing" ? "animate-spin" : "";
  return <Icon className={`w-3.5 h-3.5 shrink-0 ${extraClass}`} style={{ color: cfg.color }} />;
}

function getCategoryColor(catIdx: number) {
  return CATEGORY_RING_COLORS[catIdx % CATEGORY_RING_COLORS.length];
}

const PROVIDER_LABELS: Record<string, string> = {
  openai: "GPT-5", anthropic: "Claude", google: "Gemini",
};

function getProviderLabel(p: string): string {
  return PROVIDER_LABELS[p] ?? p.toUpperCase().slice(0, 8);
}

export function PhaseDetailPanel({ open, onClose, phaseTimeline, runState, comparisonSessions }: PhaseDetailPanelProps) {
  const handleEscape = useCallback((e: KeyboardEvent) => {
    if (e.key === "Escape") onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [open, handleEscape]);

  const stateMap = useMemo(() => {
    const m = new Map<number, PhaseState>();
    phaseTimeline.forEach(p => m.set(p.phaseNumber, p.state));
    return m;
  }, [phaseTimeline]);

  const getState = useCallback((n: number): PhaseState => stateMap.get(n) ?? "pending", [stateMap]);

  const timelineLabels = useMemo(() => {
    const m: Record<number, string> = {};
    phaseTimeline.forEach(p => {
      m[p.phaseNumber] =
        p.label ||
        (p.phaseId ? PHASE_STRING_ID_LABELS[p.phaseId] : undefined) ||
        DEFAULT_PHASE_LABELS[p.phaseNumber] ||
        `Phase ${p.phaseNumber}`;
    });
    return m;
  }, [phaseTimeline]);

  const timelinePhaseIds = useMemo(() => {
    const m: Record<number, string> = {};
    phaseTimeline.forEach(p => {
      if (p.phaseId) m[p.phaseNumber] = p.phaseId;
    });
    return m;
  }, [phaseTimeline]);

  const grouped = useMemo(() => {
    const activeEntries = phaseTimeline.filter(p => p.state !== "skipped");
    if (activeEntries.length === 0) return [];

    const buckets = new Map<string, number[]>();
    for (const entry of activeEntries) {
      let cat: string;
      if (entry.phaseId && PHASE_ID_CATEGORY_MAP[entry.phaseId]) {
        cat = PHASE_ID_CATEGORY_MAP[entry.phaseId];
      } else if (PHASE_CATEGORY_MAP[entry.phaseNumber]) {
        cat = PHASE_CATEGORY_MAP[entry.phaseNumber];
      } else {
        cat = "OTHER";
      }
      if (!buckets.has(cat)) buckets.set(cat, []);
      buckets.get(cat)!.push(entry.phaseNumber);
    }

    const result: { name: string; phases: number[]; catIdx: number; doneCount: number; allDone: boolean }[] = [];
    let catIdx = 0;
    for (const cat of CATEGORY_ORDER) {
      const phases = buckets.get(cat);
      if (phases && phases.length > 0) {
        const doneCount = phases.filter(n => getState(n) === "complete").length;
        result.push({ name: cat, phases, catIdx, doneCount, allDone: doneCount === phases.length });
        catIdx++;
      }
    }
    const other = buckets.get("OTHER");
    if (other && other.length > 0) {
      const doneCount = other.filter(n => getState(n) === "complete").length;
      result.push({ name: "OTHER", phases: other, catIdx, doneCount, allDone: doneCount === other.length });
    }
    return result;
  }, [phaseTimeline, getState]);

  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());

  const toggleCategory = useCallback((name: string) => {
    setExpandedCategories(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);

  if (!open) return null;

  const statusLabel = runState === "idle" || runState === "error" ? "Ready"
    : runState === "running" ? "Analyzing"
    : runState === "failed" ? "Failed"
    : runState === "completed" || runState === "completed_with_errors" ? "Complete" : "Needs Review";

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center"
      data-testid="phase-detail-overlay"
    >
      <div
        className="absolute inset-0"
        style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)", cursor: "pointer" }}
        onClick={onClose}
        data-testid="phase-detail-backdrop"
      />
      <div
        className="relative w-full sm:max-w-lg max-h-[85vh] sm:max-h-[80vh] flex flex-col rounded-t-2xl sm:rounded-2xl overflow-hidden animate-in slide-in-from-bottom duration-300"
        style={{
          background: "rgba(8,11,16,0.97)",
          border: "1px solid rgba(45,212,216,0.15)",
          boxShadow: "0 -8px 40px rgba(0,0,0,0.6), 0 0 20px rgba(45,212,216,0.06)",
        }}
        data-testid="phase-detail-panel"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-3 shrink-0"
          style={{ borderBottom: "1px solid rgba(45,212,216,0.10)", background: "rgba(45,212,216,0.03)" }}
        >
          <div className="flex items-center gap-3">
            <span
              className="font-orbitron text-[13px] uppercase tracking-[0.18em] font-semibold"
              style={{ color: "rgba(45,212,216,0.95)" }}
              data-testid="text-phase-panel-title"
            >
              Engine Phases
            </span>
            <span
              className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
              style={{
                color: runState === "completed" ? "rgba(74,222,128,0.95)" : "rgba(45,212,216,0.85)",
                background: runState === "completed" ? "rgba(74,222,128,0.08)" : "rgba(45,212,216,0.06)",
                border: `1px solid ${runState === "completed" ? "rgba(74,222,128,0.20)" : "rgba(45,212,216,0.15)"}`,
              }}
              data-testid="badge-panel-status"
            >
              {statusLabel}
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg transition-colors hover:bg-white/5"
            style={{ color: "rgba(229,233,240,0.60)" }}
            data-testid="button-close-phase-panel"
            aria-label="Close phase detail panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div
          className="overflow-y-auto flex-1 px-3 py-3 space-y-2.5"
          style={{ scrollbarWidth: "thin", scrollbarColor: "rgba(45,212,216,0.15) transparent" }}
        >
          {/* Comparison mode: per-model breakdown */}
          {comparisonSessions && comparisonSessions.length > 0 && (
            <div
              className="rounded-xl overflow-hidden mb-1"
              style={{ border: "1px solid rgba(45,212,216,0.14)", background: "rgba(45,212,216,0.03)" }}
              data-testid="comparison-phases-breakdown"
            >
              <div
                className="px-3 py-2 flex items-center gap-2"
                style={{ borderBottom: "1px solid rgba(45,212,216,0.08)", background: "rgba(45,212,216,0.04)" }}
              >
                <ArrowLeftRight className="w-3 h-3" style={{ color: "rgba(45,212,216,0.70)" }} />
                <span className="text-[10px] font-mono uppercase tracking-[0.18em] font-bold" style={{ color: "rgba(45,212,216,0.80)" }}>
                  Comparison Progress
                </span>
              </div>
              <div className="px-3 py-2.5 space-y-2">
                {comparisonSessions.map(s => {
                  const effectiveCompleted = s.status === "running"
                    ? Math.min(s.completedCount + 1, s.routePhaseCount)
                    : s.completedCount;
                  const ratio = s.routePhaseCount > 0 ? effectiveCompleted / s.routePhaseCount : 0;
                  const pct = Math.round(ratio * 100);
                  const isDone = s.status === "completed";
                  const isFailed = s.status === "failed" || s.status === "hardlocked";
                  const barColor = isFailed ? "rgba(255,92,92,0.80)" : isDone ? "rgba(74,222,128,0.85)" : "rgba(45,212,216,0.85)";
                  return (
                    <div key={s.sessionId} data-testid={`comparison-model-progress-${s.provider}`}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[11px] font-mono font-bold" style={{ color: isDone ? "rgba(74,222,128,0.90)" : isFailed ? "rgba(255,92,92,0.80)" : "rgba(45,212,216,0.85)" }}>
                          {getProviderLabel(s.provider)}
                        </span>
                        <span className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.50)" }}>
                          {effectiveCompleted}/{s.routePhaseCount}
                          {s.status === "running" && <span className="ml-1.5 text-[9px] animate-pulse" style={{ color: "rgba(45,212,216,0.60)" }}>●</span>}
                          {isDone && <span className="ml-1.5 text-[9px]" style={{ color: "rgba(74,222,128,0.80)" }}>✓</span>}
                        </span>
                      </div>
                      <div className="h-[3px] rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
                        <div
                          className="h-full rounded-full transition-all duration-700"
                          style={{ width: `${pct}%`, background: barColor }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {grouped.map(({ name, phases, catIdx, doneCount, allDone }) => {
            const catColor = getCategoryColor(catIdx);
            const pct = phases.length > 0 ? (doneCount / phases.length) * 100 : 0;
            const isCollapsed = allDone && !expandedCategories.has(name);

            const activePhases = phases.filter(n => ACTIVE_STATES.has(getState(n)));
            const completedPhases = phases.filter(n => getState(n) === "complete");
            const otherPhases = phases.filter(n => !ACTIVE_STATES.has(getState(n)) && getState(n) !== "complete");

            const orderedPhases = [...activePhases, ...otherPhases, ...completedPhases];

            return (
              <div
                key={name}
                data-testid={`phase-group-${name.toLowerCase()}`}
                className="rounded-xl overflow-hidden"
                style={{
                  border: `1px solid ${catColor.dim}`,
                  background: "rgba(255,255,255,0.015)",
                }}
              >
                {/* Category header */}
                <div
                  className="px-3 pt-2.5 pb-2"
                  style={{ borderBottom: isCollapsed ? "none" : `1px solid ${catColor.dim}` }}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <div
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ background: catColor.color, boxShadow: `0 0 4px ${catColor.glow}` }}
                      />
                      <span
                        className="text-[11px] font-mono font-bold uppercase tracking-[0.15em]"
                        style={{ color: catColor.color }}
                      >
                        {name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className="text-[10px] font-mono"
                        style={{ color: "rgba(229,233,240,0.40)" }}
                      >
                        {doneCount}/{phases.length}
                      </span>
                      {allDone && (
                        <button
                          onClick={() => toggleCategory(name)}
                          className="flex items-center gap-1 text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded transition-colors hover:bg-white/5"
                          style={{ color: "rgba(229,233,240,0.35)" }}
                          data-testid={`button-toggle-category-${name.toLowerCase()}`}
                        >
                          {isCollapsed ? (
                            <>
                              <ChevronRight className="w-2.5 h-2.5" />
                              Show {phases.length} completed
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-2.5 h-2.5" />
                              Hide
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div
                    className="h-[3px] rounded-full overflow-hidden"
                    style={{ background: "rgba(255,255,255,0.06)" }}
                    data-testid={`progress-bar-track-${name.toLowerCase()}`}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        background: catColor.color,
                        boxShadow: pct > 0 ? `0 0 6px ${catColor.glow}` : "none",
                        transition: "width 500ms cubic-bezier(0.4, 0, 0.2, 1), box-shadow 500ms ease",
                      }}
                      data-testid={`progress-bar-fill-${name.toLowerCase()}`}
                    />
                  </div>
                </div>

                {/* Phase rows — hidden when collapsed */}
                {!isCollapsed && (
                  <div className="relative">
                    {/* Vertical connector line */}
                    <div
                      className="absolute top-0 bottom-0 left-3"
                      style={{
                        width: "1px",
                        background: `linear-gradient(to bottom, ${catColor.dim}, transparent)`,
                      }}
                    />

                    <div className="pl-6 pr-3 py-2 space-y-1">
                      {orderedPhases.map(num => {
                        const state = getState(num);
                        const label = timelineLabels[num] ?? DEFAULT_PHASE_LABELS[num] ?? `Phase ${num}`;
                        const phaseId = timelinePhaseIds[num];
                        const desc = PHASE_DESCRIPTIONS[num] || (phaseId ? PHASE_STRING_ID_DESCRIPTIONS[phaseId] : undefined) || "";
                        const isActive = ACTIVE_STATES.has(state);
                        const isDone = state === "complete";

                        return (
                          <div
                            key={num}
                            className="flex items-start gap-2 rounded-lg transition-colors"
                            style={{
                              padding: isActive ? "5px 8px" : "3px 8px",
                              background: state === "processing"
                                ? "rgba(45,212,216,0.05)"
                                : state === "retry"
                                ? "rgba(251,191,36,0.05)"
                                : state === "hardlock"
                                ? "rgba(255,92,92,0.05)"
                                : state === "degraded"
                                ? "rgba(245,158,11,0.05)"
                                : "transparent",
                              border: isActive
                                ? `1px solid ${state === "processing" ? "rgba(45,212,216,0.12)" : state === "retry" ? "rgba(251,191,36,0.12)" : "rgba(255,92,92,0.12)"}`
                                : state === "degraded"
                                ? "1px solid rgba(245,158,11,0.18)"
                                : "1px solid transparent",
                            }}
                            data-testid={`phase-item-${num}`}
                          >
                            <div className="mt-0.5 shrink-0">
                              <StatusIcon state={state} />
                            </div>
                            <div className="flex-1 min-w-0">
                              <span
                                className="text-[11px] font-mono font-bold tracking-wider"
                                style={{
                                  color: isDone
                                    ? "rgba(229,233,240,0.50)"
                                    : state === "degraded"
                                    ? "rgba(245,158,11,0.85)"
                                    : isActive
                                    ? "rgba(229,233,240,0.90)"
                                    : "rgba(229,233,240,0.45)",
                                }}
                              >
                                {num}. {label}
                              </span>
                              {isActive && desc && (
                                <div
                                  className="text-[10px] font-mono mt-0.5 leading-relaxed"
                                  style={{ color: "rgba(229,233,240,0.38)" }}
                                >
                                  {desc}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
