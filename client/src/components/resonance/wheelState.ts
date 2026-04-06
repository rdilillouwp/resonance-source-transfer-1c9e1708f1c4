import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import type { RunState, PhaseState, PhaseTimelineEntry, CategoryDef } from "./wheelTypes";
import { DEFAULT_PHASE_LABELS } from "./wheelConfig";
import { getPhaseAngle, buildDynamicCategories } from "./wheelMath";

export function useWheelState(phaseTimeline: PhaseTimelineEntry[], runState: RunState, completedCount: number) {
  const activePhaseNums = useMemo(() =>
    phaseTimeline.filter(p => p.state !== "skipped").map(p => p.phaseNumber),
    [phaseTimeline]
  );
  const TOTAL = activePhaseNums.length || 1;

  const PHASE_LABELS = useMemo(() => {
    const labels: Record<number, string> = {};
    const timelineMap = new Map(phaseTimeline.map(p => [p.phaseNumber, p]));
    activePhaseNums.forEach((num) => {
      const entry = timelineMap.get(num);
      labels[num] = entry?.label || DEFAULT_PHASE_LABELS[num] || `P${num}`;
    });
    return labels;
  }, [activePhaseNums, phaseTimeline]);

  const PHASE_IDS = useMemo(() => {
    const ids: Record<number, string> = {};
    const timelineMap = new Map(phaseTimeline.map(p => [p.phaseNumber, p]));
    activePhaseNums.forEach((num) => {
      const entry = timelineMap.get(num);
      if (entry?.phaseId) ids[num] = entry.phaseId;
    });
    return ids;
  }, [activePhaseNums, phaseTimeline]);

  const PHASE_CATEGORIES = useMemo(() => buildDynamicCategories(activePhaseNums, PHASE_LABELS, PHASE_IDS), [activePhaseNums, PHASE_LABELS, PHASE_IDS]);

  const phaseToIdx = useMemo(() => {
    const m: Record<number, number> = {};
    activePhaseNums.forEach((num, i) => { m[num] = i; });
    return m;
  }, [activePhaseNums]);

  const midAngle = useCallback((phaseNum: number) => {
    const idx = phaseToIdx[phaseNum] ?? (phaseNum - 1);
    return getPhaseAngle(idx, TOTAL) + (Math.PI / TOTAL);
  }, [phaseToIdx, TOTAL]);

  const phaseStateMap = useMemo(() => {
    const m = new Map<number, PhaseState>();
    phaseTimeline.forEach(p => m.set(p.phaseNumber, p.state));
    return m;
  }, [phaseTimeline]);

  const getState = useCallback((n: number) => phaseStateMap.get(n) ?? "pending", [phaseStateMap]);

  const activePhaseNum = useMemo(() => {
    const e = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    return e ? e.phaseNumber : null;
  }, [phaseTimeline]);

  return {
    TOTAL,
    PHASE_CATEGORIES,
    phaseToIdx,
    midAngle,
    getState,
    activePhaseNum,
  };
}

export function useAnimationState(phaseTimeline: PhaseTimelineEntry[], runState: RunState, completedCount: number, TOTAL: number) {
  const prevCompletedRef = useRef<Set<number>>(new Set());
  const prevActiveRef = useRef<number | null>(null);
  const igniteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cogRafRef = useRef<number | null>(null);
  const [torquePulse, setTorquePulse] = useState(false);
  const [retryStutter, setRetryStutter] = useState(false);
  const [sigilPulse, setSigilPulse] = useState(false);
  const torqueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sigilPulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transitionBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const frameCountRef = useRef(0);
  const burstDebounceRef = useRef(0);

  const [heartbeat, setHeartbeat] = useState(0);
  const completedCountRef = useRef(0);
  const [transitionBurst, setTransitionBurst] = useState(false);
  const prevRunStateRef = useRef<RunState>(runState);

  const cogSpeedRef = useRef(0.002);
  const cogAngleRef = useRef(0);
  const heartbeatRef = useRef(0);

  useEffect(() => {
    completedCountRef.current = completedCount;
  }, [completedCount]);

  useEffect(() => {
    prevRunStateRef.current = runState;
  }, [runState]);

  useEffect(() => {
    const targetSpeed = runState === "running"
      ? (transitionBurst ? 0.8 : 0.015)
      : runState === "completed" ? 0.002
      : runState === "hardlocked" ? 0
      : 0.002;
    let prevTime: number | null = null;
    let cancelled = false;
    const animate = (now: number) => {
      if (cancelled) return;
      try {
        if (prevTime === null) { prevTime = now; cogRafRef.current = requestAnimationFrame(animate); return; }
        const dtMs = now - prevTime;
        prevTime = now;
        const dt = Math.min(dtMs / 1000, 0.1);

        const easeFactor = runState === "hardlocked" ? 8 : 3;
        cogSpeedRef.current += (targetSpeed - cogSpeedRef.current) * Math.min(1, dt * easeFactor);
        const effectiveSpeed = retryStutter ? cogSpeedRef.current * 0.1 : cogSpeedRef.current;
        cogAngleRef.current += dt * effectiveSpeed * (180 / Math.PI);

        if (!isFinite(cogAngleRef.current)) cogAngleRef.current = 0;

        heartbeatRef.current = (heartbeatRef.current + dt * 0.01) % 1;

        frameCountRef.current++;
        if (frameCountRef.current % 10 === 0) {
          if (!cancelled) {
            setHeartbeat(heartbeatRef.current);
          }
        }

        if (!cancelled) {
          cogRafRef.current = requestAnimationFrame(animate);
        }
      } catch {
        cancelled = true;
      }
    };
    cogRafRef.current = requestAnimationFrame(animate);
    return () => {
      cancelled = true;
      if (cogRafRef.current !== null) {
        cancelAnimationFrame(cogRafRef.current);
        cogRafRef.current = null;
      }
    };
  }, [runState, retryStutter, transitionBurst]);

  const triggerBurst = useCallback(() => {
    const now = performance.now();
    if (now - burstDebounceRef.current < 400) return;
    burstDebounceRef.current = now;
    setTorquePulse(true);
    setTransitionBurst(true);
    setSigilPulse(true);
    if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
    torqueTimerRef.current = setTimeout(() => setTorquePulse(false), 600);
    if (transitionBurstTimerRef.current) clearTimeout(transitionBurstTimerRef.current);
    transitionBurstTimerRef.current = setTimeout(() => setTransitionBurst(false), 300);
    if (sigilPulseTimerRef.current) clearTimeout(sigilPulseTimerRef.current);
    sigilPulseTimerRef.current = setTimeout(() => setSigilPulse(false), 500);
  }, []);

  useEffect(() => {
    const active = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    const num = active ? active.phaseNumber : null;
    const isRetry = active?.state === "retry";
    if (num !== null && num !== prevActiveRef.current) {
      triggerBurst();
    }
    if (isRetry) {
      setRetryStutter(true);
    } else {
      if (retryStutter) setRetryStutter(false);
    }
    prevActiveRef.current = num;
  }, [phaseTimeline]);

  useEffect(() => {
    const completed = new Set(phaseTimeline.filter(p => p.state === "complete").map(p => p.phaseNumber));
    const newly: number[] = [];
    completed.forEach(n => { if (!prevCompletedRef.current.has(n)) newly.push(n); });
    prevCompletedRef.current = completed;
    if (newly.length > 0) {
      triggerBurst();
      if (igniteTimerRef.current) clearTimeout(igniteTimerRef.current);
      if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
    }
  }, [phaseTimeline]);

  useEffect(() => () => {
    if (igniteTimerRef.current) clearTimeout(igniteTimerRef.current);
    if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
    if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
    if (transitionBurstTimerRef.current) clearTimeout(transitionBurstTimerRef.current);
    if (sigilPulseTimerRef.current) clearTimeout(sigilPulseTimerRef.current);
    if (cogRafRef.current !== null) { cancelAnimationFrame(cogRafRef.current); cogRafRef.current = null; }
  }, []);

  return {
    torquePulse,
    retryStutter,
    sigilPulse,
    heartbeat,
  };
}
