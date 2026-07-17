import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import type { RunState, PhaseState, PhaseTimelineEntry, CategoryDef, CategoryCompletion, CategoryRingLayout } from "./wheelTypes";
import { DEFAULT_PHASE_LABELS, FRONT_FACING_PHASE_LABELS, OUTER_RING_R, CX, CY, getPublicStageLabel } from "./wheelConfig";
import { getPhaseAngle, buildDynamicCategories, buildCategoryRings, buildDataFlowParticles, easeOutCubic } from "./wheelMath";

const NON_PHASE_STATES: ReadonlySet<PhaseState> = new Set<PhaseState>([
  "retry",
  "skipped",
  "timed_out",
  "hardlock",
  "pending",
]);

export function useWheelState(phaseTimeline: PhaseTimelineEntry[], runState: RunState, completedCount: number, isAdmin = false) {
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
      if (isAdmin) {
        labels[num] = FRONT_FACING_PHASE_LABELS[num] || DEFAULT_PHASE_LABELS[num] || entry?.label || `P${num}`;
      } else {
        // Non-admin sees the public-safe six-stage label. The server-side publicLabel
        // on the timeline entry takes precedence over the static PUBLIC_STAGE_LABELS map.
        labels[num] = getPublicStageLabel(num, entry?.publicLabel);
      }
    });
    return labels;
  }, [activePhaseNums, phaseTimeline, isAdmin]);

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

export function useAnimationState(phaseTimeline: PhaseTimelineEntry[], runState: RunState, completedCount: number, TOTAL: number, midAngle: (n: number) => number, phaseToIdx: Record<number, number>, lockRotation?: boolean, elapsedSeconds?: number, etaSecs?: number | "calculating" | "imminent" | null, activePhaseNums?: number[], getState?: (n: number) => PhaseState) {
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
  // Task #1186 (T003): commit animated values to React state on a low-frequency,
  // time-based cadence (≈10Hz) instead of every other frame. The animation loop
  // already drives `wheelGroup{1,2}Ref` directly via setAttribute; the remaining
  // values (cog/heartbeat/leadingArc) flow into children that compute subtle
  // visual effects where 100ms granularity is below the perceptual threshold.
  // This eliminates per-frame React reconciliation while preserving visuals.
  const lastStateCommitMsRef = useRef(0);
  const STATE_COMMIT_INTERVAL_MS = 100;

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

  // Periodic validation sweep — fires every ~12s during a run to show sustained activity
  const [periodicPulse, setPeriodicPulse] = useState(false);
  const periodicPulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const periodicIntervalRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Refs that track live timing props — read inside schedulePulse without re-triggering the effect
  const elapsedSecondsRef = useRef<number | undefined>(elapsedSeconds);
  const etaSecsRef = useRef<number | "calculating" | "imminent" | null | undefined>(etaSecs);
  elapsedSecondsRef.current = elapsedSeconds;
  etaSecsRef.current = etaSecs;

  useEffect(() => {
    completedCountRef.current = completedCount;
  }, [completedCount]);

  useEffect(() => {
    const active = phaseTimeline.find(p => p.state === "processing" && !NON_PHASE_STATES.has(p.state) && !p.phaseId?.startsWith("_"));
    activePhaseNumRef.current = active ? active.phaseNumber : null;
  }, [phaseTimeline]);

  const [transitionBurst, setTransitionBurst] = useState(false);

  // Smooth leading-arc interpolation (ease-out from start to target)
  const leadingArcAngleRef = useRef<number | null>(null);
  const leadingArcTargetRef = useRef<number | null>(null);
  const leadingArcStartRef = useRef<number | null>(null);
  const leadingArcStoredTargetRef = useRef<number | null>(null);
  const leadingArcProgressRef = useRef<number>(1);
  const leadingArcDurationRef = useRef<number>(0.45);
  const transitionBurstRef = useRef(false);
  const [leadingArcAngle, setLeadingArcAngle] = useState<number | null>(null);

  // Mirror transitionBurst into a ref so the animation loop can read it
  useEffect(() => { transitionBurstRef.current = transitionBurst; }, [transitionBurst]);

  // Compute the target leading-arc end angle whenever the timeline changes
  useEffect(() => {
    const nums = activePhaseNums;
    const gs = getState;
    const validRunState = runState === "running" || runState === "completed" || runState === "completed_with_errors";
    if (!nums || !gs || !validRunState) {
      leadingArcTargetRef.current = null;
      return;
    }
    const total = nums.length || 1;
    let leadingIdx = -1;
    for (let i = 0; i < nums.length; i++) {
      const st = gs(nums[i]);
      if (st === "complete" || st === "processing" || st === "retry") {
        leadingIdx = i;
      } else {
        break;
      }
    }
    if (leadingIdx < 0) {
      leadingArcTargetRef.current = null;
      return;
    }
    const lastNum = nums[leadingIdx];
    const lastState = gs(lastNum);
    const target = lastState === "complete"
      ? getPhaseAngle(leadingIdx + 1, total)
      : midAngle(lastNum);
    leadingArcTargetRef.current = target;
  }, [phaseTimeline, runState, activePhaseNums, getState, midAngle]);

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

  // Schedule periodic validation sweeps during running to keep the wheel feeling alive
  useEffect(() => {
    if (runState !== "running") {
      if (periodicIntervalRef.current) clearTimeout(periodicIntervalRef.current);
      periodicIntervalRef.current = null;
      setPeriodicPulse(false);
      return;
    }

    const schedulePulse = () => {
      // ─── Pulse interval tuning ────────────────────────────────────────────────
      // Delay is adapted from actual phase-run data available via elapsedSeconds
      // (how long the current phase has been running) and etaSecs (time left in
      // the whole run).  Real observed durations vary widely, so three tiers:
      //
      //   TIER A — phase is running long (elapsedSeconds ≥ 8s)
      //     → pulse sooner: 3.5–6.5 s  (shows the wheel is alive during slow ops)
      //
      //   TIER B — run is almost done (etaSecs is "imminent" or a number < 10)
      //     → back off: 18–26 s  (phases completing quickly; don't oversaturate)
      //
      //   TIER C — default / unknown timing
      //     → standard: 10–16 s  (original stagger, feels organic)
      //
      // To adjust thresholds edit the numbers below; the tiers are read in order
      // so the first match wins.
      // ─────────────────────────────────────────────────────────────────────────
      const elapsed = elapsedSecondsRef.current ?? 0;
      const eta = etaSecsRef.current;
      const nearlyDone = eta === "imminent" || (typeof eta === "number" && eta < 10);

      let delay: number;
      if (elapsed >= 8) {
        // Phase is taking a while — pulse soon to confirm activity
        delay = 3500 + Math.floor(Math.random() * 3000);
      } else if (nearlyDone) {
        // Run is almost finished — back off so we don't pulse right before completion
        delay = 18000 + Math.floor(Math.random() * 8000);
      } else {
        // Standard stagger — feels mechanical if it's exactly 12 s every time
        delay = 10000 + Math.floor(Math.random() * 6000);
      }

      periodicIntervalRef.current = setTimeout(() => {
        setPeriodicPulse(true);
        if (periodicPulseTimerRef.current) clearTimeout(periodicPulseTimerRef.current);
        periodicPulseTimerRef.current = setTimeout(() => {
          setPeriodicPulse(false);
          schedulePulse();
        }, 2800);
      }, delay);
    };

    schedulePulse();

    return () => {
      if (periodicIntervalRef.current) clearTimeout(periodicIntervalRef.current);
      if (periodicPulseTimerRef.current) clearTimeout(periodicPulseTimerRef.current);
    };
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

        // Interpolate leading-arc end angle toward its target with an ease-out curve.
        // When the target changes, capture the current angle as the start and reset
        // progress to 0; each frame advances progress and applies easeOutCubic so the
        // tip rushes in and lands cleanly rather than floating asymptotically.
        const arcTarget = leadingArcTargetRef.current;
        if (arcTarget !== null) {
          if (leadingArcAngleRef.current === null) {
            leadingArcAngleRef.current = arcTarget;
            leadingArcStartRef.current = arcTarget;
            leadingArcStoredTargetRef.current = arcTarget;
            leadingArcProgressRef.current = 1;
          } else {
            const storedTarget = leadingArcStoredTargetRef.current;
            if (storedTarget === null || Math.abs(storedTarget - arcTarget) > 1e-6) {
              leadingArcStartRef.current = leadingArcAngleRef.current;
              leadingArcProgressRef.current = 0;
              leadingArcDurationRef.current = transitionBurstRef.current ? 0.18 : 0.45;
              leadingArcStoredTargetRef.current = arcTarget;
            }
            if (leadingArcProgressRef.current < 1) {
              leadingArcProgressRef.current = Math.min(
                1,
                leadingArcProgressRef.current + dt / leadingArcDurationRef.current,
              );
              const eased = easeOutCubic(leadingArcProgressRef.current);
              const s = leadingArcStartRef.current ?? leadingArcAngleRef.current;
              leadingArcAngleRef.current =
                leadingArcProgressRef.current >= 1
                  ? arcTarget
                  : s + (arcTarget - s) * eased;
            } else {
              leadingArcAngleRef.current = arcTarget;
            }
          }
        } else {
          leadingArcAngleRef.current = null;
          leadingArcStartRef.current = null;
          leadingArcProgressRef.current = 1;
          leadingArcStoredTargetRef.current = null;
        }

        frameCountRef.current++;
        // Time-based commit gate (≈10Hz) — replaces previous every-other-frame
        // setState batch (~30Hz at 60fps). The wheel rotation is already
        // applied directly to the DOM via setAttribute above, so React state
        // here only feeds subtle child-driven effects (cog drift, heartbeat
        // pulse, leading arc tip) where 100ms granularity is imperceptible.
        if (!cancelled && now - lastStateCommitMsRef.current >= STATE_COMMIT_INTERVAL_MS) {
          lastStateCommitMsRef.current = now;
          setCogRotation(cogAngleRef.current);
          setHeartbeat(heartbeatRef.current);
          setWheelRotation(wheelRotationRef.current);
          setLeadingArcAngle(leadingArcAngleRef.current);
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
      lastStableRotationRef.current = target;
    } else if (runState === "idle") {
      targetWheelRotation.current = 0;
      lastStableRotationRef.current = 0;
    } else {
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
      // Keep a low baseline validation intensity while running — the authority ring is always subtly active
      setValidationIntensity(runState === "running" ? 0.28 : 0);
    }
    prevActiveRef.current = num;
  }, [phaseTimeline, runState]);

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
    if (periodicIntervalRef.current) clearTimeout(periodicIntervalRef.current);
    if (periodicPulseTimerRef.current) clearTimeout(periodicPulseTimerRef.current);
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
    periodicPulse,
    leadingArcAngle,
  };
}
