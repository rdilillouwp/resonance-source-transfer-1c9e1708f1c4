import wolfSigilPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";

type RunState = "idle" | "running" | "completed" | "hardlocked" | "error";
type PhaseState = "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped";

interface PhaseTimelineEntry {
  phaseNumber: number;
  state: PhaseState;
  retries?: number;
}

interface CircularProtocolEngineProps {
  phaseTimeline: PhaseTimelineEntry[];
  runState: RunState;
  completedCount: number;
  size?: number;
}

const PHASE_LABELS: Record<number, string> = {
  1: "CONTENT READ", 2: "STRUCTURE", 3: "VOICE DETECT", 4: "TONE CALIBR",
  5: "DEEP SCAN", 6: "PATTERN MATCH", 7: "PERSPECTIVE", 8: "FACT CHECK",
  9: "CONSISTENCY", 10: "CONTEXT LINK", 11: "DEEP ANALYSIS", 12: "FLOW TRACE",
  13: "SOURCE EVAL", 14: "RISK REVIEW", 15: "BENCHMARK", 16: "VALIDATION",
  17: "FINAL REVIEW", 18: "QUALITY GATE", 19: "VERIFICATION", 20: "ASSEMBLY", 21: "DELIVERY",
};

const ROMAN: Record<number, string> = {
  1: "I", 2: "II", 3: "III", 4: "IV", 5: "V", 6: "VI", 7: "VII",
  8: "VIII", 9: "IX", 10: "X", 11: "XI", 12: "XII", 13: "XIII",
  14: "XIV", 15: "XV", 16: "XVI", 17: "XVII", 18: "XVIII", 19: "XIX",
  20: "XX", 21: "XXI",
};

const TOTAL = 21;
const CX = 240;
const CY = 240;
const SIGIL_RADIUS = 72;

const OUTER_RING_R = 220;
const OUTER_GEAR_OUTER_R = 232;
const OUTER_GEAR_INNER_R = 210;
const OUTER_TEETH = 36;

const PHASE_RING_OUTER_R = 202;
const PHASE_RING_INNER_R = 150;
const INNER_CORE_R = 144;
const INNER_IRIS_R = 100;

const PHASE_CATEGORIES = [
  { name: "SYMBOLIC", phases: [1, 2, 3, 4, 5] },
  { name: "STRUCTURAL", phases: [6, 7, 8, 9, 10] },
  { name: "IDENTITY", phases: [11, 12, 13, 14, 15] },
  { name: "AUDIT", phases: [16, 17, 18, 19, 20, 21] },
];

const ANALYSIS_RINGS = [
  { catIdx: 0, innerR: 205, outerR: 210, teeth: 20, baseSpeed: 0.08, dir: 1, width: 0.4 },
  { catIdx: 1, innerR: 224, outerR: 230, teeth: 28, baseSpeed: 0.055, dir: -1, width: 0.3 },
  { catIdx: 2, innerR: 234, outerR: 240, teeth: 22, baseSpeed: 0.095, dir: 1, width: 0.35 },
  { catIdx: 3, innerR: 244, outerR: 251, teeth: 34, baseSpeed: 0.045, dir: -1, width: 0.3 },
];

interface GearSpec {
  cx: number;
  cy: number;
  innerR: number;
  outerR: number;
  teeth: number;
  speed: number;
  material: "brass" | "steel" | "tungsten";
  hubR: number;
  holeCount: number;
}

function polarToXY(angle: number, r: number): [number, number] {
  return [CX + r * Math.cos(angle), CY + r * Math.sin(angle)];
}

const ANCHOR_GEAR: GearSpec = {
  cx: CX, cy: CY, innerR: 62, outerR: 85, teeth: 24,
  speed: 0.8, material: "brass", hubR: 10, holeCount: 8,
};

const MEDIUM_GEARS: GearSpec[] = (() => {
  const R = 100;
  const specs: GearSpec[] = [];
  const angles = [0, 60, 120, 180, 240, 300];
  const sizes: [number, number, number, "brass" | "steel" | "tungsten"][] = [
    [20, 30, 12, "steel"], [22, 32, 14, "brass"], [18, 27, 10, "tungsten"],
    [21, 31, 12, "steel"], [19, 28, 10, "brass"], [23, 33, 14, "tungsten"],
  ];
  angles.forEach((deg, i) => {
    const rad = (deg - 90) * Math.PI / 180;
    const [bR, tR, tc, mat] = sizes[i];
    specs.push({
      cx: CX + R * Math.cos(rad), cy: CY + R * Math.sin(rad),
      innerR: bR, outerR: tR, teeth: tc, speed: -1.2 - i * 0.15,
      material: mat, hubR: 6, holeCount: i % 2 === 0 ? 5 : 4,
    });
  });
  return specs;
})();

const MICRO_GEARS: GearSpec[] = (() => {
  const R = 122;
  const specs: GearSpec[] = [];
  const angles = [30, 90, 150, 210, 270, 330];
  angles.forEach((deg, i) => {
    const rad = (deg - 90) * Math.PI / 180;
    const mat: ("brass" | "steel" | "tungsten")[] = ["tungsten", "steel", "brass", "tungsten", "brass", "steel"];
    specs.push({
      cx: CX + R * Math.cos(rad), cy: CY + R * Math.sin(rad),
      innerR: 9 + (i % 3) * 2, outerR: 14 + (i % 3) * 3, teeth: 8 + (i % 3) * 2,
      speed: 2.5 + i * 0.3, material: mat[i], hubR: 3.5, holeCount: 0,
    });
  });
  return specs;
})();

const SAT_ANGLES = [40, 160, 280];
const SAT_DIST = 250;
const SAT_SPECS: [number, number, number, "brass" | "steel"][] = [
  [32, 46, 16, "brass"], [28, 40, 14, "steel"], [30, 43, 14, "brass"],
];

const DEEP_SPECS: GearSpec[] = [
  { cx: 180, cy: 180, innerR: 40, outerR: 54, teeth: 18, speed: 0.25, material: "tungsten", hubR: 8, holeCount: 6 },
  { cx: 305, cy: 285, innerR: 36, outerR: 48, teeth: 16, speed: -0.3, material: "tungsten", hubR: 7, holeCount: 5 },
  { cx: 240, cy: 315, innerR: 28, outerR: 38, teeth: 12, speed: 0.35, material: "tungsten", hubR: 6, holeCount: 4 },
  { cx: 170, cy: 300, innerR: 22, outerR: 30, teeth: 10, speed: -0.4, material: "tungsten", hubR: 5, holeCount: 3 },
];

function buildGearPath(cx: number, cy: number, innerR: number, outerR: number, toothCount: number): string {
  const parts: string[] = [];
  const step = (2 * Math.PI) / toothCount;
  const toothW = step * 0.38;
  const tipW = toothW * 0.55;
  for (let i = 0; i < toothCount; i++) {
    const base = i * step - Math.PI / 2;
    const b1 = base - toothW, t1 = base - tipW, t2 = base + tipW, b2 = base + toothW;
    const pts = [
      [cx + innerR * Math.cos(b1), cy + innerR * Math.sin(b1)],
      [cx + outerR * Math.cos(t1), cy + outerR * Math.sin(t1)],
      [cx + outerR * Math.cos(t2), cy + outerR * Math.sin(t2)],
      [cx + innerR * Math.cos(b2), cy + innerR * Math.sin(b2)],
    ];
    if (i === 0) parts.push(`M ${pts[0][0]} ${pts[0][1]}`);
    else parts.push(`L ${pts[0][0]} ${pts[0][1]}`);
    parts.push(`L ${pts[1][0]} ${pts[1][1]}`, `L ${pts[2][0]} ${pts[2][1]}`, `L ${pts[3][0]} ${pts[3][1]}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

function getPhaseAngle(index: number): number {
  return (index / TOTAL) * 2 * Math.PI - Math.PI / 2;
}

function getPhaseMidAngle(phaseNum: number): number {
  return getPhaseAngle(phaseNum - 1) + (Math.PI / TOTAL);
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

interface TransferParticle {
  fromIdx: number;
  toIdx: number;
  startTime: number;
}

function DiamondIndicator({ cx, cy, size, fill, fillOpacity, stroke, strokeOpacity, strokeWidth, filter, className }: {
  cx: number; cy: number; size: number; fill: string; fillOpacity: number | string;
  stroke?: string; strokeOpacity?: number | string; strokeWidth?: number | string;
  filter?: string; className?: string;
}) {
  const d = `M ${cx} ${cy - size} L ${cx + size * 0.7} ${cy} L ${cx} ${cy + size} L ${cx - size * 0.7} ${cy} Z`;
  return <path d={d} fill={fill} fillOpacity={fillOpacity}
    stroke={stroke} strokeOpacity={strokeOpacity} strokeWidth={strokeWidth}
    filter={filter} className={className} />;
}

export default function CircularProtocolEngine({ phaseTimeline, runState, completedCount, size = 480 }: CircularProtocolEngineProps) {
  const scale = size / 480;

  const [transferParticle, setTransferParticle] = useState<TransferParticle | null>(null);
  const [particleProgress, setParticleProgress] = useState(0);
  const [ignitingIdx, setIgnitingIdx] = useState<number | null>(null);
  const [handoffBurstIdx, setHandoffBurstIdx] = useState<number | null>(null);
  const prevCompletedRef = useRef<Set<number>>(new Set());
  const prevActiveRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const igniteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [cogRotation, setCogRotation] = useState(0);
  const cogRafRef = useRef<number | null>(null);
  const [torquePulse, setTorquePulse] = useState(false);
  const [activeRadialTicks, setActiveRadialTicks] = useState(false);
  const [retryStutter, setRetryStutter] = useState(false);
  const [hardlockSeize, setHardlockSeize] = useState(false);
  const torqueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const burstDebounceRef = useRef(0);

  const [heartbeat, setHeartbeat] = useState(0);
  const [wheelRotation, setWheelRotation] = useState(0);
  const targetWheelRotation = useRef(0);
  const lastPhaseChangeTime = useRef(0);
  const prevRunStateRef = useRef<RunState>(runState);
  const gear1Ref = useRef<SVGGElement>(null);
  const gear2Ref = useRef<SVGGElement>(null);
  const gear3Ref = useRef<SVGGElement>(null);
  const wheelGroup1Ref = useRef<SVGGElement>(null);
  const wheelGroup2Ref = useRef<SVGGElement>(null);
  const frameCountRef = useRef(0);
  const ring0Ref = useRef<SVGGElement>(null);
  const ring1Ref = useRef<SVGGElement>(null);
  const ring2Ref = useRef<SVGGElement>(null);
  const ring3Ref = useRef<SVGGElement>(null);
  const ringGroupRefs = [ring0Ref, ring1Ref, ring2Ref, ring3Ref];
  const ringAngleRefs = useRef([0, 0, 0, 0]);
  const ringSpeedRefs = useRef([0, 0, 0, 0]);
  const activePhaseNumRef = useRef<number | null>(null);
  const completedCountRef = useRef(0);

  useEffect(() => {
    if (runState === "hardlocked" && prevRunStateRef.current !== "hardlocked") {
      setHardlockSeize(true);
    } else if (runState !== "hardlocked" && prevRunStateRef.current === "hardlocked") {
      setHardlockSeize(false);
    }
    prevRunStateRef.current = runState;
  }, [runState]);

  const cogSpeedRef = useRef(0.006);
  const cogAngleRef = useRef(0);

  const wheelRotationRef = useRef(0);
  const heartbeatRef = useRef(0);

  useEffect(() => {
    const targetSpeed = runState === "running" ? 0.014
      : runState === "completed" ? 0.003
      : runState === "hardlocked" ? 0
      : 0.006;
    let prevTime: number | null = null;
    const animate = (now: number) => {
      if (prevTime === null) { prevTime = now; cogRafRef.current = requestAnimationFrame(animate); return; }
      const dt = now - prevTime;
      prevTime = now;

      const easeFactor = runState === "hardlocked" ? 0.15 : 0.004;
      cogSpeedRef.current += (targetSpeed - cogSpeedRef.current) * Math.min(1, dt * easeFactor);
      const effectiveSpeed = retryStutter ? cogSpeedRef.current * 0.15 : cogSpeedRef.current;
      cogAngleRef.current += dt * effectiveSpeed;

      if (gear1Ref.current) gear1Ref.current.style.transform = `rotate(${(cogAngleRef.current * 0.3) % 360}deg)`;
      if (gear2Ref.current) gear2Ref.current.style.transform = `rotate(${(cogAngleRef.current * 0.5) % 360}deg)`;
      if (gear3Ref.current) gear3Ref.current.style.transform = `rotate(${(-cogAngleRef.current * 0.35) % 360}deg)`;

      heartbeatRef.current = (heartbeatRef.current + dt * 0.00001) % 1;

      const target = targetWheelRotation.current;
      const diff = target - wheelRotationRef.current;
      if (Math.abs(diff) >= 0.002) {
        const easeF = 0.08;
        wheelRotationRef.current += diff * easeF;
      } else {
        wheelRotationRef.current = target;
      }
      const wDeg = wheelRotationRef.current * 180 / Math.PI;
      if (wheelGroup1Ref.current) wheelGroup1Ref.current.style.transform = `rotate(${wDeg}deg)`;
      if (wheelGroup2Ref.current) wheelGroup2Ref.current.style.transform = `rotate(${wDeg}deg)`;

      const curActiveNum = activePhaseNumRef.current;
      const curCompleted = completedCountRef.current;
      const energyFactor = 1 + (curCompleted / TOTAL) * 0.8;
      ANALYSIS_RINGS.forEach((ring, i) => {
        const cat = PHASE_CATEGORIES[ring.catIdx];
        const catActive = curActiveNum !== null && cat.phases.includes(curActiveNum);
        const targetRingSpeed = runState === "running"
          ? (catActive ? ring.baseSpeed * 3.5 : ring.baseSpeed) * energyFactor
          : runState === "completed" ? ring.baseSpeed * 0.25
          : runState === "hardlocked" ? 0
          : ring.baseSpeed * 0.4;
        const effectiveRingSpeed = retryStutter && catActive ? targetRingSpeed * 0.15 : targetRingSpeed;
        ringSpeedRefs.current[i] += (effectiveRingSpeed - ringSpeedRefs.current[i]) * Math.min(1, dt * 0.003);
        ringAngleRefs.current[i] += dt * ringSpeedRefs.current[i] * ring.dir;
        const ref = ringGroupRefs[i];
        if (ref.current) ref.current.style.transform = `rotate(${ringAngleRefs.current[i] % 360}deg)`;
      });

      frameCountRef.current++;
      if (frameCountRef.current % 3 === 0) {
        setCogRotation(cogAngleRef.current);
        setHeartbeat(heartbeatRef.current);
        setWheelRotation(wheelRotationRef.current);
      }

      cogRafRef.current = requestAnimationFrame(animate);
    };
    cogRafRef.current = requestAnimationFrame(animate);
    return () => { if (cogRafRef.current) cancelAnimationFrame(cogRafRef.current); };
  }, [runState, retryStutter]);

  useEffect(() => {
    if (runState === "completed") {
      const lastCompleted = phaseTimeline.filter(p => p.state === "complete").map(p => p.phaseNumber);
      const maxPhase = lastCompleted.length > 0 ? Math.max(...lastCompleted) : TOTAL;
      let target = -Math.PI / 2 - getPhaseMidAngle(maxPhase);
      while (target > targetWheelRotation.current + Math.PI) target -= 2 * Math.PI;
      while (target < targetWheelRotation.current - Math.PI) target += 2 * Math.PI;
      if (target > targetWheelRotation.current + 0.01) target -= 2 * Math.PI;
      targetWheelRotation.current = target;
      lastPhaseChangeTime.current = performance.now();
      return;
    }

    const active = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    if (active) {
      let target = -Math.PI / 2 - getPhaseMidAngle(active.phaseNumber);
      while (target > targetWheelRotation.current + Math.PI) target -= 2 * Math.PI;
      while (target < targetWheelRotation.current - Math.PI) target += 2 * Math.PI;
      if (target > targetWheelRotation.current + 0.01) target -= 2 * Math.PI;
      targetWheelRotation.current = target;
      lastPhaseChangeTime.current = performance.now();
    } else if (runState === "idle") {
      targetWheelRotation.current = 0;
    }
  }, [phaseTimeline, runState]);

  const triggerBurst = useCallback(() => {
    const now = performance.now();
    if (now - burstDebounceRef.current < 400) return;
    burstDebounceRef.current = now;
    setTorquePulse(true);
    setActiveRadialTicks(true);
    if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
    torqueTimerRef.current = setTimeout(() => setTorquePulse(false), 600);
    if (activeTickTimerRef.current) clearTimeout(activeTickTimerRef.current);
    activeTickTimerRef.current = setTimeout(() => setActiveRadialTicks(false), 800);
  }, []);

  useEffect(() => {
    const active = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    const num = active ? active.phaseNumber : null;
    const isRetry = active?.state === "retry";
    if (num !== null && num !== prevActiveRef.current) {
      triggerBurst();
    }
    if (isRetry && !retryStutter) {
      setRetryStutter(true);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      retryTimerRef.current = setTimeout(() => setRetryStutter(false), 500);
    } else if (!isRetry && retryStutter) {
      setRetryStutter(false);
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
      if (!transferParticle) {
        setTransferParticle({ fromIdx: newly[0] - 1, toIdx: newly[0] % TOTAL, startTime: performance.now() });
        setParticleProgress(0);
      }
      setHandoffBurstIdx(newly[0] - 1);
      if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
      handoffTimerRef.current = setTimeout(() => setHandoffBurstIdx(null), 700);
    }
  }, [phaseTimeline]);

  useEffect(() => {
    if (!transferParticle) return;
    const animate = (now: number) => {
      const raw = Math.min((now - transferParticle.startTime) / 500, 1);
      setParticleProgress(raw);
      if (raw < 1) { rafRef.current = requestAnimationFrame(animate); }
      else {
        rafRef.current = null;
        const idx = transferParticle.toIdx;
        setTransferParticle(null);
        setIgnitingIdx(idx);
        igniteTimerRef.current = setTimeout(() => setIgnitingIdx(null), 400);
      }
    };
    rafRef.current = requestAnimationFrame(animate);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [transferParticle]);

  useEffect(() => () => {
    if (igniteTimerRef.current) clearTimeout(igniteTimerRef.current);
    if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
    if (activeTickTimerRef.current) clearTimeout(activeTickTimerRef.current);
    if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
  }, []);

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

  useEffect(() => { activePhaseNumRef.current = activePhaseNum; }, [activePhaseNum]);
  useEffect(() => { completedCountRef.current = completedCount; }, [completedCount]);

  const categoryCompletion = useMemo(() => {
    return PHASE_CATEGORIES.map(cat => {
      const done = cat.phases.filter(p => getState(p) === "complete").length;
      const active = activePhaseNum !== null && cat.phases.includes(activePhaseNum);
      return { done, total: cat.phases.length, ratio: done / cat.phases.length, active };
    });
  }, [phaseStateMap, activePhaseNum, getState]);

  const energyLevel = completedCount / TOTAL;

  const pulse = Math.sin(heartbeat * Math.PI * 2 * 1.8);
  const pulseI = Math.max(0, pulse);

  const statusLabel = runState === "idle" || runState === "error" ? "DORMANT"
    : runState === "running" ? "EXECUTING"
    : runState === "completed" ? "CERTIFIED" : "REVIEW REQUIRED";

  const statusColor = runState === "completed" ? "#B8860B"
    : runState === "running" ? "#FFBF00"
    : runState === "hardlocked" ? "#8B0000" : "rgba(139,115,85,0.30)";

  const containerClass = runState === "idle" || runState === "error" ? "engine-idle-breathe"
    : runState === "hardlocked" ? "cog-hardlock-glow" : "";

  const sigilStyle: React.CSSProperties = runState === "running"
    ? { filter: "brightness(1.05) saturate(1.2)" }
    : runState === "completed"
    ? { filter: "brightness(0.92) saturate(1.0) drop-shadow(0 0 10px rgba(184,134,11,0.4))" }
    : runState === "hardlocked"
    ? { filter: "brightness(0.4) saturate(0.15) drop-shadow(0 0 14px rgba(139,0,0,0.6))" }
    : { filter: "brightness(0.60) saturate(0.75)" };

  const eyePulseIntensity = runState === "running" ? pulseI * 0.15 : runState === "completed" ? pulseI * 0.08 : pulseI * 0.04;

  const sigilGlow = runState === "running"
    ? `0 0 ${32 + eyePulseIntensity * 8}px rgba(255,191,0,${0.30 + eyePulseIntensity * 0.08}), 0 0 ${16 + eyePulseIntensity * 4}px rgba(255,191,0,${0.18 + eyePulseIntensity * 0.05}), inset 0 0 20px rgba(0,0,0,0.5)`
    : runState === "completed"
    ? `0 0 ${20 + eyePulseIntensity * 4}px rgba(184,134,11,${0.30 + eyePulseIntensity * 0.05}), inset 0 0 16px rgba(0,0,0,0.5)`
    : runState === "hardlocked"
    ? "0 0 24px rgba(139,0,0,0.50), inset 0 0 16px rgba(0,0,0,0.6)"
    : `0 0 ${10 + eyePulseIntensity * 3}px rgba(139,115,85,${0.05 + eyePulseIntensity * 0.02}), inset 0 0 24px rgba(0,0,0,0.75)`;

  const sigilBorder = runState === "running"
    ? `1.5px solid rgba(255,191,0,${0.55 + eyePulseIntensity * 0.1})`
    : runState === "completed"
    ? "1.5px solid rgba(184,134,11,0.45)"
    : runState === "hardlocked"
    ? "1.5px solid rgba(139,0,0,0.55)"
    : "1.5px solid rgba(139,115,85,0.18)";

  let particleX = 0, particleY = 0;
  if (transferParticle) {
    const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
    const a1 = getPhaseAngle(transferParticle.fromIdx);
    let a2 = getPhaseAngle(transferParticle.toIdx);
    if (a2 <= a1) a2 += (2 * Math.PI) / TOTAL;
    const a = a1 + (a2 - a1) * easeInOut(particleProgress);
    particleX = CX + midR * Math.cos(a);
    particleY = CY + midR * Math.sin(a);
  }

  const fixedArrowAngle = -Math.PI / 2;
  const handTipR = PHASE_RING_OUTER_R - 8;
  const handBaseR = SIGIL_RADIUS + 12;
  const handTipX = CX + handTipR * Math.cos(fixedArrowAngle);
  const handTipY = CY + handTipR * Math.sin(fixedArrowAngle);
  const handBaseX = CX + handBaseR * Math.cos(fixedArrowAngle);
  const handBaseY = CY + handBaseR * Math.sin(fixedArrowAngle);

  const arrowSize = 6;
  const arrowPerp = fixedArrowAngle + Math.PI / 2;
  const arrowBack = fixedArrowAngle + Math.PI;
  const arrowTipX = handTipX;
  const arrowTipY = handTipY;
  const arrowLeftX = handTipX + arrowSize * 0.5 * Math.cos(arrowPerp) + arrowSize * Math.cos(arrowBack);
  const arrowLeftY = handTipY + arrowSize * 0.5 * Math.sin(arrowPerp) + arrowSize * Math.sin(arrowBack);
  const arrowRightX = handTipX - arrowSize * 0.5 * Math.cos(arrowPerp) + arrowSize * Math.cos(arrowBack);
  const arrowRightY = handTipY - arrowSize * 0.5 * Math.sin(arrowPerp) + arrowSize * Math.sin(arrowBack);

  const showHand = true;
  const wheelRotationDeg = wheelRotation * 180 / Math.PI;

  return (
    <div
      className={`relative flex items-center justify-center select-none ${containerClass}`}
      style={{ width: size, height: size, overflow: "visible" }}
      data-testid="protocol-engine"
    >
      <svg width={size} height={size} viewBox="-30 -30 540 540" xmlns="http://www.w3.org/2000/svg"
        style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <defs>
          <filter id="amberGlow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="deepAmberGlow" x="-150%" y="-150%" width="400%" height="400%">
            <feGaussianBlur stdDeviation="6" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="subtleGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="crimsonBleed" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="5" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="intenseCrimson" x="-150%" y="-150%" width="400%" height="400%">
            <feGaussianBlur stdDeviation="8" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <pattern id="sealedHatch" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="4" stroke="#B8860B" strokeWidth="0.3" strokeOpacity="0.12" />
          </pattern>
          <filter id="atmosphereBloom" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="8" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="handGlow" x="-200%" y="-200%" width="500%" height="500%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="pulseRipple" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="smokeBlur" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="12" />
          </filter>
          <filter id="smokeWispBlur" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="6" />
          </filter>

          <radialGradient id="pulseOutwardGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFBF00" stopOpacity="1" />
            <stop offset="30%" stopColor="#F97316" stopOpacity="0.5" />
            <stop offset="70%" stopColor="#B8860B" stopOpacity="0.15" />
            <stop offset="100%" stopColor="#8B7355" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="atmosphereGlow" cx="42%" cy="38%" r="55%">
            <stop offset="0%" stopColor={runState === "running" ? "#FFBF00" : "#8B7355"} stopOpacity={runState === "running" ? 0.08 : 0.03} />
            <stop offset="50%" stopColor="#8B7355" stopOpacity="0.015" />
            <stop offset="100%" stopColor="#000" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="coreGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#1a1a1a" />
            <stop offset="70%" stopColor="#111" />
            <stop offset="100%" stopColor="#0a0a0a" />
          </radialGradient>
          <path id="sigilArcTop" d={`M ${CX - 86} ${CY} A 86 86 0 0 1 ${CX + 86} ${CY}`} fill="none" />
          <path id="sigilArcBottom" d={`M ${CX - 86} ${CY} A 86 86 0 0 0 ${CX + 86} ${CY}`} fill="none" />
        </defs>

        {/* === ATMOSPHERE === */}
        <circle cx={CX} cy={CY} r={238} fill="url(#atmosphereGlow)" />
        <ellipse cx={CX - 50} cy={CY - 60} rx={130} ry={110}
          fill={runState === "running" ? "#FFBF00" : "#8B7355"}
          fillOpacity={runState === "running" ? 0.012 : 0.005}
          filter="url(#atmosphereBloom)" />

        {/* === CONCENTRIC ANALYSIS RINGS === */}
        {ANALYSIS_RINGS.slice().reverse().map((ring, _ri) => {
          const ri = ANALYSIS_RINGS.length - 1 - _ri;
          const cat = PHASE_CATEGORIES[ring.catIdx];
          const cc = categoryCompletion[ring.catIdx];
          const midR = (ring.innerR + ring.outerR) / 2;
          const baseOp = 0.06 + energyLevel * 0.14;
          const activeBoost = cc.active ? 0.12 : 0;
          const ref = ringGroupRefs[ri];

          return (
            <g key={`aring-${ri}`}>
              <circle cx={CX} cy={CY} r={ring.innerR} fill="none"
                stroke="#8B7355" strokeWidth="0.3" strokeOpacity={0.08 + energyLevel * 0.08} />
              <circle cx={CX} cy={CY} r={ring.outerR} fill="none"
                stroke="#8B7355" strokeWidth="0.3" strokeOpacity={0.08 + energyLevel * 0.08} />

              <g ref={ref}
                style={{ transformOrigin: `${CX}px ${CY}px`, willChange: "transform" }}
                className={hardlockSeize ? "cog-seized" : ""}>
                {Array.from({ length: ring.teeth }, (_, ti) => {
                  const step = (2 * Math.PI) / ring.teeth;
                  const gap = step * 0.14;
                  const a1 = ti * step - Math.PI / 2 + gap / 2;
                  const a2 = (ti + 1) * step - Math.PI / 2 - gap / 2;
                  const toothFrac = ti / ring.teeth;
                  const isLocked = toothFrac < cc.ratio;
                  const opacity = isLocked
                    ? 0.25 + energyLevel * 0.25 + activeBoost
                    : baseOp + activeBoost;
                  const color = isLocked ? "#B8860B" : cc.active ? "#FFBF00" : "#8B7355";

                  return (
                    <path key={`rt-${ri}-${ti}`}
                      d={`M ${CX + ring.innerR * Math.cos(a1)} ${CY + ring.innerR * Math.sin(a1)} A ${ring.innerR} ${ring.innerR} 0 0 1 ${CX + ring.innerR * Math.cos(a2)} ${CY + ring.innerR * Math.sin(a2)} L ${CX + ring.outerR * Math.cos(a2)} ${CY + ring.outerR * Math.sin(a2)} A ${ring.outerR} ${ring.outerR} 0 0 0 ${CX + ring.outerR * Math.cos(a1)} ${CY + ring.outerR * Math.sin(a1)} Z`}
                      fill={color} fillOpacity={opacity}
                      stroke={color} strokeWidth={ring.width} strokeOpacity={opacity * 0.4}
                      className={isLocked ? "analysis-ring-locked" : cc.active ? "analysis-ring-active" : ""} />
                  );
                })}

                {cc.ratio > 0 && cc.ratio < 1 && (() => {
                  const startA = -Math.PI / 2;
                  const endA = startA + cc.ratio * 2 * Math.PI;
                  const large = cc.ratio > 0.5 ? 1 : 0;
                  return (
                    <path
                      d={`M ${CX + midR * Math.cos(startA)} ${CY + midR * Math.sin(startA)} A ${midR} ${midR} 0 ${large} 1 ${CX + midR * Math.cos(endA)} ${CY + midR * Math.sin(endA)}`}
                      fill="none" stroke={cc.active ? "#FFBF00" : "#B8860B"}
                      strokeOpacity={0.2 + energyLevel * 0.2}
                      strokeWidth={cc.active ? 1.2 : 0.6} strokeLinecap="round" />
                  );
                })()}

                {cc.done > 0 && cat.phases.slice(0, cc.done).map((_, pi) => {
                  const tickA = (pi / cat.phases.length) * 2 * Math.PI - Math.PI / 2;
                  const tx = CX + midR * Math.cos(tickA);
                  const ty = CY + midR * Math.sin(tickA);
                  return (
                    <circle key={`tick-${ri}-${pi}`} cx={tx} cy={ty} r={1.2}
                      fill="#B8860B" fillOpacity={0.5 + energyLevel * 0.3} />
                  );
                })}
              </g>

              {cc.active && runState === "running" && (
                <circle cx={CX} cy={CY} r={midR}
                  fill="none" stroke="#FFBF00" strokeWidth="0.6"
                  strokeOpacity={0.04 + energyLevel * 0.06}
                  className="analysis-ring-glow" />
              )}
            </g>
          );
        })}

        {energyLevel > 0.3 && runState === "running" && (
          <g>
            {ANALYSIS_RINGS.slice(0, -1).map((ring, i) => {
              const nextRing = ANALYSIS_RINGS[i + 1];
              const gapR = (ring.outerR + nextRing.innerR) / 2;
              return (
                <circle key={`egap-${i}`} cx={CX} cy={CY} r={gapR}
                  fill="none" stroke="#FFBF00" strokeWidth={0.4}
                  strokeOpacity={0.02 + (energyLevel - 0.3) * 0.06}
                  strokeDasharray="2 6" />
              );
            })}
          </g>
        )}

        {/* === OUTER RING === */}
        <circle cx={CX} cy={CY} r={OUTER_RING_R} fill="none"
          stroke="#8B7355" strokeWidth="0.6" strokeOpacity="0.25" />
        <circle cx={CX} cy={CY} r={OUTER_RING_R - 4} fill="none"
          stroke="#6B5B45" strokeWidth="0.3" strokeOpacity="0.12" />

        {/* Outer tick ring — slow ambient rotation */}
        <g ref={gear1Ref} style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${(cogRotation * 0.3) % 360}deg)`, willChange: "transform" }}>
        <g className={hardlockSeize ? "cog-seized" : retryStutter ? "cog-retry-stutter" : ""}
          style={{ transformOrigin: `${CX}px ${CY}px` }}>
          {Array.from({ length: 84 }, (_, i) => {
            const a = (i / 84) * 2 * Math.PI - Math.PI / 2;
            const major = i % 4 === 0;
            const r1 = OUTER_RING_R;
            const r2 = major ? OUTER_RING_R - 8 : OUTER_RING_R - 4;
            return (
              <line key={`ot${i}`}
                x1={CX + r1 * Math.cos(a)} y1={CY + r1 * Math.sin(a)}
                x2={CX + r2 * Math.cos(a)} y2={CY + r2 * Math.sin(a)}
                stroke="#8B7355" strokeWidth={major ? 0.6 : 0.25}
                strokeOpacity={major ? 0.3 : 0.15} />
            );
          })}
        </g>
        </g>

        {/* HUD arc fragments */}
        <g ref={gear2Ref} style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${(cogRotation * 0.5) % 360}deg)`, willChange: "transform" }}>
        <g className={hardlockSeize ? "cog-seized" : ""}
          style={{ transformOrigin: `${CX}px ${CY}px` }}>
          {[0, 90, 180, 270].map((deg, i) => {
            const startA = (deg - 90) * Math.PI / 180;
            const arcLen = 20 * Math.PI / 180;
            const r = OUTER_RING_R + 4;
            return (
              <path key={`ha${i}`}
                d={`M ${CX + r * Math.cos(startA)} ${CY + r * Math.sin(startA)} A ${r} ${r} 0 0 1 ${CX + r * Math.cos(startA + arcLen)} ${CY + r * Math.sin(startA + arcLen)}`}
                fill="none" stroke="#8B7355" strokeWidth="0.5" strokeOpacity="0.15" />
            );
          })}
        </g>
        </g>

        {/* Counter-rotating arcs */}
        <g ref={gear3Ref} style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${(-cogRotation * 0.35) % 360}deg)`, willChange: "transform" }}>
        <g className={hardlockSeize ? "cog-seized" : ""}
          style={{ transformOrigin: `${CX}px ${CY}px` }}>
          {[45, 135, 225, 315].map((deg, i) => {
            const startA = (deg - 90) * Math.PI / 180;
            const arcLen = 12 * Math.PI / 180;
            const r = OUTER_RING_R + 8;
            return (
              <path key={`hb${i}`}
                d={`M ${CX + r * Math.cos(startA)} ${CY + r * Math.sin(startA)} A ${r} ${r} 0 0 1 ${CX + r * Math.cos(startA + arcLen)} ${CY + r * Math.sin(startA + arcLen)}`}
                fill="none" stroke="#6B5B45" strokeWidth="0.35" strokeOpacity="0.1"
                strokeDasharray="1.5 2" />
            );
          })}
        </g>
        </g>

        {/* === OUTER GLOWING SMOKE EFFECT === */}
        {(runState === "running" || runState === "completed") && (() => {
          const isRunning = runState === "running";
          const smokeOpacity = isRunning ? 0.07 : 0.025;
          const smokeR = OUTER_RING_R + 18;
          const wisps = [
            { angle: 0, dr: 22, size: 28, speed: 0.04 },
            { angle: 55, dr: 18, size: 22, speed: 0.03 },
            { angle: 110, dr: 25, size: 30, speed: 0.035 },
            { angle: 170, dr: 20, size: 25, speed: 0.045 },
            { angle: 230, dr: 24, size: 27, speed: 0.025 },
            { angle: 290, dr: 19, size: 24, speed: 0.038 },
            { angle: 35, dr: 16, size: 20, speed: 0.042 },
            { angle: 145, dr: 21, size: 26, speed: 0.032 },
            { angle: 200, dr: 17, size: 23, speed: 0.022 },
            { angle: 320, dr: 23, size: 29, speed: 0.04 },
          ];
          return (
            <g>
              <circle cx={CX} cy={CY} r={smokeR}
                fill="none" stroke="#FFBF00" strokeWidth="8"
                strokeOpacity={smokeOpacity}
                filter="url(#smokeBlur)" />
              <circle cx={CX} cy={CY} r={smokeR + 6}
                fill="none" stroke="#B8860B" strokeWidth="12"
                strokeOpacity={smokeOpacity * 0.5}
                filter="url(#smokeBlur)" />
              {wisps.map((w, i) => {
                const drift = Math.sin(heartbeat * Math.PI * 2 * 1.8 * w.speed + i * 1.7) * 0.5 + 0.5;
                const driftAngle = w.angle + drift * 8 - 4;
                const a = (driftAngle - 90) * Math.PI / 180;
                const r = OUTER_RING_R + w.dr + drift * 6;
                const wx = CX + r * Math.cos(a);
                const wy = CY + r * Math.sin(a);
                const wOpacity = smokeOpacity * (0.6 + drift * 0.4);
                return (
                  <ellipse key={`smoke${i}`}
                    cx={wx} cy={wy}
                    rx={w.size * (0.8 + drift * 0.4)} ry={w.size * (0.5 + drift * 0.3)}
                    fill="#FFBF00" fillOpacity={wOpacity}
                    transform={`rotate(${driftAngle + drift * 15} ${wx} ${wy})`}
                    filter="url(#smokeWispBlur)" />
                );
              })}
            </g>
          );
        })()}

        {/* === PHASE CHRONOMETER RING === */}
        <circle cx={CX} cy={CY} r={PHASE_RING_OUTER_R} fill="none"
          stroke="#8B7355" strokeWidth="0.8" strokeOpacity="0.35" />
        <circle cx={CX} cy={CY} r={PHASE_RING_INNER_R} fill="none"
          stroke="#8B7355" strokeWidth="0.6" strokeOpacity="0.25" />

        <circle cx={CX} cy={CY} r={PHASE_RING_OUTER_R - 0.5} fill="#0e0e0e" stroke="none" />
        <circle cx={CX} cy={CY} r={PHASE_RING_INNER_R + 0.5} fill="#0a0a0a" stroke="none" />

        {/* === ROTATING PHASE WHEEL GROUP === */}
        <g ref={wheelGroup1Ref} style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${wheelRotationDeg}deg)`, willChange: "transform" }}>

        {/* Fine tick marks */}
        {Array.from({ length: 63 }, (_, i) => {
          const a = (i / 63) * 2 * Math.PI - Math.PI / 2;
          const major = i % 3 === 0;
          return (
            <line key={`ptk${i}`}
              x1={CX + PHASE_RING_OUTER_R * Math.cos(a)}
              y1={CY + PHASE_RING_OUTER_R * Math.sin(a)}
              x2={CX + (PHASE_RING_OUTER_R - (major ? 6 : 3)) * Math.cos(a)}
              y2={CY + (PHASE_RING_OUTER_R - (major ? 6 : 3)) * Math.sin(a)}
              stroke="#8B7355" strokeWidth={major ? 0.4 : 0.2}
              strokeOpacity={major ? 0.25 : 0.1} />
          );
        })}

        {/* Phase segments */}
        {Array.from({ length: TOTAL }, (_, i) => {
          const a1 = getPhaseAngle(i);
          const a2 = getPhaseAngle(i + 1);
          const midA = (a1 + a2) / 2;
          const num = i + 1;
          const state = getState(num);
          const isActive = state === "processing" || state === "retry";
          const isRetry = state === "retry";
          const isComplete = state === "complete";
          const isError = state === "hardlock";
          const isSkipped = state === "skipped";
          const isIgniting = ignitingIdx === i;
          const isHandoffBurst = handoffBurstIdx === i;

          const handNearThisPhase = (() => {
            let rotatedMid = ((midA + wheelRotation + Math.PI / 2) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
            let diff = rotatedMid;
            if (diff > Math.PI) diff = 2 * Math.PI - diff;
            return diff < (Math.PI / TOTAL) * 1.2;
          })();

          const gap = 0.005;
          const sa1 = a1 + gap, sa2 = a2 - gap;
          const oR = PHASE_RING_OUTER_R - 1, iR = PHASE_RING_INNER_R + 1;

          let segColor = "transparent", segOp = 0;
          if (isActive) { segColor = "#FFBF00"; segOp = 0.15; }
          if (isRetry) { segColor = "#F97316"; segOp = 0.12; }
          if (isComplete) { segColor = "#B8860B"; segOp = 0.05; }
          if (isError) { segColor = "#8B0000"; segOp = 0.14; }
          if (isIgniting) { segColor = "#FFBF00"; segOp = 0.22; }
          if (handNearThisPhase && runState === "running" && !isActive && !isComplete && !isError) {
            segColor = "#FFBF00"; segOp = 0.04;
          }

          const segPath = `M ${CX + oR * Math.cos(sa1)} ${CY + oR * Math.sin(sa1)} A ${oR} ${oR} 0 0 1 ${CX + oR * Math.cos(sa2)} ${CY + oR * Math.sin(sa2)} L ${CX + iR * Math.cos(sa2)} ${CY + iR * Math.sin(sa2)} A ${iR} ${iR} 0 0 0 ${CX + iR * Math.cos(sa1)} ${CY + iR * Math.sin(sa1)} Z`;

          let etchColor = "#8B7355", etchOp = 0.35, etchW = 0.6;
          if (isActive) { etchColor = "#FFBF00"; etchOp = 0.8; etchW = 1.2; }
          if (isComplete) { etchColor = "#B8860B"; etchOp = 0.55; etchW = 0.8; }
          if (isError) { etchColor = "#8B0000"; etchOp = 0.7; etchW = 1.0; }

          const nearActive = activePhaseNum !== null &&
            (Math.abs(num - activePhaseNum) <= 1 || (activePhaseNum === 1 && num === 21) || (activePhaseNum === 21 && num === 1));
          if (nearActive && !isActive) { etchColor = "#FFBF00"; etchOp = 0.25; }

          const labelR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 + 6;
          const lx = CX + labelR * Math.cos(midA), ly = CY + labelR * Math.sin(midA);
          const deg = (midA * 180) / Math.PI;
          const flip = deg > 90 || deg < -90;
          const textRot = flip ? deg + 180 : deg;

          const subR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 - 8;
          const sx = CX + subR * Math.cos(midA), sy = CY + subR * Math.sin(midA);

          const indR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 - 20;
          const ix = CX + indR * Math.cos(midA), iy = CY + indR * Math.sin(midA);

          const arcMidR = (oR + iR) / 2;

          return (
            <g key={`ph${num}`}>
              {segOp > 0 && (
                <path d={segPath} fill={segColor} fillOpacity={segOp}
                  filter={isActive || isIgniting ? "url(#amberGlow)" : isError ? "url(#crimsonBleed)" : undefined}
                  className={isActive ? "cog-active-segment" : ""} />
              )}

              {isComplete && (
                <path d={segPath} fill="url(#sealedHatch)" className="cog-sealed-segment" />
              )}

              {isActive && (
                <>
                  <path
                    d={`M ${CX + oR * Math.cos(sa1)} ${CY + oR * Math.sin(sa1)} A ${oR} ${oR} 0 0 1 ${CX + oR * Math.cos(sa2)} ${CY + oR * Math.sin(sa2)}`}
                    fill="none" stroke="#FFBF00"
                    filter="url(#deepAmberGlow)" className="cog-active-arc" />
                  <path
                    d={`M ${CX + iR * Math.cos(sa1)} ${CY + iR * Math.sin(sa1)} A ${iR} ${iR} 0 0 1 ${CX + iR * Math.cos(sa2)} ${CY + iR * Math.sin(sa2)}`}
                    fill="none" stroke="#FFBF00" strokeWidth="1.5" strokeOpacity="0.1"
                    filter="url(#subtleGlow)" className="cog-active-arc-inner" />
                </>
              )}

              {isError && hardlockSeize && (
                <>
                  <path
                    d={`M ${CX + oR * Math.cos(sa1)} ${CY + oR * Math.sin(sa1)} A ${oR} ${oR} 0 0 1 ${CX + oR * Math.cos(sa2)} ${CY + oR * Math.sin(sa2)}`}
                    fill="none" stroke="#8B0000" strokeWidth="3" strokeOpacity="0.6"
                    filter="url(#intenseCrimson)" />
                  <line
                    x1={CX + oR * Math.cos(midA - 0.04)} y1={CY + oR * Math.sin(midA - 0.04)}
                    x2={CX + iR * Math.cos(midA + 0.02)} y2={CY + iR * Math.sin(midA + 0.02)}
                    stroke="#FF2020" strokeWidth="0.8"
                    className="cog-fracture-line" />
                  <line
                    x1={CX + (arcMidR + 8) * Math.cos(midA + 0.03)} y1={CY + (arcMidR + 8) * Math.sin(midA + 0.03)}
                    x2={CX + (arcMidR - 12) * Math.cos(midA - 0.01)} y2={CY + (arcMidR - 12) * Math.sin(midA - 0.01)}
                    stroke="#FF2020" strokeWidth="0.5" strokeOpacity="0.4"
                    className="cog-fracture-line" style={{ animationDelay: "0.15s" }} />
                </>
              )}

              {isHandoffBurst && (
                <circle cx={CX + arcMidR * Math.cos(midA)} cy={CY + arcMidR * Math.sin(midA)}
                  r="4" fill="none" stroke="#FFBF00"
                  className="cog-handoff-ripple" />
              )}

              <line
                x1={CX + PHASE_RING_OUTER_R * Math.cos(a1)} y1={CY + PHASE_RING_OUTER_R * Math.sin(a1)}
                x2={CX + PHASE_RING_INNER_R * Math.cos(a1)} y2={CY + PHASE_RING_INNER_R * Math.sin(a1)}
                stroke={etchColor} strokeOpacity={etchOp} strokeWidth={etchW}
                filter={isActive ? "url(#subtleGlow)" : undefined} />

              <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle"
                fontSize={isActive ? "8" : "6.5"} fontFamily="'Orbitron', monospace"
                fontWeight={isActive ? "700" : isComplete ? "600" : "500"}
                fill={isActive ? "#FFBF00" : isComplete ? "#D4A844" : isError ? "#CC2020" : isSkipped ? "#3d3d3d" : "#9B8B6B"}
                fillOpacity={isActive ? 1.0 : isComplete ? 0.85 : isSkipped ? 0.25 : 0.6}
                letterSpacing="0.3"
                transform={`rotate(${textRot}, ${lx}, ${ly})`}
                filter={isActive ? "url(#amberGlow)" : undefined}
                style={isActive ? { paintOrder: "stroke", stroke: "rgba(0,0,0,0.5)", strokeWidth: 2 } : isComplete ? { paintOrder: "stroke", stroke: "rgba(0,0,0,0.3)", strokeWidth: 1.5 } : undefined}>
                {ROMAN[num]}
              </text>

              {(() => {
                const showName = isActive || (activePhaseNum !== null && Math.abs(num - activePhaseNum) <= 2)
                  || (activePhaseNum === 1 && num >= 20) || (activePhaseNum === 21 && num <= 2)
                  || (activePhaseNum === 2 && num === 21) || (activePhaseNum === 20 && num === 1);
                return showName ? (
                  <text x={sx} y={sy} textAnchor="middle" dominantBaseline="middle"
                    fontSize="3.2" fontFamily="'JetBrains Mono', monospace"
                    fontWeight={isActive ? "700" : isComplete ? "500" : "400"}
                    fill={isActive ? "#FFBF00" : isComplete ? "#C4983A" : "#7B6B55"}
                    fillOpacity={isActive ? 0.8 : isComplete ? 0.55 : 0.3}
                    letterSpacing="0.2"
                    transform={`rotate(${textRot}, ${sx}, ${sy})`}
                    style={isActive ? { paintOrder: "stroke", stroke: "rgba(0,0,0,0.4)", strokeWidth: 1 } : undefined}>
                    {PHASE_LABELS[num]}
                  </text>
                ) : null;
              })()}

              {isComplete && (
                <DiamondIndicator cx={ix} cy={iy} size={3.5}
                  fill="#B8860B" fillOpacity={0.65}
                  stroke="#D4A844" strokeOpacity="0.4" strokeWidth="0.5" />
              )}
              {isActive && (
                <>
                  <DiamondIndicator cx={ix} cy={iy} size={5.5}
                    fill="#FFBF00" fillOpacity={0.85}
                    filter="url(#deepAmberGlow)" className="cog-active-indicator" />
                  <DiamondIndicator cx={ix} cy={iy} size={2.5}
                    fill="#fff" fillOpacity={0.95} />
                </>
              )}
              {isError && (
                <DiamondIndicator cx={ix} cy={iy} size={5}
                  fill="#8B0000" fillOpacity={0.8}
                  filter="url(#intenseCrimson)" />
              )}
              {isIgniting && (
                <DiamondIndicator cx={ix} cy={iy} size={8}
                  fill="#FFBF00" fillOpacity={0.5}
                  filter="url(#deepAmberGlow)" className="cog-ignite-flash" />
              )}
            </g>
          );
        })}

        {/* Active radial ticks */}
        {activePhaseNum !== null && activeRadialTicks && (() => {
          const midAngle = getPhaseMidAngle(activePhaseNum);
          return Array.from({ length: 5 }, (_, i) => {
            const spread = ((i - 2) / 4) * 0.06;
            const a = midAngle + spread;
            const r1 = PHASE_RING_OUTER_R + 2;
            const r2 = PHASE_RING_OUTER_R + 8 + i * 2;
            return (
              <line key={`rt${i}`}
                x1={CX + r1 * Math.cos(a)} y1={CY + r1 * Math.sin(a)}
                x2={CX + r2 * Math.cos(a)} y2={CY + r2 * Math.sin(a)}
                stroke="#FFBF00" strokeOpacity={0.4 - i * 0.06} strokeWidth="0.6"
                className="cog-radial-tick"
                style={{ animationDelay: `${i * 40}ms` }} />
            );
          });
        })()}

        </g>
        {/* === END ROTATING PHASE WHEEL GROUP === */}

        {/* Progress arc */}
        {completedCount > 0 && (() => {
          const r = PHASE_RING_OUTER_R + 3;
          const startA = -Math.PI / 2;
          const endA = startA + (completedCount / TOTAL) * 2 * Math.PI;
          const large = completedCount / TOTAL > 0.5 ? 1 : 0;
          return (
            <path
              d={`M ${CX + r * Math.cos(startA)} ${CY + r * Math.sin(startA)} A ${r} ${r} 0 ${large} 1 ${CX + r * Math.cos(endA)} ${CY + r * Math.sin(endA)}`}
              fill="none"
              stroke={runState === "completed" ? "#B8860B" : "#FFBF00"}
              strokeOpacity={runState === "completed" ? 0.45 : 0.3}
              strokeWidth="2" strokeLinecap="round" filter="url(#subtleGlow)" />
          );
        })()}

        {/* === FIXED ARROW INDICATOR (12 o'clock) === */}
        {showHand && (
          <g filter="url(#handGlow)">
            <line x1={handBaseX} y1={handBaseY} x2={handTipX} y2={handTipY}
              stroke={runState === "running" ? "#FFBF00" : runState === "completed" ? "#B8860B" : "#8B7355"}
              strokeWidth="1.5"
              strokeOpacity={runState === "running" ? 0.75 : runState === "completed" ? 0.5 : 0.2}
              strokeLinecap="round" />

            <polygon
              points={`${arrowTipX},${arrowTipY} ${arrowLeftX},${arrowLeftY} ${arrowRightX},${arrowRightY}`}
              fill={runState === "running" ? "#FFBF00" : runState === "completed" ? "#B8860B" : "#8B7355"}
              fillOpacity={runState === "running" ? 0.9 : runState === "completed" ? 0.5 : 0.2} />

            <circle cx={CX} cy={CY} r={handBaseR - 4}
              fill="none"
              stroke={runState === "running" ? "#FFBF00" : "#8B7355"}
              strokeWidth="0.8"
              strokeOpacity={runState === "running" ? 0.3 : 0.12} />
          </g>
        )}

        {/* === INNER CORE === */}
        <circle cx={CX} cy={CY} r={INNER_CORE_R} fill="url(#coreGrad)"
          stroke="#8B7355" strokeWidth="0.8" strokeOpacity="0.25" />

        {[86, 100, 114, 128].map(r => (
          <circle key={`cr${r}`} cx={CX} cy={CY} r={r}
            fill="none" stroke="#3d3d3d" strokeWidth="0.3" strokeOpacity="0.15" />
        ))}

        {Array.from({ length: 24 }, (_, i) => {
          const a = (i / 24) * 2 * Math.PI - Math.PI / 2;
          const r1 = INNER_IRIS_R + 3;
          const r2 = INNER_CORE_R - 4;
          return (
            <line key={`gr${i}`}
              x1={CX + r1 * Math.cos(a)} y1={CY + r1 * Math.sin(a)}
              x2={CX + r2 * Math.cos(a)} y2={CY + r2 * Math.sin(a)}
              stroke="#3d3d3d" strokeWidth={i % 4 === 0 ? 0.5 : 0.25}
              strokeOpacity={i % 4 === 0 ? 0.2 : 0.1} />
          );
        })}

        {/* Inner iris ring */}
        <circle cx={CX} cy={CY} r={INNER_IRIS_R}
          fill="none" stroke="#8B7355" strokeWidth="0.6" strokeOpacity="0.2" />

        {/* === OUTWARD PULSE GRADIENT === */}
        {(runState === "running" || runState === "completed") && pulseI > 0.1 && (() => {
          const isRunning = runState === "running";
          const intensity = isRunning ? pulseI * 0.4 : pulseI * 0.15;
          const pulseRadius = SIGIL_RADIUS + intensity * (OUTER_RING_R - SIGIL_RADIUS) * 0.6;
          return (
            <>
              <circle cx={CX} cy={CY} r={pulseRadius}
                fill="url(#pulseOutwardGrad)"
                opacity={intensity * (isRunning ? 0.12 : 0.05)} />
              <circle cx={CX} cy={CY} r={pulseRadius}
                fill="none" stroke="#FFBF00" strokeWidth={isRunning ? 0.8 : 0.3}
                strokeOpacity={intensity * (isRunning ? 0.04 : 0.015)}
                filter="url(#pulseRipple)" />
            </>
          );
        })()}

        {/* Energy ring */}
        <circle cx={CX} cy={CY} r={INNER_IRIS_R + 1}
          fill="none"
          stroke={runState === "running" ? "#FFBF00" : "#8B7355"}
          strokeWidth={runState === "running" ? 0.5 + pulseI * 0.15 : 0.3}
          strokeOpacity={runState === "running" ? 0.18 + pulseI * 0.06 : 0.08}
          strokeDasharray={runState === "running" ? "3 5" : "2 8"}
          className={torquePulse ? "cog-torque-pulse" : ""} />

        {/* === ROTATING GROUP 2 — elements that overlay the core but rotate with the wheel === */}
        <g ref={wheelGroup2Ref} style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${wheelRotationDeg}deg)`, willChange: "transform" }}>

        {/* Active phase connector */}
        {activePhaseNum !== null && (() => {
          const midA = getPhaseMidAngle(activePhaseNum);
          return (
            <line
              x1={CX + PHASE_RING_INNER_R * Math.cos(midA)} y1={CY + PHASE_RING_INNER_R * Math.sin(midA)}
              x2={CX + INNER_CORE_R * Math.cos(midA)} y2={CY + INNER_CORE_R * Math.sin(midA)}
              stroke="#FFBF00" strokeOpacity="0.2" strokeWidth="0.6"
              strokeDasharray="2 3" className="cog-active-link" />
          );
        })()}

        {/* Transfer particle */}
        {transferParticle && (
          <g>
            <circle cx={particleX} cy={particleY} r={10} fill="#FFBF00" fillOpacity="0.05" filter="url(#atmosphereBloom)" />
            <circle cx={particleX} cy={particleY} r={6} fill="#FFBF00" fillOpacity="0.12" />
            <circle cx={particleX} cy={particleY} r={3.5} fill="#FFBF00" fillOpacity="0.85"
              stroke="#fff" strokeOpacity="0.5" strokeWidth="0.6"
              filter="url(#deepAmberGlow)" />
            <circle cx={particleX} cy={particleY} r={1.5} fill="#fff" fillOpacity="0.9" />
          </g>
        )}

        {/* Completed phase arcs */}
        {phaseTimeline.filter(p => p.state === "complete").map(p => {
          const next = p.phaseNumber + 1;
          if (!phaseTimeline.find(e => e.phaseNumber === next)) return null;
          const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
          const a1 = getPhaseMidAngle(p.phaseNumber);
          const a2 = getPhaseMidAngle(next);
          return (
            <path key={`ca${p.phaseNumber}`}
              d={`M ${CX + midR * Math.cos(a1)} ${CY + midR * Math.sin(a1)} A ${midR} ${midR} 0 0 1 ${CX + midR * Math.cos(a2)} ${CY + midR * Math.sin(a2)}`}
              fill="none" stroke="#B8860B" strokeOpacity="0.2" strokeWidth="0.8" />
          );
        })}

        </g>
        {/* === END ROTATING GROUP 2 === */}

        {/* Phase counter — curved along top of sigil */}
        <text fontSize="7" fontFamily="'Orbitron', monospace"
          fill={runState === "running" ? "#FFBF00" : runState === "completed" ? "#B8860B" : "#8B7355"}
          fillOpacity={runState === "running" ? 0.7 : 0.45} letterSpacing="2.5"
          filter={runState === "running" ? "url(#subtleGlow)" : undefined}>
          <textPath href="#sigilArcTop" startOffset="50%" textAnchor="middle">
            STEP {completedCount} OF {TOTAL}
          </textPath>
        </text>

        {/* Status label — curved along bottom of sigil */}
        <text fontSize="7.5" fontFamily="'Orbitron', monospace"
          fill={statusColor} fillOpacity="0.85" letterSpacing="3"
          filter={runState === "running" ? "url(#subtleGlow)" : undefined}
          data-testid="engine-status">
          <textPath href="#sigilArcBottom" startOffset="50%" textAnchor="middle">
            {statusLabel}
          </textPath>
        </text>

        {/* Quadrant labels — positioned outside outermost ring */}
        {([
          { label: "SYMBOLIC", angle: -135, catIdx: 0 },
          { label: "STRUCTURAL", angle: -45, catIdx: 1 },
          { label: "IDENTITY", angle: 45, catIdx: 2 },
          { label: "AUDIT", angle: 135, catIdx: 3 },
        ]).map(({ label, angle, catIdx }) => {
          const rad = (angle - 90) * (Math.PI / 180);
          const labelR = 260;
          const x = CX + labelR * Math.cos(rad);
          const y = CY + labelR * Math.sin(rad);
          const cc = categoryCompletion[catIdx];
          const isActive = cc.active && runState === "running";
          return (
            <text key={label} x={x} y={y}
              textAnchor="middle" dominantBaseline="middle"
              fontSize="6.5" fontFamily="'Orbitron', monospace"
              fill={isActive ? "#FFBF00" : cc.ratio >= 1 ? "#B8860B" : "#8B7355"}
              fillOpacity={isActive ? 0.6 : cc.ratio >= 1 ? 0.45 : 0.25}
              letterSpacing="1.2"
              filter={isActive ? "url(#subtleGlow)" : undefined}
              data-testid={`quadrant-label-${label.toLowerCase()}`}>
              {label}
            </text>
          );
        })}
      </svg>

      {/* === WOLF SIGIL === */}
      <div className="relative z-10"
        style={{
          width: SIGIL_RADIUS * 2 * scale, height: SIGIL_RADIUS * 2 * scale,
          borderRadius: "50%", overflow: "hidden",
          border: sigilBorder, boxShadow: sigilGlow,
          transform: torquePulse ? "scale(0.97)" : "scale(1)",
          transition: "transform 0.15s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 1.5s ease-in-out, border-color 1.5s ease-in-out",
        }}
        data-testid="engine-sigil">
        <img src={wolfSigilPath} alt="Resonance Engine Core"
          style={{
            width: "100%", height: "100%", objectFit: "cover", objectPosition: "center 25%",
            ...sigilStyle, transition: "filter 0.8s ease",
          }} />
        <div style={{
          position: "absolute", inset: 0, borderRadius: "50%",
          background: runState === "running"
            ? `radial-gradient(circle at 50% 50%, rgba(255,191,0,0.04) 0%, transparent 45%, rgba(6,10,15,0.45) 100%)`
            : "radial-gradient(circle at 50% 50%, transparent 38%, rgba(6,10,15,0.65) 100%)",
          pointerEvents: "none",
        }} />
      </div>
    </div>
  );
}
