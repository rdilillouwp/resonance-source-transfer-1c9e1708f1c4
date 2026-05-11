import { useCallback, useEffect } from "react";
import { X, CheckCircle2, Loader2, Circle, AlertTriangle, SkipForward, RotateCw, ChevronRight } from "lucide-react";
import type { PhaseState } from "./wheelTypes";
import { DEFAULT_PHASE_LABELS, CATEGORY_RING_COLORS, PHASE_DESCRIPTIONS } from "./wheelConfig";

interface TierDeepDiveTierProps {
  name: string;
  catIdx: number;
  phases: number[];
  getState: (n: number) => PhaseState;
  timelineLabels: Record<number, string>;
}

interface TierDeepDiveSheetProps {
  open: boolean;
  onClose: () => void;
  tier: TierDeepDiveTierProps | null;
  nextTierName?: string | null;
}

const TIER_CORE_FUNCTIONS: Record<string, string> = {
  READING: "Catalogues raw input elements, decomposes signals, and maps sentiment vectors. Forms the foundational data layer for all downstream processing.",
  ANALYSIS: "Validates input recursively, constructs priority hierarchies, and begins output formation. Identifies structural dependencies and signal priorities.",
  STRUCTURE: "Assembles output bundles, applies marketing voice, constructs SEO elements, evaluates suppression risk, and validates use-case variants.",
  REVIEW: "Enforces constraint boundaries, performs cross-platform mapping, and compiles integrity pre-checks before final quality gating.",
  QUALITY: "Executes the final integrity audit, performs decision binding, localizes reasoning boundaries, extracts persistent signals, and delivers output.",
  PSYCH: "Runs deep signal extraction, reconstructs causal chains, maps pattern alignment, performs compatibility analysis, and synthesizes deep-layer insights.",
  OTHER: "Handles additional processing steps that support the core protocol execution.",
};


const STATE_CONFIG: Record<PhaseState | "pending", { label: string; color: string; icon: typeof CheckCircle2 }> = {
  complete: { label: "Complete", color: "rgba(74,222,128,0.90)", icon: CheckCircle2 },
  processing: { label: "Processing", color: "rgba(0,229,255,0.95)", icon: Loader2 },
  pending: { label: "Pending", color: "rgba(255,255,255,0.30)", icon: Circle },
  retry: { label: "Retrying", color: "rgba(251,191,36,0.90)", icon: RotateCw },
  hardlock: { label: "Blocked", color: "rgba(255,92,92,0.90)", icon: AlertTriangle },
  skipped: { label: "Skipped", color: "rgba(255,255,255,0.25)", icon: SkipForward },
  timed_out: { label: "Timed Out", color: "rgba(251,146,60,0.90)", icon: AlertTriangle },
  degraded: { label: "Degraded", color: "rgba(245,158,11,0.90)", icon: AlertTriangle },
};

function PhaseStateIcon({ state }: { state: PhaseState }) {
  const cfg = STATE_CONFIG[state] ?? STATE_CONFIG.pending;
  const Icon = cfg.icon;
  return <Icon className={`w-3.5 h-3.5 shrink-0 ${state === "processing" ? "animate-spin" : ""}`} style={{ color: cfg.color }} />;
}

function ProgressBar({ value, color }: { value: number; color: string }) {
  return (
    <div className="w-full rounded-full overflow-hidden" style={{ height: 3, background: "rgba(255,255,255,0.06)" }}>
      <div
        className="h-full rounded-full"
        style={{
          width: `${Math.min(100, Math.max(0, value))}%`,
          background: color,
          boxShadow: `0 0 6px ${color}66`,
        }}
      />
    </div>
  );
}

export function TierDeepDiveSheet({ open, onClose, tier, nextTierName }: TierDeepDiveSheetProps) {
  const handleEscape = useCallback((e: KeyboardEvent) => {
    if (e.key === "Escape") onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [open, handleEscape]);

  if (!open || !tier) return null;

  const catColor = CATEGORY_RING_COLORS[tier.catIdx % CATEGORY_RING_COLORS.length];
  const total = tier.phases.length;
  const doneCount = tier.phases.filter(n => tier.getState(n) === "complete").length;
  const skippedCount = tier.phases.filter(n => tier.getState(n) === "skipped").length;
  const blockedCount = tier.phases.filter(n => tier.getState(n) === "hardlock").length;
  const pendingCount = tier.phases.filter(n => tier.getState(n) === "pending").length;
  const processingCount = tier.phases.filter(n => tier.getState(n) === "processing").length;
  const completionPct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
  const coreFunction = TIER_CORE_FUNCTIONS[tier.name] ?? TIER_CORE_FUNCTIONS.OTHER;

  const threadCount = total > 0 ? doneCount + processingCount : 0;
  const inferenceCount = doneCount;

  const contextWeight = total > 0 ? Math.round((doneCount / total) * 100) : 0;
  const semanticWeight = total > 0 ? Math.round(((total - skippedCount) / total) * 100) : 0;
  const temporalWeight = total > 0 ? (blockedCount === 0 ? 100 : Math.round(((total - blockedCount) / total) * 100)) : 0;
  const emotionalWeight = total > 0 ? Math.round(((total - pendingCount) / total) * 100) : 0;
  const structuralWeight = total > 0
    ? (doneCount + blockedCount > 0 ? Math.round((doneCount / (doneCount + blockedCount)) * 100) : (doneCount > 0 ? 100 : 0))
    : 0;

  const signalWeights = total > 0 ? [
    { label: "Context", value: contextWeight, color: "#00e5ff" },
    { label: "Semantic", value: semanticWeight, color: "#36d7b7" },
    { label: "Temporal", value: temporalWeight, color: "#f59e0b" },
    { label: "Emotional", value: emotionalWeight, color: "#a855f7" },
    { label: "Structural", value: structuralWeight, color: "#4dd0e1" },
  ] : [];

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-end"
      data-testid="tier-deep-dive-overlay"
    >
      <div
        className="absolute inset-0"
        style={{ background: "rgba(0,0,0,0.50)", backdropFilter: "blur(3px)", cursor: "pointer" }}
        onClick={onClose}
        data-testid="tier-deep-dive-backdrop"
      />
      <div
        className="relative w-full sm:max-w-md h-[90vh] sm:h-full flex flex-col overflow-hidden animate-in slide-in-from-right duration-300"
        style={{
          background: "rgba(6,9,16,0.98)",
          borderLeft: `1px solid ${catColor.color}33`,
          borderTop: "1px solid rgba(0,229,255,0.12)",
          boxShadow: `-8px 0 40px rgba(0,0,0,0.6), 0 0 20px ${catColor.glow}22`,
        }}
        data-testid="tier-deep-dive-panel"
      >
        <div
          className="flex items-center justify-between px-5 py-4 shrink-0"
          style={{ borderBottom: `1px solid ${catColor.color}22`, background: `${catColor.color}04` }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="w-2.5 h-2.5 rounded-full"
              style={{ background: catColor.color, boxShadow: `0 0 8px ${catColor.glow}` }}
            />
            <span
              className="font-orbitron text-[13px] uppercase tracking-[0.18em] font-bold"
              style={{ color: catColor.color }}
              data-testid="text-tier-deep-dive-name"
            >
              {tier.name}
            </span>
            <span
              className="font-mono text-[10px] px-2 py-0.5 rounded-full"
              style={{ background: `${catColor.color}10`, color: catColor.color, border: `1px solid ${catColor.color}30` }}
            >
              TIER ANALYSIS
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg transition-colors hover:bg-white/5"
            style={{ color: "rgba(229,233,240,0.60)" }}
            data-testid="button-close-tier-deep-dive"
            aria-label="Close tier deep dive"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-5" style={{ scrollbarWidth: "thin", scrollbarColor: `${catColor.color}22 transparent` }}>
          <div
            className="rounded-xl p-4"
            style={{ background: `${catColor.color}06`, border: `1px solid ${catColor.color}18` }}
            data-testid="panel-tier-completion"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em]" style={{ color: "rgba(255,255,255,0.35)" }}>
                Completion
              </span>
              <span className="font-orbitron text-lg font-bold" style={{ color: catColor.color }}>
                {completionPct}%
              </span>
            </div>
            <ProgressBar value={completionPct} color={catColor.color} />
            <div className="font-mono text-[10px] mt-1.5" style={{ color: "rgba(255,255,255,0.30)" }}>
              {doneCount} of {tier.phases.length} phases complete
            </div>
          </div>

          <div
            className="rounded-xl p-4"
            style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}
            data-testid="panel-core-function"
          >
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] mb-2" style={{ color: "rgba(0,229,255,0.45)" }}>
              Core Function
            </div>
            <p className="font-mono text-[11px] leading-relaxed" style={{ color: "rgba(229,233,240,0.65)" }}>
              {coreFunction}
            </p>
          </div>

          <div
            className="rounded-xl p-4"
            style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}
            data-testid="panel-activity-stats"
          >
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] mb-3" style={{ color: "rgba(0,229,255,0.45)" }}>
              Activity Stats
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="font-orbitron text-xl font-bold" style={{ color: catColor.color }}>
                  {threadCount}
                </div>
                <div className="font-mono text-[9px] mt-0.5" style={{ color: "rgba(255,255,255,0.30)" }}>
                  Active Phases
                </div>
              </div>
              <div>
                <div className="font-orbitron text-xl font-bold" style={{ color: catColor.color }}>
                  {inferenceCount}
                </div>
                <div className="font-mono text-[9px] mt-0.5" style={{ color: "rgba(255,255,255,0.30)" }}>
                  Completed
                </div>
              </div>
              {skippedCount > 0 && (
                <div>
                  <div className="font-orbitron text-xl font-bold" style={{ color: "rgba(255,255,255,0.3)" }}>
                    {skippedCount}
                  </div>
                  <div className="font-mono text-[9px] mt-0.5" style={{ color: "rgba(255,255,255,0.30)" }}>
                    Skipped
                  </div>
                </div>
              )}
              {blockedCount > 0 && (
                <div>
                  <div className="font-orbitron text-xl font-bold" style={{ color: "rgba(255,92,92,0.9)" }}>
                    {blockedCount}
                  </div>
                  <div className="font-mono text-[9px] mt-0.5" style={{ color: "rgba(255,255,255,0.30)" }}>
                    Blocked
                  </div>
                </div>
              )}
            </div>
          </div>

          {signalWeights.length > 0 && (
            <div
              className="rounded-xl p-4"
              style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}
              data-testid="panel-signal-weights"
            >
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] mb-3" style={{ color: "rgba(0,229,255,0.45)" }}>
                Signal Weights
              </div>
              <div className="space-y-2.5">
                {signalWeights.map(sw => (
                  <div key={sw.label}>
                    <div className="flex justify-between mb-1">
                      <span className="font-mono text-[10px]" style={{ color: "rgba(229,233,240,0.50)" }}>{sw.label}</span>
                      <span className="font-mono text-[10px] font-bold" style={{ color: sw.color }}>{sw.value}%</span>
                    </div>
                    <ProgressBar value={sw.value} color={sw.color} />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div
            className="rounded-xl p-4"
            style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}
            data-testid="panel-phase-list"
          >
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] mb-3" style={{ color: "rgba(0,229,255,0.45)" }}>
              Phases ({tier.phases.length})
            </div>
            <div className="space-y-1.5">
              {tier.phases.map(num => {
                const state = tier.getState(num);
                const label = tier.timelineLabels[num] ?? DEFAULT_PHASE_LABELS[num] ?? `Phase ${num}`;
                const desc = PHASE_DESCRIPTIONS[num] ?? "";
                return (
                  <div
                    key={num}
                    className="flex items-start gap-2 py-1.5 px-2 rounded-lg"
                    style={{
                      background: state === "processing" ? "rgba(0,229,255,0.04)" : "transparent",
                    }}
                    data-testid={`deep-dive-phase-${num}`}
                  >
                    <div className="mt-0.5">
                      <PhaseStateIcon state={state} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-mono text-[11px] font-semibold" style={{ color: state === "complete" ? "rgba(229,233,240,0.80)" : state === "processing" ? "rgba(0,229,255,0.95)" : "rgba(229,233,240,0.40)" }}>
                        {num}. {label}
                      </div>
                      {desc && (
                        <div className="font-mono text-[10px] mt-0.5" style={{ color: "rgba(229,233,240,0.30)" }}>
                          {desc}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {nextTierName && (
            <div
              className="rounded-xl p-3 flex items-center justify-between"
              style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.10)" }}
              data-testid="panel-next-tier"
            >
              <span className="font-mono text-[10px] uppercase tracking-[0.15em]" style={{ color: "rgba(255,255,255,0.35)" }}>
                Next Tier
              </span>
              <div className="flex items-center gap-1.5">
                <span className="font-orbitron text-[11px] font-bold uppercase tracking-[0.12em]" style={{ color: "rgba(0,229,255,0.7)" }}>
                  {nextTierName}
                </span>
                <ChevronRight className="w-3 h-3" style={{ color: "rgba(0,229,255,0.5)" }} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
