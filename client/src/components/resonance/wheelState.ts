import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import type { RunState, PhaseState, PhaseTimelineEntry, CategoryDef, CategoryCompletion, CategoryRingLayout } from "./wheelTypes";
import { DEFAULT_PHASE_LABELS, FRONT_FACING_PHASE_LABELS, OUTER_RING_R, CX, CY } from "./wheelConfig";
import { getPhaseAngle, buildDynamicCategories, buildCategoryRings, buildDataFlowParticles } from "./wheelMath";

// Phase states that are NOT real active execution states.
// A phase in any of these states must NOT become a new ring rotation target.
// Used in rotation and burst logic to gate against non-execution state transitions.
const NON_PHASE_STATES: ReadonlySet<PhaseState> = new Set<PhaseState>([
  "retry",      // retrying — holds last stable position
  "skipped",    // skipped — not a real execution target
  "timed_out",  // timed out — not an active execution
  "hardlock",   // hardlocked — ring freezes, not a new target
  "pending",    // pending — not yet executing
]);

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
      labels[num] = FRONT_FACING_PHASE_LABELS[num] || DEFAULT_PHASE_LABELS[num] || entry?.label || `P${num}`;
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

  const categoryRingLayout = useMemo(() => buildCategoryRings(PHASE_CATEGORIES.length), [PHASE_CATEGORIES.length]);

  const outerMostR = useMemo(() => {
    if (categoryRingLayout.length === 0) return OUTER_RING_R;
    return Math.max(OUTER_RING_R, categoryRingLayout[categoryRingLayout.length - 1].outerR + 12);
  }, [categoryRingLayout]);

  const phaseStateMap = useMemo(() => {
    const m = new Map<number, PhaseState>();
    phaseTimeline.forEach(p => m.set(p.phaseNumber, p.state));
    return m;
  }, [phaseTimeline]);

  const getState = useCallback((n: number) => phaseStateMap.get(n) ?? "pending", [phaseStateMap]);

  // Only "processing" is a true active phase execution state.
  // NON_PHASE_STATES and internal system phases (phaseId "_synthesis" etc.) are not active targets.
  const activePhaseNum = useMemo(() => {
    const e = phaseTimeline.find(p => p.state === "processing" && !NON_PHASE_STATES.has(p.state) && !p.phaseId?.startsWith("_"));
    return e ? e.phaseNumber : null;
  }, [phaseTimeline]);

  const categoryCompletion = useMemo<CategoryCompletion[]>(() => {
    return PHASE_CATEGORIES.map(cat => {
      const done = cat.phases.filter(p => getState(p) === "complete").length;
      const active = activePhaseNum !== null && cat.phases.includes(activePhaseNum);
      const hasRetry = cat.phases.some(p => getState(p) === "retry");
      const hasError = cat.phases.some(p => getState(p) === "hardlock");
      return { done, total: cat.phases.length, ratio: done / cat.phases.length, active, hasRetry, hasError };
    });
  }, [phaseStateMap, activePhaseNum, getState, PHASE_CATEGORIES]);

  const energyLevel = completedCount / TOTAL;

  const dataFlowParticles = useMemo(() => buildDataFlowParticles(), []);

  return {
    activePhaseNums,
    TOTAL,
    PHASE_LABELS,
    PHASE_IDS,
    PHASE_CATEGORIES,
    phaseToIdx,
    midAngle,
    categoryRingLayout,
    outerMostR,
    phaseStateMap,
    getState,
    activePhaseNum,
    categoryCompletion,
    energyLevel,
    dataFlowParticles,
  };
}

export function useAnimationState(phaseTimeline: PhaseTimelineEntry[], runState: RunState, completedCount: number, TOTAL: number, midAngle: (n: number) => number, phaseToIdx: Record<number, number>, lockRotation?: boolean) {
  const [ignitingIdx, setIgnitingIdx] = useState<number | null>(null);
  const [handoffBurstIdx, setHandoffBurstIdx] = useState<number | null>(null);
  const prevCompletedRef = useRef<Set<number>>(new Set());
  const prevActiveRef = useRef<number | null>(null);
  const igniteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [cogRotation, setCogRotation] = useState(0);
  const cogRafRef = useRef<number | null>(null);
  const [torquePulse, setTorquePulse] = useState(false);
  const [activeRadialTicks, setActiveRadialTicks] = useState(false);
  const [retryStutter, setRetryStutter] = useState(false);
  const [hardlockSeize, setHardlockSeize] = useState(false);
  const [sigilPulse, setSigilPulse] = useState(false);
  const torqueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sigilPulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transitionBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const frameCountRef = useRef(0);
  const burstDebounceRef = useRef(0);

  const [heartbeat, setHeartbeat] = useState(0);
  const [wheelRotation, setWheelRotation] = useState(0);
  const targetWheelRotation = useRef(0);
  const lastStableRotationRef = useRef(0);
  const prevRunStateRef = useRef<RunState>(runState);
  const wheelGroup1Ref = useRef<SVGGElement>(null);
  const wheelGroup2Ref = useRef<SVGGElement>(null);
  const activePhaseNumRef = useRef<number | null>(null);
  const completedCountRef = useRef(0);
  const [validationIntensity, setValidationIntensity] = useState(0);

  useEffect(() => {
    completedCountRef.current = completedCount;
  }, [completedCount]);

  useEffect(() => {
    // Track only real protocol phases (not internal system phases like _synthesis) as active.
    const active = phaseTimeline.find(p => p.state === "processing" && !NON_PHASE_STATES.has(p.state) && !p.phaseId?.startsWith("_"));
    activePhaseNumRef.current = active ? active.phaseNumber : null;
  }, [phaseTimeline]);

  const [transitionBurst, setTransitionBurst] = useState(false);

  useEffect(() => {
    const isHardlocked = runState === "hardlocked" || runState === "hardlocked_reviewable";
    const wasHardlocked = prevRunStateRef.current === "hardlocked" || prevRunStateRef.current === "hardlocked_reviewable";
    if (isHardlocked && !wasHardlocked) {
      setHardlockSeize(true);
    } else if (!isHardlocked && wasHardlocked) {
      setHardlockSeize(false);
    }
    prevRunStateRef.current = runState;
  }, [runState]);

  const cogSpeedRef = useRef(0.002);
  const cogAngleRef = useRef(0);
  const wheelRotationRef = useRef(0);
  const heartbeatRef = useRef(0);

  useEffect(() => {
    const targetSpeed = runState === "running"
      ? (transitionBurst ? 0.8 : 0.015)
      : runState === "completed" ? 0.002
      : (runState === "hardlocked" || runState === "hardlocked_reviewable") ? 0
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

        const easeFactor = (runState === "hardlocked" || runState === "hardlocked_reviewable") ? 8 : 3;
        cogSpeedRef.current += (targetSpeed - cogSpeedRef.current) * Math.min(1, dt * easeFactor);
        const effectiveSpeed = retryStutter ? cogSpeedRef.current * 0.1 : cogSpeedRef.current;
        cogAngleRef.current += dt * effectiveSpeed * (180 / Math.PI);

        if (!isFinite(cogAngleRef.current)) cogAngleRef.current = 0;

        heartbeatRef.current = (heartbeatRef.current + dt * 0.955) % 1;

        const target = targetWheelRotation.current;
        const diff = target - wheelRotationRef.current;
        if (Math.abs(diff) >= 0.002) {
          wheelRotationRef.current += diff * Math.min(1, dt * 5);
        } else {
          wheelRotationRef.current = target;
        }
        const wDeg = wheelRotationRef.current * 180 / Math.PI;
        if (wheelGroup1Ref.current) wheelGroup1Ref.current.setAttribute("transform", `rotate(${wDeg}, ${CX}, ${CY})`);
        if (wheelGroup2Ref.current) wheelGroup2Ref.current.setAttribute("transform", `rotate(${wDeg}, ${CX}, ${CY})`);

        frameCountRef.current++;
        if (frameCountRef.current % 2 === 0) {
          if (!cancelled) {
            setCogRotation(cogAngleRef.current);
            setHeartbeat(heartbeatRef.current);
            setWheelRotation(wheelRotationRef.current);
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

  useEffect(() => {
    if (runState === "completed") {
      const lastCompleted = phaseTimeline.filter(p => p.state === "complete").map(p => p.phaseNumber);
      const maxPhase = lastCompleted.length > 0 ? Math.max(...lastCompleted) : TOTAL;
      let target = -Math.PI / 2 - midAngle(maxPhase);
      while (target > targetWheelRotation.current + Math.PI) target -= 2 * Math.PI;
      while (target < targetWheelRotation.current - Math.PI) target += 2 * Math.PI;
      if (target > targetWheelRotation.current + 0.01) target -= 2 * Math.PI;
      targetWheelRotation.current = target;
      lastStableRotationRef.current = target;
      return;
    }

    // When lockRotation is set (synthesis active, retry in progress), hold lastStableRotationRef.
    // Also exclude NON_PHASE_STATES and internal _* phases from rotation targeting.
    const activeProcessingPhase = lockRotation
      ? null
      : phaseTimeline.find(
          p => p.state === "processing" && !NON_PHASE_STATES.has(p.state) && !p.phaseId?.startsWith("_")
        );
    if (activeProcessingPhase) {
      let target = -Math.PI / 2 - midAngle(activeProcessingPhase.phaseNumber);
      while (target > targetWheelRotation.current + Math.PI) target -= 2 * Math.PI;
      while (target < targetWheelRotation.current - Math.PI) target += 2 * Math.PI;
      if (target > targetWheelRotation.current + 0.01) target -= 2 * Math.PI;
      targetWheelRotation.current = target;
      // Save stable rotation — this is a real phase position
      lastStableRotationRef.current = target;
    } else if (runState === "idle") {
      targetWheelRotation.current = 0;
      lastStableRotationRef.current = 0;
    } else {
      // Non-phase state: NON_PHASE_STATES (retry/hardlock/skipped) or runtime states
      // (synthesizing, validating, adjusting, consistency_check, completed).
      // Hold last stable rotation — no recomputation.
      targetWheelRotation.current = lastStableRotationRef.current;
    }
  }, [phaseTimeline, runState, lockRotation]);

  const triggerBurst = useCallback(() => {
    const now = performance.now();
    if (now - burstDebounceRef.current < 400) return;
    burstDebounceRef.current = now;
    setTorquePulse(true);
    setActiveRadialTicks(true);
    setTransitionBurst(true);
    setSigilPulse(true);
    if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
    torqueTimerRef.current = setTimeout(() => setTorquePulse(false), 600);
    if (activeTickTimerRef.current) clearTimeout(activeTickTimerRef.current);
    activeTickTimerRef.current = setTimeout(() => setActiveRadialTicks(false), 800);
    if (transitionBurstTimerRef.current) clearTimeout(transitionBurstTimerRef.current);
    transitionBurstTimerRef.current = setTimeout(() => setTransitionBurst(false), 320);
    if (sigilPulseTimerRef.current) clearTimeout(sigilPulseTimerRef.current);
    sigilPulseTimerRef.current = setTimeout(() => setSigilPulse(false), 350);
  }, []);

  useEffect(() => {
    // For burst/transition effects, only trigger on real "processing" phase transitions.
    // NON_PHASE_STATES and internal phases (phaseId "_synthesis" etc.) do NOT trigger burst.
    const activeProcessing = phaseTimeline.find(p => p.state === "processing" && !NON_PHASE_STATES.has(p.state) && !p.phaseId?.startsWith("_"));
    const activeRetry = phaseTimeline.find(p => p.state === "retry");
    const num = activeProcessing ? activeProcessing.phaseNumber : null;
    const isRetry = activeRetry !== undefined;
    const retryCount = activeRetry?.retries ?? 0;
    if (num !== null && num !== prevActiveRef.current) {
      triggerBurst();
    }
    if (isRetry) {
      setRetryStutter(true);
      setValidationIntensity(Math.min(1, 0.4 + retryCount * 0.2));
    } else {
      if (retryStutter) setRetryStutter(false);
      setValidationIntensity(0);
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
      const completedIdx = phaseToIdx[newly[0]] ?? 0;
      const nextIdx = Math.min(completedIdx + 1, TOTAL - 1);
      setIgnitingIdx(nextIdx);
      igniteTimerRef.current = setTimeout(() => setIgnitingIdx(null), 400);
      setHandoffBurstIdx(completedIdx);
      if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
      handoffTimerRef.current = setTimeout(() => setHandoffBurstIdx(null), 700);
    }
  }, [phaseTimeline]);

  useEffect(() => () => {
    if (igniteTimerRef.current) clearTimeout(igniteTimerRef.current);
    if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
    if (activeTickTimerRef.current) clearTimeout(activeTickTimerRef.current);
    if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
    if (transitionBurstTimerRef.current) clearTimeout(transitionBurstTimerRef.current);
    if (sigilPulseTimerRef.current) clearTimeout(sigilPulseTimerRef.current);
    if (cogRafRef.current !== null) { cancelAnimationFrame(cogRafRef.current); cogRafRef.current = null; }
  }, []);

  return {
    ignitingIdx,
    handoffBurstIdx,
    cogRotation,
    torquePulse,
    activeRadialTicks,
    retryStutter,
    hardlockSeize,
    sigilPulse,
    heartbeat,
    wheelRotation,
    wheelGroup1Ref,
    wheelGroup2Ref,
    validationIntensity,
    transitionBurst,
  };
}
