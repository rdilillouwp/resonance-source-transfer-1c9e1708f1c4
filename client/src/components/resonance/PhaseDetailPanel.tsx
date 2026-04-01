import { useEffect, useCallback } from "react";
import { X, CheckCircle2, Loader2, Circle, AlertTriangle, SkipForward, RotateCw } from "lucide-react";
import type { PhaseTimelineEntry, RunState, PhaseState } from "./wheelTypes";
import { DEFAULT_PHASE_LABELS, PHASE_CATEGORY_MAP, CATEGORY_ORDER, CATEGORY_RING_COLORS, PHASE_DESCRIPTIONS } from "./wheelConfig";

interface PhaseDetailPanelProps {
  open: boolean;
  onClose: () => void;
  phaseTimeline: PhaseTimelineEntry[];
  runState: RunState;
}

const STATE_CONFIG: Record<PhaseState | "pending", { label: string; color: string; icon: typeof CheckCircle2 }> = {
  complete: { label: "Complete", color: "rgba(74,222,128,0.90)", icon: CheckCircle2 },
  processing: { label: "Processing", color: "rgba(0,229,255,0.95)", icon: Loader2 },
  pending: { label: "Pending", color: "rgba(255,255,255,0.30)", icon: Circle },
  retry: { label: "Retrying", color: "rgba(251,191,36,0.90)", icon: RotateCw },
  hardlock: { label: "Blocked", color: "rgba(255,92,92,0.90)", icon: AlertTriangle },
  skipped: { label: "Skipped", color: "rgba(255,255,255,0.25)", icon: SkipForward },
};

function StatusIcon({ state }: { state: PhaseState }) {
  const cfg = STATE_CONFIG[state] ?? STATE_CONFIG.pending;
  const Icon = cfg.icon;
  const extraClass = state === "processing" ? "animate-spin" : "";
  return <Icon className={`w-3.5 h-3.5 shrink-0 ${extraClass}`} style={{ color: cfg.color }} />;
}

function getCategoryColor(catIdx: number) {
  return CATEGORY_RING_COLORS[catIdx % CATEGORY_RING_COLORS.length];
}

export function PhaseDetailPanel({ open, onClose, phaseTimeline, runState }: PhaseDetailPanelProps) {
  const handleEscape = useCallback((e: KeyboardEvent) => {
    if (e.key === "Escape") onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [open, handleEscape]);

  if (!open) return null;

  const stateMap = new Map<number, PhaseState>();
  phaseTimeline.forEach(p => stateMap.set(p.phaseNumber, p.state));
  const getState = (n: number): PhaseState => stateMap.get(n) ?? "pending";

  const grouped = CATEGORY_ORDER.map((cat, catIdx) => {
    const phases = Object.entries(PHASE_CATEGORY_MAP)
      .filter(([, c]) => c === cat)
      .map(([n]) => parseInt(n, 10))
      .sort((a, b) => a - b);
    const doneCount = phases.filter(n => getState(n) === "complete").length;
    return { name: cat, phases, catIdx, doneCount };
  });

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
          border: "1px solid rgba(0,229,255,0.15)",
          boxShadow: "0 -8px 40px rgba(0,0,0,0.6), 0 0 20px rgba(0,229,255,0.06)",
        }}
        data-testid="phase-detail-panel"
      >
        <div
          className="flex items-center justify-between px-4 py-3 shrink-0"
          style={{ borderBottom: "1px solid rgba(0,229,255,0.10)", background: "rgba(0,229,255,0.03)" }}
        >
          <div className="flex items-center gap-3">
            <span
              className="font-orbitron text-[13px] uppercase tracking-[0.18em] font-semibold"
              style={{ color: "rgba(0,229,255,0.95)" }}
              data-testid="text-phase-panel-title"
            >
              Engine Phases
            </span>
            <span
              className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
              style={{
                color: runState === "completed" ? "rgba(74,222,128,0.95)" : "rgba(0,229,255,0.85)",
                background: runState === "completed" ? "rgba(74,222,128,0.08)" : "rgba(0,229,255,0.06)",
                border: `1px solid ${runState === "completed" ? "rgba(74,222,128,0.20)" : "rgba(0,229,255,0.15)"}`,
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

        <div className="overflow-y-auto flex-1 px-4 py-3 space-y-4" style={{ scrollbarWidth: "thin", scrollbarColor: "rgba(0,229,255,0.15) transparent" }}>
          {grouped.map(({ name, phases, catIdx, doneCount }) => {
            const catColor = getCategoryColor(catIdx);
            return (
              <div key={name} data-testid={`phase-group-${name.toLowerCase()}`}>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full" style={{ background: catColor.color }} />
                    <span
                      className="text-[11px] font-mono font-bold uppercase tracking-[0.15em]"
                      style={{ color: catColor.color }}
                    >
                      {name}
                    </span>
                  </div>
                  <span
                    className="text-[10px] font-mono"
                    style={{ color: "rgba(229,233,240,0.45)" }}
                  >
                    {doneCount}/{phases.length}
                  </span>
                </div>
                <div className="space-y-1">
                  {phases.map(num => {
                    const state = getState(num);
                    const label = DEFAULT_PHASE_LABELS[num] ?? `Phase ${num}`;
                    const desc = PHASE_DESCRIPTIONS[num] ?? "";
                    const cfg = STATE_CONFIG[state] ?? STATE_CONFIG.pending;
                    return (
                      <div
                        key={num}
                        className="flex items-start gap-2.5 py-1.5 px-2.5 rounded-lg transition-colors"
                        style={{
                          background: state === "processing" ? "rgba(0,229,255,0.04)" : state === "retry" ? "rgba(251,191,36,0.04)" : "transparent",
                          border: state === "processing" ? "1px solid rgba(0,229,255,0.10)" : "1px solid transparent",
                        }}
                        data-testid={`phase-item-${num}`}
                      >
                        <div className="mt-0.5">
                          <StatusIcon state={state} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className="text-[11px] font-mono font-bold tracking-wider"
                              style={{ color: state === "complete" ? "rgba(229,233,240,0.80)" : state === "processing" ? "rgba(0,229,255,0.95)" : "rgba(229,233,240,0.50)" }}
                            >
                              {num}. {label}
                            </span>
                            <span
                              className="text-[9px] font-mono uppercase tracking-wider"
                              style={{ color: cfg.color }}
                            >
                              {cfg.label}
                            </span>
                          </div>
                          {desc && (
                            <div
                              className="text-[11px] font-mono mt-0.5 leading-relaxed"
                              style={{ color: "rgba(229,233,240,0.40)" }}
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
            );
          })}
        </div>
      </div>
    </div>
  );
}
