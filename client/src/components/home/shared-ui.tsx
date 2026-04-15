import { useRef, useMemo } from "react";
import { HelpCircle } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { type RunState, type ExecutionTraceSignal, DEFAULT_SECS_PER_PHASE } from "./types";

const FALLBACK_SESSION_CEILING_MS = 25 * 60 * 1000;
const POLLING_BUFFER_MS = 5 * 60 * 1000;

/**
 * Derives estimated remaining duration (ms) from server-provided
 * executionTrace data. Returns null when trace is insufficient.
 * Computes: weighted avg ms/phase × remaining phase count.
 */
export function deriveEstimatedRemainingMs(
  executionTrace: ExecutionTraceSignal[] | null | undefined,
  routePhaseCount: number,
  completedCount: number,
): number | null {
  if (!executionTrace || executionTrace.length === 0 || routePhaseCount <= 0) return null;
  const timed = executionTrace.filter(
    t => (t.status === "PASS" || t.status === "PARTIAL") &&
         typeof t.started === "number" && typeof t.finished === "number" &&
         (t.finished as number) > (t.started as number)
  );
  if (timed.length === 0) return null;
  let wSum = 0, wTotal = 0;
  timed.forEach((t, i) => {
    const w = i + 1;
    wSum += ((t.finished as number) - (t.started as number)) * w;
    wTotal += w;
  });
  const avgMs = wSum / wTotal;
  const remaining = Math.max(routePhaseCount - completedCount, 0);
  return remaining > 0 ? Math.round(avgMs * remaining) : 0;
}

/**
 * Computes a polling deadline timestamp (ms since epoch).
 *
 * Hierarchy:
 *   1. Primary: Date.now() + estimatedRemainingMs + 5-min buffer.
 *      estimatedRemainingMs is derived from server-provided executionTrace
 *      (remaining phases × weighted avg ms/phase) — a client-side derivation
 *      using server data already in the status payload.
 *   2. Fallback: serverStartedAt + 25-min when trace data is insufficient.
 *
 * Caller pattern for adaptive behavior: call each poll but only update the
 * stored deadline when derivedEstimate is non-null (i.e., upgrade from
 * fallback to ETA-based ceiling as soon as trace data arrives). Once set
 * to an ETA-based value, never extend it further.
 */
export function computePollingDeadlineMs(params: {
  serverStartedAt?: number | null;
  executionTrace?: ExecutionTraceSignal[] | null;
  routePhaseCount?: number;
  completedCount?: number;
}): { deadlineMs: number; hasEta: boolean } {
  const { serverStartedAt, executionTrace, routePhaseCount, completedCount } = params;
  const estimatedRemainingMs = deriveEstimatedRemainingMs(
    executionTrace,
    routePhaseCount ?? 0,
    completedCount ?? 0,
  );

  if (estimatedRemainingMs !== null) {
    return { deadlineMs: Date.now() + estimatedRemainingMs + POLLING_BUFFER_MS, hasEta: true };
  }

  const startMs = typeof serverStartedAt === "number" && serverStartedAt > 0
    ? serverStartedAt
    : Date.now();
  return { deadlineMs: startMs + FALLBACK_SESSION_CEILING_MS, hasEta: false };
}


export function HelpIcon({ text, side = "bottom", testId }: { text: string; side?: "top" | "bottom" | "left" | "right"; testId?: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={testId ?? "button-help"}
          className="shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-full border border-white/10 hover:border-white/25 active:border-cyan-500/40 transition-colors cursor-help touch-target-inline"
          aria-label="Show help information"
        >
          <HelpCircle className="w-3.5 h-3.5 text-white/55 hover:text-white/75 transition-colors" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align="center"
        className="text-sm leading-relaxed max-w-[240px] px-3 py-2 border-cyan-500/20 bg-[#0b1018] text-cyan-200/70 z-50"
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

const PHASE_WEIGHTS: Record<string, number> = {
  phase_1: 1.6, phase_2: 1.4, phase_3: 1.4, phase_4: 1.3, phase_5: 1.3,
  phase_9b: 1.5, phase_15b: 1.4,
  phase_6: 1.0, phase_7: 1.0, phase_8: 1.0, phase_10: 1.0, phase_11: 1.0,
  phase_12: 0.6, phase_13: 0.6, phase_14: 0.6, phase_16: 0.5, phase_17: 0.5,
  phase_15: 0.5, phase_19: 0.7, phase_20: 0.7,
  seo: 0.4, suppress: 0.4, validate: 0.4, compliance: 0.4,
  hierarchy: 0.5, affiliate: 0.5, bundle: 0.4, platform: 0.5,
  marketing: 0.6, decompose: 0.6, boundary: 0.4, forecast: 0.6,
  variants: 0.6, sentiment: 0.7, verify: 0.5, placeholder: 0.4, construct: 0.6,
};
const PHASE_WEIGHT_DEFAULT = 1.0;

function computeTraceVelocity(trace: ExecutionTraceSignal[]): number | null {
  const entries = trace.filter(
    t => (t.status === "PASS" || t.status === "PARTIAL") && t.finished > t.started
  );
  if (entries.length === 0) return null;
  let weightedSum = 0;
  let weightTotal = 0;
  entries.forEach((t, i) => {
    const w = i + 1;
    weightedSum += ((t.finished - t.started) / 1000) * w;
    weightTotal += w;
  });
  return weightedSum / weightTotal;
}

export function useEta(
  completedCount: number,
  elapsedSeconds: number,
  routePhaseCount: number,
  runState: RunState,
  executionTrace?: ExecutionTraceSignal[] | null,
  synthesizing?: boolean,
  remainingPhaseIds?: string[],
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

    if (completedCount < 1) {
      if (elapsedSeconds < 30) {
        return "calculating";
      }
      const avgSecsPerPhase = Math.max(elapsedSeconds, MIN_SECS_PER_PHASE);
      const rawEta = Math.round(avgSecsPerPhase * remaining);
      if (!etaRef.current || etaRef.current.lastCompleted !== completedCount) {
        etaRef.current = { targetSecs: rawEta, snapshotElapsed: elapsedSeconds, lastCompleted: completedCount };
      }
      const { targetSecs, snapshotElapsed } = etaRef.current;
      const delta = elapsedSeconds - snapshotElapsed;
      const countdown = Math.max(0, targetSecs - delta);
      if (countdown === 0 && remaining > 0) return "imminent";
      return countdown;
    }

    if (elapsedSeconds <= 0) {
      return "calculating";
    }
    const traceVelocity = executionTrace ? computeTraceVelocity(executionTrace) : null;
    const baseEstimate = traceVelocity !== null ? traceVelocity : elapsedSeconds / completedCount;
    const avgSecsPerPhase = Math.max(baseEstimate, MIN_SECS_PER_PHASE);

    let rawEta: number;
    if (remainingPhaseIds && remainingPhaseIds.length > 0 && executionTrace && executionTrace.length > 0) {
      const completedEntries = executionTrace.filter(
        t => t.status === "PASS" || t.status === "PARTIAL"
      );
      const avgCompletedWeight = completedEntries.length > 0
        ? completedEntries.reduce((sum, t) => sum + (PHASE_WEIGHTS[t.phaseId] ?? PHASE_WEIGHT_DEFAULT), 0) / completedEntries.length
        : PHASE_WEIGHT_DEFAULT;
      const avgSecsPerWeightUnit = avgSecsPerPhase / Math.max(avgCompletedWeight, 0.1);
      const totalRemainingWeight = remainingPhaseIds.reduce(
        (sum, id) => sum + (PHASE_WEIGHTS[id] ?? PHASE_WEIGHT_DEFAULT), 0
      );
      rawEta = Math.round(avgSecsPerWeightUnit * totalRemainingWeight);
    } else {
      rawEta = Math.round(avgSecsPerPhase * remaining);
    }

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
  }, [completedCount, elapsedSeconds, routePhaseCount, runState, executionTrace, synthesizing, remainingPhaseIds]);
}
