import { useRef, useMemo } from "react";
import { HelpCircle } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { type RunState, type ExecutionTraceSignal, DEFAULT_SECS_PER_PHASE } from "./types";

export function HelpIcon({ text, side = "bottom", testId }: { text: string; side?: "top" | "bottom" | "left" | "right"; testId?: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={testId ?? "button-help"}
          className="shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-full border border-white/10 hover:border-white/25 active:border-[rgba(207,164,92,0.25)] transition-colors cursor-help touch-target-inline"
          aria-label="Show help information"
        >
          <HelpCircle className="w-3.5 h-3.5 text-white/55 hover:text-white/75 transition-colors" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align="center"
        className="text-sm leading-relaxed max-w-[240px] px-3 py-2 border-[rgba(207,164,92,0.25)] bg-[#0b1018] text-cyan-200/70 z-50"
      >
        {text}
      </PopoverContent>
    </Popover>
  );
}

export function AnimatedBackground() {
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
      <div className="absolute inset-0 neural-grid" />
      <div className="absolute top-[-5%] left-[15%] w-[600px] h-[500px] ambient-glow-gold" />
      <div className="absolute bottom-[10%] right-[10%] w-[500px] h-[400px] ambient-glow-amber" />
      <div className="absolute top-[50%] left-[60%] w-[400px] h-[300px] ambient-glow-warm" />
    </div>
  );
}

export function CircularGauge({ score, label, size = 108 }: { score: number | null; label: string; size?: number }) {
  const r = 40;
  const circ = 2 * Math.PI * r;
  const safeScore = score ?? 0;
  const offset = score === null ? circ : circ * (1 - safeScore / 100);
  const color = score === null ? "rgba(255,255,255,0.1)"
    : safeScore === 100 ? "#4ade80"
    : safeScore >= 80  ? "#fbbf24"
    : safeScore > 0    ? "#e11d48"
    : "#ef4444";
  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 100 100" className="absolute inset-0">
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="7" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="7"
          strokeDasharray={circ} strokeDashoffset={offset}
          strokeLinecap="round" transform="rotate(-90 50 50)" className="gauge-circle" />
      </svg>
      <div className="relative text-center select-none">
        <div className="font-bold font-mono leading-none" style={{ fontSize: size < 90 ? 14 : 18, color }}>
          {score === null ? "..." : `${safeScore}%`}
        </div>
        <div className="text-sm uppercase tracking-wider text-white/55 mt-0.5">{label}</div>
      </div>
    </div>
  );
}

export type EtaResult = number | "calculating" | "imminent" | null;

function computeTraceVelocity(trace: ExecutionTraceSignal[]): number | null {
  const completedEntries = trace.filter(
    t => (t.status === "PASS" || t.status === "PARTIAL") && t.finished > t.started
  );
  if (completedEntries.length === 0) return null;
  const totalDurationMs = completedEntries.reduce((sum, t) => sum + (t.finished - t.started), 0);
  return (totalDurationMs / 1000) / completedEntries.length;
}

export function useEta(
  completedCount: number,
  elapsedSeconds: number,
  routePhaseCount: number,
  runState: RunState,
  executionTrace?: ExecutionTraceSignal[] | null,
  synthesizing?: boolean,
): EtaResult {
  const etaRef = useRef<{ targetSecs: number; snapshotElapsed: number; lastCompleted: number } | null>(null);
  const synthStartRef = useRef<number | null>(null);

  return useMemo(() => {
    if (runState !== "running") {
      etaRef.current = null;
      synthStartRef.current = null;
      return null;
    }

    if (synthesizing) {
      if (synthStartRef.current === null) {
        synthStartRef.current = elapsedSeconds;
      }
      const synthElapsed = elapsedSeconds - synthStartRef.current;
      const synthEstimate = 210;
      let remaining = synthEstimate - synthElapsed;
      if (remaining <= 0) {
        const overage = synthElapsed - synthEstimate;
        const nextWindow = synthEstimate + Math.ceil((overage + 1) / 60) * 60;
        remaining = nextWindow - synthElapsed;
      }
      if (remaining <= 12) return "imminent";
      return remaining;
    }

    synthStartRef.current = null;
    const remaining = routePhaseCount - completedCount;
    if (remaining <= 0) return null;

    const MIN_SECS_PER_PHASE = 30;

    if (elapsedSeconds <= 0) {
      return "calculating";
    }

    if (completedCount <= 0) {
      if (routePhaseCount <= 0 || elapsedSeconds < 8) return "calculating";
      const estimatedSecsPerPhase = Math.max(elapsedSeconds, MIN_SECS_PER_PHASE);
      const rawEta = Math.round(estimatedSecsPerPhase * routePhaseCount);
      return rawEta > 12 ? rawEta : "imminent";
    }
    const traceVelocity = executionTrace ? computeTraceVelocity(executionTrace) : null;
    const baseEstimate = traceVelocity !== null ? traceVelocity : elapsedSeconds / completedCount;
    const avgSecsPerPhase = Math.max(baseEstimate, MIN_SECS_PER_PHASE);
    const rawEta = Math.round(avgSecsPerPhase * remaining);

    if (!etaRef.current || etaRef.current.lastCompleted !== completedCount) {
      etaRef.current = { targetSecs: rawEta, snapshotElapsed: elapsedSeconds, lastCompleted: completedCount };
    }
    const { targetSecs, snapshotElapsed } = etaRef.current;
    const delta = elapsedSeconds - snapshotElapsed;
    const countdown = Math.max(0, targetSecs - delta);
    if (countdown === 0 && remaining > 0) {
      return "imminent";
    }
    return countdown;
  }, [completedCount, elapsedSeconds, routePhaseCount, runState, executionTrace, synthesizing]);
}
