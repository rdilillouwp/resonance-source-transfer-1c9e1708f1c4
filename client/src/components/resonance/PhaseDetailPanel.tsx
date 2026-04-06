import { useState, useEffect, useCallback, useMemo } from "react";
import { X, CheckCircle2, Loader2, Circle, AlertTriangle, SkipForward, RotateCw, Layers } from "lucide-react";
import type { PhaseTimelineEntry, RunState, PhaseState } from "./wheelTypes";
import { DEFAULT_PHASE_LABELS, PHASE_CATEGORY_MAP, PHASE_ID_CATEGORY_MAP, CATEGORY_ORDER, CATEGORY_RING_COLORS, PHASE_DESCRIPTIONS } from "./wheelConfig";
import { TierDeepDiveSheet } from "./TierDeepDiveSheet";

interface PhaseDetailPanelProps {
  open: boolean;
  onClose: () => void;
  phaseTimeline: PhaseTimelineEntry[];
  runState: RunState;
}

const STATE_CONFIG: Record<PhaseState | "pending", { label: string; color: string; icon: typeof CheckCircle2 }> = {
  complete: { label: "Complete", color: "rgba(74,222,128,0.90)", icon: CheckCircle2 },
  processing: { label: "Processing", color: "rgba(207,164,92,0.95)", icon: Loader2 },
  pending: { label: "Pending", color: "rgba(255,255,255,0.30)", icon: Circle },
  retry: { label: "Retrying", color: "rgba(251,191,36,0.90)", icon: RotateCw },
  hardlock: { label: "Blocked", color: "rgba(255,92,92,0.90)", icon: AlertTriangle },
  skipped: { label: "Skipped", color: "rgba(255,255,255,0.25)", icon: SkipForward },
  timed_out: { label: "Timed Out", color: "rgba(251,146,60,0.90)", icon: AlertTriangle },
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
  const [selectedTierIdx, setSelectedTierIdx] = useState<number | null>(null);

  const handleEscape = useCallback((e: KeyboardEvent) => {
    if (e.key === "Escape") {
      if (selectedTierIdx !== null) {
        setSelectedTierIdx(null);
      } else {
        onClose();
      }
    }
  }, [onClose, selectedTierIdx]);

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
    phaseTimeline.forEach(p => { m[p.phaseNumber] = p.label || DEFAULT_PHASE_LABELS[p.phaseNumber] || `Phase ${p.phaseNumber}`; });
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

    const result: { name: string; phases: number[]; catIdx: number; doneCount: number }[] = [];
    let catIdx = 0;
    for (const cat of CATEGORY_ORDER) {
      const phases = buckets.get(cat);
      if (phases && phases.length > 0) {
        const doneCount = phases.filter(n => getState(n) === "complete").length;
        result.push({ name: cat, phases, catIdx, doneCount });
        catIdx++;
      }
    }
    const other = buckets.get("OTHER");
    if (other && other.length > 0) {
      const doneCount = other.filter(n => getState(n) === "complete").length;
      result.push({ name: "OTHER", phases: other, catIdx, doneCount });
    }
    return result;
  }, [phaseTimeline, getState]);

  if (!open) return null;

  const statusLabel = runState === "idle" || runState === "error" ? "Ready"
    : runState === "running" ? "Analyzing"
    : runState === "failed" ? "Failed"
    : runState === "completed" || runState === "completed_with_errors" ? "Complete" : "Needs Review";

  const selectedTier = selectedTierIdx !== null ? grouped[selectedTierIdx] ?? null : null;
  const nextTierName = selectedTierIdx !== null && selectedTierIdx + 1 < grouped.length
    ? grouped[selectedTierIdx + 1].name
    : null;

  return (
    <>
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
            border: "1px solid rgba(207,164,92,0.15)",
            boxShadow: "0 -8px 40px rgba(0,0,0,0.6), 0 0 20px rgba(207,164,92,0.06)",
          }}
          data-testid="phase-detail-panel"
        >
          <div
            className="flex items-center justify-between px-4 py-3 shrink-0"
            style={{ borderBottom: "1px solid rgba(207,164,92,0.10)", background: "rgba(207,164,92,0.03)" }}
          >
            <div className="flex items-center gap-3">
              <span
                className="font-orbitron text-[13px] uppercase tracking-[0.18em] font-semibold"
                style={{ color: "rgba(207,164,92,0.95)" }}
                data-testid="text-phase-panel-title"
              >
                Engine Phases
              </span>
              <span
                className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
                style={{
                  color: runState === "completed" ? "rgba(74,222,128,0.95)" : "rgba(207,164,92,0.85)",
                  background: runState === "completed" ? "rgba(74,222,128,0.08)" : "rgba(207,164,92,0.06)",
                  border: `1px solid ${runState === "completed" ? "rgba(74,222,128,0.20)" : "rgba(207,164,92,0.15)"}`,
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

          <div className="overflow-y-auto flex-1 px-4 py-3 space-y-4" style={{ scrollbarWidth: "thin", scrollbarColor: "rgba(207,164,92,0.15) transparent" }}>
            {grouped.map(({ name, phases, catIdx, doneCount }, groupIdx) => {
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
                    <div className="flex items-center gap-2">
                      <span
                        className="text-[10px] font-mono"
                        style={{ color: "rgba(229,233,240,0.45)" }}
                      >
                        {doneCount}/{phases.length}
                      </span>
                      <button
                        onClick={() => setSelectedTierIdx(groupIdx)}
                        data-testid={`button-tier-deep-dive-${name.toLowerCase()}`}
                        className="flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[9px] uppercase tracking-[0.1em] transition-all"
                        style={{
                          background: `${catColor.color}08`,
                          color: catColor.color,
                          border: `1px solid ${catColor.color}25`,
                          opacity: 0.7,
                        }}
                        onMouseEnter={e => { (e.currentTarget as HTMLElement).style.opacity = "1"; }}
                        onMouseLeave={e => { (e.currentTarget as HTMLElement).style.opacity = "0.7"; }}
                      >
                        <Layers className="w-2.5 h-2.5" />
                        DEEP DIVE
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    {phases.map(num => {
                      const state = getState(num);
                      const label = timelineLabels[num] ?? DEFAULT_PHASE_LABELS[num] ?? `Phase ${num}`;
                      const desc = PHASE_DESCRIPTIONS[num] ?? "";
                      const cfg = STATE_CONFIG[state] ?? STATE_CONFIG.pending;
                      return (
                        <div
                          key={num}
                          className="flex items-start gap-2.5 py-1.5 px-2.5 rounded-lg transition-colors"
                          style={{
                            background: state === "processing" ? "rgba(207,164,92,0.04)" : state === "retry" ? "rgba(251,191,36,0.04)" : "transparent",
                            border: state === "processing" ? "1px solid rgba(207,164,92,0.10)" : "1px solid transparent",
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
                                style={{ color: state === "complete" ? "rgba(229,233,240,0.80)" : state === "processing" ? "rgba(207,164,92,0.95)" : "rgba(229,233,240,0.50)" }}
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

      <TierDeepDiveSheet
        open={selectedTierIdx !== null}
        onClose={() => setSelectedTierIdx(null)}
        tier={selectedTier ? {
          name: selectedTier.name,
          catIdx: selectedTier.catIdx,
          phases: selectedTier.phases,
          getState,
          timelineLabels,
        } : null}
        nextTierName={nextTierName}
      />
    </>
  );
}
