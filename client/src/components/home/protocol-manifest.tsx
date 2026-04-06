import { useEffect, useRef, useMemo } from "react";
import type { PhaseTimelineEntry, RunState } from "./types";
import { classifyPhase } from "@/components/resonance/wheelMath";
import {
  PHASE_DESCRIPTIONS,
  DEFAULT_PHASE_LABELS,
  CATEGORY_ORDER,
} from "@/components/resonance/wheelConfig";

// ── Category display config ────────────────────────────────────────────────
const CATEGORY_META: Record<string, { color: string; label: string }> = {
  READING:       { color: "#00e5ff", label: "READING" },
  ANALYSIS:      { color: "#8b5cf6", label: "ANALYSIS" },
  STRUCTURE:     { color: "#34d399", label: "STRUCTURE" },
  REVIEW:        { color: "#4dd0e1", label: "REVIEW" },
  QUALITY:       { color: "#f59e0b", label: "QUALITY" },
  PSYCH:         { color: "#a855f7", label: "PSYCH" },
  UNCATEGORIZED: { color: "rgba(255,255,255,0.30)", label: "OTHER" },
};

// ── Status config ─────────────────────────────────────────────────────────
function stateIcon(state: string, retries: number): string {
  if (state === "complete") return "✓";
  if (state === "hardlock") return "✕";
  if (state === "retry") return `↺${retries > 0 ? retries : ""}`;
  if (state === "processing") return "●";
  if (state === "skipped") return "–";
  return "○";
}

function stateColor(state: string, categoryColor: string): string {
  if (state === "complete") return "rgba(74,222,128,0.85)";
  if (state === "hardlock") return "#dc2626";
  if (state === "retry") return "#f59e0b";
  if (state === "processing") return categoryColor;
  return "rgba(255,255,255,0.20)";
}

function fmtTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "0:00";
  const rounded = Math.round(secs);
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function fmtPhaseCount(n: number): string {
  return n === 1 ? "1 phase" : `${n} phases`;
}

// ── Grouped phase entry ───────────────────────────────────────────────────
interface ManifestEntry extends PhaseTimelineEntry {
  displayLabel: string;
  description: string;
  category: string;
}

function buildEntries(phaseTimeline: PhaseTimelineEntry[]): ManifestEntry[] {
  return phaseTimeline.map(p => {
    const num = typeof p.phaseNumber === "number" ? p.phaseNumber : parseInt(String(p.phaseNumber), 10) || 0;
    const rawLabel = p.label ?? DEFAULT_PHASE_LABELS[num] ?? `PHASE ${num}`;
    const category = classifyPhase(num, rawLabel, p.phaseId);
    const description = PHASE_DESCRIPTIONS[num] ?? "";
    return {
      ...p,
      phaseNumber: num,
      displayLabel: rawLabel,
      description,
      category,
    };
  });
}

function groupByCategory(entries: ManifestEntry[]): Array<{ category: string; phases: ManifestEntry[] }> {
  const map = new Map<string, ManifestEntry[]>();
  for (const e of entries) {
    const cat = CATEGORY_ORDER.includes(e.category) ? e.category : "UNCATEGORIZED";
    if (!map.has(cat)) map.set(cat, []);
    map.get(cat)!.push(e);
  }
  const groups: Array<{ category: string; phases: ManifestEntry[] }> = [];
  for (const cat of [...CATEGORY_ORDER, "UNCATEGORIZED"]) {
    if (map.has(cat)) groups.push({ category: cat, phases: map.get(cat)! });
  }
  return groups;
}

// ── Synthesizing overlay ──────────────────────────────────────────────────
function SynthesizingOverlay() {
  return (
    <div
      className="rounded-lg px-4 py-4 mb-3 text-center"
      style={{ background: "rgba(168,85,247,0.08)", border: "1px solid rgba(168,85,247,0.30)" }}
      data-testid="banner-synthesizing"
    >
      <div
        className="font-orbitron text-[11px] uppercase tracking-[0.22em] font-bold mb-1 animate-pulse"
        style={{ color: "#c084fc" }}
      >
        CONVERGENCE PROTOCOL ACTIVE
      </div>
      <div className="font-mono text-[11px]" style={{ color: "rgba(192,132,252,0.70)" }}>
        all tiers consolidating — final synthesis in progress
      </div>
    </div>
  );
}

// ── Completion stamp ─────────────────────────────────────────────────────
function CompletionStamp({
  phaseCount, tierCount, elapsedSeconds,
}: { phaseCount: number; tierCount: number; elapsedSeconds: number }) {
  return (
    <div
      className="rounded-lg px-4 py-3 mb-3 flex items-center gap-3"
      style={{ background: "rgba(74,222,128,0.06)", border: "1px solid rgba(74,222,128,0.25)" }}
      data-testid="banner-protocol-complete"
    >
      <span style={{ color: "rgba(74,222,128,0.80)", fontSize: 18 }}>✓</span>
      <div className="flex-1 min-w-0">
        <div className="font-mono text-[11px] uppercase tracking-wider font-bold" style={{ color: "rgba(74,222,128,0.90)" }}>
          PROTOCOL EXECUTED
        </div>
        <div className="font-mono text-[11px] mt-0.5" style={{ color: "rgba(74,222,128,0.55)" }}>
          {fmtPhaseCount(phaseCount)} across {tierCount} tier{tierCount !== 1 ? "s" : ""} — {fmtTime(elapsedSeconds)}
        </div>
      </div>
    </div>
  );
}

// ── Retry row ────────────────────────────────────────────────────────────
function RetryBanner({ attemptN }: { attemptN: number }) {
  return (
    <div
      className="px-3 py-1.5 rounded flex items-center gap-2"
      style={{ background: "rgba(245,158,11,0.07)", border: "1px solid rgba(245,158,11,0.22)" }}
      data-testid="banner-retry-active"
    >
      <span className="font-mono text-[11px] font-bold" style={{ color: "#f59e0b" }}>
        ↺ RECOVERY LOOP ACTIVE
      </span>
      {attemptN > 0 && (
        <span className="font-mono text-[11px]" style={{ color: "rgba(245,158,11,0.65)" }}>
          — attempt {attemptN}
        </span>
      )}
    </div>
  );
}

// ── Phase row ─────────────────────────────────────────────────────────────
function PhaseRow({
  entry, categoryColor, isActive, synthesizing,
}: {
  entry: ManifestEntry;
  categoryColor: string;
  isActive: boolean;
  synthesizing: boolean;
}) {
  const icon  = stateIcon(entry.state, entry.retries);
  const color = synthesizing ? "#c084fc"
    : entry.state === "complete" ? "rgba(74,222,128,0.85)"
    : entry.state === "hardlock" ? "#dc2626"
    : entry.state === "retry" ? "#f59e0b"
    : entry.state === "processing" ? categoryColor
    : "rgba(255,255,255,0.22)";

  const labelColor = synthesizing ? "rgba(192,132,252,0.80)"
    : isActive ? categoryColor
    : entry.state === "complete" ? "rgba(229,233,240,0.70)"
    : entry.state === "hardlock" ? "rgba(220,38,38,0.75)"
    : entry.state === "retry" ? "rgba(245,158,11,0.85)"
    : "rgba(255,255,255,0.28)";

  return (
    <div
      className="flex items-start gap-2 px-2 py-1.5 rounded-sm"
      data-active={isActive ? "true" : undefined}
      data-testid={`manifest-phase-${entry.phaseNumber}`}
      style={{
        background: isActive && !synthesizing ? "rgba(0,0,0,0.30)" : "transparent",
        border: `1px solid ${isActive && !synthesizing ? `${categoryColor}18` : "transparent"}`,
      }}
    >
      {/* Status icon */}
      <span
        className={`font-mono text-[11px] shrink-0 w-4 text-center mt-0.5 ${entry.state === "processing" ? "animate-pulse" : ""}`}
        style={{ color }}
      >
        {icon}
      </span>

      {/* Label + description */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className="font-mono text-[11px] uppercase tracking-wider font-semibold"
            style={{ color: labelColor }}
          >
            {entry.displayLabel}
          </span>
          {entry.retries > 0 && (
            <span
              className="font-mono text-[9px] uppercase tracking-wider px-1 rounded"
              style={{ color: "rgba(245,158,11,0.80)", background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.20)" }}
              data-testid={`manifest-retry-count-${entry.phaseNumber}`}
            >
              ↺ {entry.retries} {entry.retries === 1 ? "RETRY" : "RETRIES"}
            </span>
          )}
        </div>
        {/* Show description when active, or always when there is one and it's not pending */}
        {entry.description && (isActive || entry.state === "processing" || entry.state === "hardlock") && (
          <div
            className="font-mono text-[10px] mt-0.5 leading-relaxed"
            style={{ color: isActive ? "rgba(229,233,240,0.55)" : "rgba(229,233,240,0.38)" }}
            data-testid={`manifest-desc-${entry.phaseNumber}`}
          >
            {entry.description}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Category section ──────────────────────────────────────────────────────
function CategorySection({
  category, phases, synthesizing,
}: {
  category: string;
  phases: ManifestEntry[];
  synthesizing: boolean;
}) {
  const meta = CATEGORY_META[category] ?? CATEGORY_META.UNCATEGORIZED;
  const completeCount = phases.filter(p => p.state === "complete").length;
  const hasActive = phases.some(p => p.state === "processing" || p.state === "retry");
  const hasHardlock = phases.some(p => p.state === "hardlock");
  const allComplete = completeCount === phases.length;

  const headerColor = synthesizing ? "#c084fc"
    : hasHardlock ? "#dc2626"
    : hasActive ? meta.color
    : allComplete ? "rgba(229,233,240,0.65)"
    : "rgba(255,255,255,0.30)";

  return (
    <div className="mb-3" data-testid={`manifest-category-${category}`}>
      {/* Category header */}
      <div
        className="flex items-center gap-2 px-2 py-1 mb-1 rounded-sm"
        style={{ background: "rgba(0,0,0,0.25)" }}
      >
        <div className="flex-1 h-px" style={{ background: `${meta.color}22` }} />
        <span
          className="font-orbitron text-[9px] uppercase tracking-[0.22em] font-bold whitespace-nowrap"
          style={{ color: headerColor }}
          data-testid={`manifest-category-label-${category}`}
        >
          {meta.label}
        </span>
        <span className="font-mono text-[9px]" style={{ color: "rgba(255,255,255,0.25)" }}>
          {fmtPhaseCount(phases.length)}
        </span>
        {allComplete && (
          <span className="font-mono text-[9px]" style={{ color: "rgba(74,222,128,0.60)" }}>✓</span>
        )}
        <div className="flex-1 h-px" style={{ background: `${meta.color}22` }} />
      </div>

      {/* Phase rows */}
      <div className="space-y-0.5">
        {phases.map(p => {
          const isActive = p.state === "processing" || p.state === "retry";
          return (
            <PhaseRow
              key={`${p.phaseNumber}-${p.phaseId ?? ""}`}
              entry={p}
              categoryColor={meta.color}
              isActive={isActive}
              synthesizing={synthesizing}
            />
          );
        })}
      </div>
    </div>
  );
}

// ── Main export ────────────────────────────────────────────────────────────
export interface ProtocolManifestProps {
  phaseTimeline: PhaseTimelineEntry[];
  runState: RunState;
  synthesizing?: boolean;
  elapsedSeconds: number;
  compact?: boolean;
}

export function ProtocolManifest({
  phaseTimeline,
  runState,
  synthesizing = false,
  elapsedSeconds,
  compact = false,
}: ProtocolManifestProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const entries = useMemo(() => buildEntries(phaseTimeline), [phaseTimeline]);
  const groups  = useMemo(() => groupByCategory(entries), [entries]);

  const isComplete  = runState === "completed" || runState === "completed_with_errors";
  const isHardlock  = runState === "hardlocked" || runState === "hardlocked_reviewable";
  const isRunning   = runState === "running";

  const activePhaseNum = entries.find(e => e.state === "processing" || e.state === "retry")?.phaseNumber;
  const completedCount = entries.filter(e => e.state === "complete").length;
  const tierCount = groups.length;

  // ── Auto-scroll to active phase ──────────────────────────────────────
  useEffect(() => {
    if (!scrollRef.current || !activePhaseNum) return;
    const el = scrollRef.current.querySelector(`[data-testid="manifest-phase-${activePhaseNum}"]`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [activePhaseNum]);

  // ── Retry state: currently retrying phase attempt count ──────────────
  const retryEntry = entries.find(e => e.state === "retry");

  const headerLabel = isComplete ? "PROTOCOL EXECUTED"
    : isHardlock    ? "EXECUTION TERMINATED"
    : synthesizing  ? "CONVERGENCE ACTIVE"
    : isRunning     ? "PROTOCOL EXECUTION MANIFEST"
    : "PROTOCOL EXECUTION MANIFEST";

  const headerColor = isHardlock ? "#dc2626"
    : isComplete  ? "#4ade80"
    : synthesizing ? "#c084fc"
    : "rgba(207,164,92,0.80)";

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ background: "#080b10", border: `1px solid ${isHardlock ? "rgba(220,38,38,0.20)" : "rgba(207,164,92,0.12)"}` }}
      data-testid="panel-protocol-manifest"
    >
      {/* Header */}
      <div
        className="px-4 py-2.5 flex items-center justify-between"
        style={{ borderBottom: `1px solid ${isHardlock ? "rgba(220,38,38,0.10)" : "rgba(207,164,92,0.08)"}`, background: "#0b0f14" }}
      >
        <span
          className="font-orbitron text-[10px] uppercase tracking-[0.22em] font-bold"
          style={{ color: headerColor }}
          data-testid="text-manifest-header"
        >
          {headerLabel}
        </span>
        <span className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.28)" }}>
          {completedCount}/{entries.length}
        </span>
      </div>

      {/* Body */}
      <div
        ref={scrollRef}
        className={compact ? "px-3 py-2 overflow-y-auto" : "px-3 py-3 overflow-y-auto"}
        style={{ maxHeight: compact ? 260 : 420, scrollbarWidth: "none" }}
      >
        {/* Synthesizing overlay */}
        {synthesizing && <SynthesizingOverlay />}

        {/* Completion stamp */}
        {isComplete && (
          <CompletionStamp
            phaseCount={completedCount}
            tierCount={tierCount}
            elapsedSeconds={elapsedSeconds}
          />
        )}

        {/* Retry banner */}
        {retryEntry && isRunning && !synthesizing && (
          <div className="mb-2">
            <RetryBanner attemptN={retryEntry.retries} />
          </div>
        )}

        {/* Phase groups */}
        <div style={{ opacity: synthesizing ? 0.45 : 1, transition: "opacity 0.4s" }}>
          {groups.map(g => (
            <CategorySection
              key={g.category}
              category={g.category}
              phases={g.phases}
              synthesizing={synthesizing}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
