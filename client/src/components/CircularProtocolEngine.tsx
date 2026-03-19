import wolfSigilPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";

type RunState = "idle" | "running" | "completed" | "hardlocked" | "hardlocked_reviewable" | "knowledge_gap" | "error";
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

const DEFAULT_PHASE_LABELS: Record<number, string> = {
  1: "READ", 2: "STRUCTURE", 3: "VOICE", 4: "TONE",
  5: "DEEP SCAN", 6: "PATTERNS", 7: "PERSPECTIVE", 8: "PLATFORM",
  9: "FORECAST", 10: "VERIFY", 11: "AFFILIATE", 12: "BUNDLE",
  13: "MARKETING", 14: "PLACEHOLDER", 15: "SEO", 16: "SUPPRESS",
  17: "BEHAVIOR", 18: "VARIANTS", 19: "SENSITIVE", 20: "DISTRIBUTE",
  21: "FINAL", 22: "QUALITY", 23: "ASSEMBLE", 24: "BIND",
  25: "COLLAPSE", 26: "DELIVER", 27: "P-OBSERVE", 28: "P-SYMBOL",
  29: "P-EMOTION", 30: "P-TRAUMA", 31: "P-IDENTITY", 32: "P-RESON",
  33: "P-READY", 34: "P-UNPACK", 35: "P-SYNTH", 36: "P-PROFILE",
};

function toRoman(n: number): string {
  const vals = [1000,900,500,400,100,90,50,40,10,9,5,4,1];
  const syms = ["M","CM","D","CD","C","XC","L","XL","X","IX","V","IV","I"];
  let result = "";
  for (let i = 0; i < vals.length; i++) {
    while (n >= vals[i]) { result += syms[i]; n -= vals[i]; }
  }
  return result;
}

const CX = 240;
const CY = 240;
const SIGIL_RADIUS = 72;

const OUTER_RING_R = 282;

const PHASE_RING_OUTER_R = 202;
const PHASE_RING_INNER_R = 150;
const INNER_CORE_R = 144;
const INNER_IRIS_R = 100;

interface CategoryDef { name: string; phases: number[]; }

const PHASE_CATEGORY_MAP: Record<number, string> = {
  1: "READING", 2: "READING", 3: "READING", 4: "READING",
  5: "ANALYSIS", 6: "ANALYSIS", 7: "ANALYSIS", 8: "ANALYSIS", 9: "ANALYSIS", 10: "ANALYSIS",
  11: "STRUCTURE", 12: "STRUCTURE", 13: "STRUCTURE", 14: "STRUCTURE", 15: "STRUCTURE",
  16: "REVIEW", 17: "REVIEW", 18: "REVIEW", 19: "REVIEW", 20: "REVIEW",
  21: "QUALITY", 22: "QUALITY", 23: "QUALITY", 24: "QUALITY", 25: "QUALITY", 26: "QUALITY",
  27: "PSYCH", 28: "PSYCH", 29: "PSYCH", 30: "PSYCH", 31: "PSYCH", 32: "PSYCH",
  33: "PSYCH", 34: "PSYCH", 35: "PSYCH", 36: "PSYCH",
};

const CATEGORY_ORDER = ["READING", "ANALYSIS", "STRUCTURE", "REVIEW", "QUALITY", "PSYCH"];

function classifyPhase(phaseNum: number, label: string): string {
  if (PHASE_CATEGORY_MAP[phaseNum]) return PHASE_CATEGORY_MAP[phaseNum];
  if (label.startsWith("P-")) return "PSYCH";
  if (label.startsWith("READ") || label === "VOICE" || label === "TONE") return "READING";
  return "UNCATEGORIZED";
}

function buildDynamicCategories(activePhaseNums: number[], labels: Record<number, string>): CategoryDef[] {
  const buckets = new Map<string, number[]>();
  for (const num of activePhaseNums) {
    const label = labels[num] ?? `P${num}`;
    const cat = classifyPhase(num, label);
    if (!buckets.has(cat)) buckets.set(cat, []);
    buckets.get(cat)!.push(num);
  }
  const result: CategoryDef[] = [];
  for (const name of CATEGORY_ORDER) {
    const phases = buckets.get(name);
    if (phases && phases.length > 0) result.push({ name, phases });
  }
  const uncategorized = buckets.get("UNCATEGORIZED");
  if (uncategorized && uncategorized.length > 0) result.push({ name: "OTHER", phases: uncategorized });
  return result;
}

const CATEGORY_RING_COLORS = [
  { color: "#00e5ff", glow: "rgba(0,229,255,0.5)", dim: "rgba(0,229,255,0.15)" },
  { color: "#00b8d4", glow: "rgba(0,184,212,0.5)", dim: "rgba(0,184,212,0.15)" },
  { color: "#0097a7", glow: "rgba(0,151,167,0.5)", dim: "rgba(0,151,167,0.15)" },
  { color: "#4dd0e1", glow: "rgba(77,208,225,0.5)", dim: "rgba(77,208,225,0.15)" },
  { color: "#e11d48", glow: "rgba(225,29,72,0.5)", dim: "rgba(225,29,72,0.15)" },
  { color: "#a855f7", glow: "rgba(168,85,247,0.5)", dim: "rgba(168,85,247,0.15)" },
];

const VALIDATION_RING_COLOR = { color: "#f59e0b", glow: "rgba(245,158,11,0.5)" };

function getPhaseAngle(index: number, total: number): number {
  return (index / total) * 2 * Math.PI - Math.PI / 2;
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

function buildCategoryRings(categoryCount: number) {
  const RING_START_R = 212;
  const RING_THICKNESS = 28;
  const RING_GAP = 4;
  const rings = [];
  for (let i = 0; i < categoryCount; i++) {
    const innerR = RING_START_R + i * (RING_THICKNESS + RING_GAP);
    rings.push({
      innerR,
      outerR: innerR + RING_THICKNESS,
      midR: innerR + RING_THICKNESS / 2,
    });
  }
  return rings;
}

export default function CircularProtocolEngine({ phaseTimeline, runState, completedCount, size = 480 }: CircularProtocolEngineProps) {
  const scale = size / 480;

  const activePhaseNums = useMemo(() =>
    phaseTimeline.filter(p => p.state !== "skipped").map(p => p.phaseNumber),
    [phaseTimeline]
  );
  const TOTAL = activePhaseNums.length || 36;
  const PHASE_LABELS = useMemo(() => {
    const labels: Record<number, string> = {};
    activePhaseNums.forEach((num) => {
      labels[num] = DEFAULT_PHASE_LABELS[num] ?? `P${num}`;
    });
    return labels;
  }, [activePhaseNums]);
  const ROMAN = useMemo(() => {
    const map: Record<number, string> = {};
    activePhaseNums.forEach((num, i) => { map[num] = toRoman(i + 1); });
    return map;
  }, [activePhaseNums]);
  const PHASE_CATEGORIES = useMemo(() => buildDynamicCategories(activePhaseNums, PHASE_LABELS), [activePhaseNums, PHASE_LABELS]);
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
    const active = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    activePhaseNumRef.current = active ? active.phaseNumber : null;
  }, [phaseTimeline]);

  const [transitionBurst, setTransitionBurst] = useState(false);

  useEffect(() => {
    if (runState === "hardlocked" && prevRunStateRef.current !== "hardlocked") {
      setHardlockSeize(true);
    } else if (runState !== "hardlocked" && prevRunStateRef.current === "hardlocked") {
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
      : runState === "hardlocked" ? 0
      : 0.002;
    let prevTime: number | null = null;
    const animate = (now: number) => {
      if (prevTime === null) { prevTime = now; cogRafRef.current = requestAnimationFrame(animate); return; }
      const dtMs = now - prevTime;
      prevTime = now;
      const dt = dtMs / 1000;

      const easeFactor = runState === "hardlocked" ? 8 : 3;
      cogSpeedRef.current += (targetSpeed - cogSpeedRef.current) * Math.min(1, dt * easeFactor);
      const effectiveSpeed = retryStutter ? cogSpeedRef.current * 0.1 : cogSpeedRef.current;
      cogAngleRef.current += dt * effectiveSpeed * (180 / Math.PI);

      heartbeatRef.current = (heartbeatRef.current + dt * 0.01) % 1;

      const target = targetWheelRotation.current;
      const diff = target - wheelRotationRef.current;
      if (Math.abs(diff) >= 0.002) {
        wheelRotationRef.current += diff * Math.min(1, dt * 5);
      } else {
        wheelRotationRef.current = target;
      }
      const wDeg = wheelRotationRef.current * 180 / Math.PI;
      if (wheelGroup1Ref.current) wheelGroup1Ref.current.style.transform = `rotate(${wDeg}deg)`;
      if (wheelGroup2Ref.current) wheelGroup2Ref.current.style.transform = `rotate(${wDeg}deg)`;

      frameCountRef.current++;
      if (frameCountRef.current % 10 === 0) {
        setCogRotation(cogAngleRef.current);
        setHeartbeat(heartbeatRef.current);
        setWheelRotation(wheelRotationRef.current);
      }

      cogRafRef.current = requestAnimationFrame(animate);
    };
    cogRafRef.current = requestAnimationFrame(animate);
    return () => { if (cogRafRef.current) cancelAnimationFrame(cogRafRef.current); };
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
      return;
    }

    const active = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    if (active) {
      let target = -Math.PI / 2 - midAngle(active.phaseNumber);
      while (target > targetWheelRotation.current + Math.PI) target -= 2 * Math.PI;
      while (target < targetWheelRotation.current - Math.PI) target += 2 * Math.PI;
      if (target > targetWheelRotation.current + 0.01) target -= 2 * Math.PI;
      targetWheelRotation.current = target;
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
    setTransitionBurst(true);
    setSigilPulse(true);
    if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
    torqueTimerRef.current = setTimeout(() => setTorquePulse(false), 600);
    if (activeTickTimerRef.current) clearTimeout(activeTickTimerRef.current);
    activeTickTimerRef.current = setTimeout(() => setActiveRadialTicks(false), 800);
    if (transitionBurstTimerRef.current) clearTimeout(transitionBurstTimerRef.current);
    transitionBurstTimerRef.current = setTimeout(() => setTransitionBurst(false), 300);
    if (sigilPulseTimerRef.current) clearTimeout(sigilPulseTimerRef.current);
    sigilPulseTimerRef.current = setTimeout(() => setSigilPulse(false), 500);
  }, []);

  useEffect(() => {
    const active = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    const num = active ? active.phaseNumber : null;
    const isRetry = active?.state === "retry";
    const retryCount = active?.retries ?? 0;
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
      if (!transferParticle) {
        const completedIdx = phaseToIdx[newly[0]] ?? 0;
        const nextIdx = Math.min(completedIdx + 1, TOTAL - 1);
        setTransferParticle({ fromIdx: completedIdx, toIdx: nextIdx, startTime: performance.now() });
        setParticleProgress(0);
      }
      setHandoffBurstIdx(phaseToIdx[newly[0]] ?? 0);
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
    if (transitionBurstTimerRef.current) clearTimeout(transitionBurstTimerRef.current);
    if (sigilPulseTimerRef.current) clearTimeout(sigilPulseTimerRef.current);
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

  const categoryCompletion = useMemo(() => {
    return PHASE_CATEGORIES.map(cat => {
      const done = cat.phases.filter(p => getState(p) === "complete").length;
      const active = activePhaseNum !== null && cat.phases.includes(activePhaseNum);
      const hasRetry = cat.phases.some(p => getState(p) === "retry");
      const hasError = cat.phases.some(p => getState(p) === "hardlock");
      return { done, total: cat.phases.length, ratio: done / cat.phases.length, active, hasRetry, hasError };
    });
  }, [phaseStateMap, activePhaseNum, getState, PHASE_CATEGORIES]);

  const energyLevel = completedCount / TOTAL;

  const pulse = Math.sin(heartbeat * Math.PI * 2 * 1.8);
  const pulseI = Math.max(0, pulse);

  const statusLabel = runState === "idle" || runState === "error" ? "READY"
    : runState === "running" ? "ANALYZING"
    : runState === "completed" ? "APPROVED" : "NEEDS REVIEW";

  const statusColor = runState === "completed" ? "#00b8d4"
    : runState === "running" ? "#00e5ff"
    : runState === "hardlocked" ? "#8B0000" : "rgba(0,100,120,0.30)";

  const containerClass = runState === "idle" || runState === "error" ? "engine-idle-breathe"
    : runState === "hardlocked" ? "cog-hardlock-glow" : "";

  const sigilStyle: React.CSSProperties = runState === "running"
    ? { filter: `brightness(${sigilPulse ? 1.15 : 1.05}) saturate(1.2)` }
    : runState === "completed"
    ? { filter: "brightness(0.92) saturate(1.0) drop-shadow(0 0 10px rgba(0,184,212,0.4))" }
    : runState === "hardlocked"
    ? { filter: "brightness(0.4) saturate(0.15) drop-shadow(0 0 14px rgba(139,0,0,0.6))" }
    : { filter: "brightness(0.60) saturate(0.75)" };

  const eyePulseIntensity = runState === "running" ? pulseI * 0.15 : runState === "completed" ? pulseI * 0.08 : pulseI * 0.04;

  const sigilGlow = runState === "running"
    ? `0 0 ${32 + eyePulseIntensity * 8 + (sigilPulse ? 12 : 0)}px rgba(0,229,255,${0.30 + eyePulseIntensity * 0.08 + (sigilPulse ? 0.15 : 0)}), 0 0 ${16 + eyePulseIntensity * 4}px rgba(0,229,255,${0.18 + eyePulseIntensity * 0.05}), inset 0 0 20px rgba(0,0,0,0.5)`
    : runState === "completed"
    ? `0 0 ${20 + eyePulseIntensity * 4}px rgba(0,184,212,${0.30 + eyePulseIntensity * 0.05}), inset 0 0 16px rgba(0,0,0,0.5)`
    : runState === "hardlocked"
    ? "0 0 24px rgba(139,0,0,0.50), inset 0 0 16px rgba(0,0,0,0.6)"
    : `0 0 ${10 + eyePulseIntensity * 3}px rgba(0,100,120,${0.05 + eyePulseIntensity * 0.02}), inset 0 0 24px rgba(0,0,0,0.75)`;

  const sigilBorder = runState === "running"
    ? `1.5px solid rgba(0,229,255,${0.55 + eyePulseIntensity * 0.1})`
    : runState === "completed"
    ? "1.5px solid rgba(0,184,212,0.45)"
    : runState === "hardlocked"
    ? "1.5px solid rgba(139,0,0,0.55)"
    : "1.5px solid rgba(0,100,120,0.18)";

  let particleX = 0, particleY = 0;
  if (transferParticle) {
    const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
    const a1 = getPhaseAngle(transferParticle.fromIdx, TOTAL);
    let a2 = getPhaseAngle(transferParticle.toIdx, TOTAL);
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

  const wheelRotationDeg = wheelRotation * 180 / Math.PI;

  const particleCount = Math.floor(3 + energyLevel * 9);
  const dataFlowParticles = useMemo(() => {
    const particles = [];
    for (let i = 0; i < 12; i++) {
      particles.push({
        baseAngle: (i / 12) * 360,
        speed: 0.02 + (i % 3) * 0.008,
        radius: PHASE_RING_OUTER_R + 4 + (i % 4) * 3,
        size: 1.2 + (i % 3) * 0.4,
      });
    }
    return particles;
  }, []);

  const viewBoxPadding = Math.max(55, (outerMostR - 240) + 30);
  const viewBoxSize = 480 + viewBoxPadding * 2;

  return (
    <div
      className={`relative flex items-center justify-center select-none ${containerClass}`}
      style={{ width: size, height: size, overflow: "visible" }}
      data-testid="protocol-engine"
    >
      <svg width={size} height={size} viewBox={`${-viewBoxPadding} ${-viewBoxPadding} ${viewBoxSize} ${viewBoxSize}`} xmlns="http://www.w3.org/2000/svg"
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
            <line x1="0" y1="0" x2="0" y2="4" stroke="#00b8d4" strokeWidth="0.3" strokeOpacity="0.12" />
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
          <filter id="validationGlow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="desyncFlicker" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2" result="b" />
            <feTurbulence type="turbulence" baseFrequency="0.05" numOctaves="2" result="turb" />
            <feDisplacementMap in="SourceGraphic" in2="turb" scale="3" />
          </filter>
          <radialGradient id="pulseOutwardGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#00e5ff" stopOpacity="1" />
            <stop offset="30%" stopColor="#00e5ff" stopOpacity="0.5" />
            <stop offset="70%" stopColor="#00b8d4" stopOpacity="0.15" />
            <stop offset="100%" stopColor="#0097a7" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="atmosphereGlow" cx="42%" cy="38%" r="55%">
            <stop offset="0%" stopColor={runState === "running" ? "#00e5ff" : "#8B7355"} stopOpacity={runState === "running" ? 0.08 : 0.03} />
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
        <circle cx={CX} cy={CY} r={outerMostR + 15} fill="url(#atmosphereGlow)" />
        <ellipse cx={CX - 50} cy={CY - 60} rx={130} ry={110}
          fill={runState === "running" ? "#00e5ff" : "#8B7355"}
          fillOpacity={runState === "running" ? 0.012 : 0.005}
          filter="url(#atmosphereBloom)" />

        {/* === DYNAMIC CATEGORY RINGS — segmented like phase ring === */}
        {PHASE_CATEGORIES.map((cat, catIdx) => {
          if (catIdx >= categoryRingLayout.length) return null;
          const ring = categoryRingLayout[catIdx];
          const catColor = CATEGORY_RING_COLORS[catIdx % CATEGORY_RING_COLORS.length];
          const cc = categoryCompletion[catIdx];
          const phases = cat.phases;
          const segmentAngle = (2 * Math.PI) / phases.length;
          const segGap = 0.04;

          return (
            <g key={`catring-${catIdx}`}>
              <circle cx={CX} cy={CY} r={ring.outerR}
                fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={0.5} />
              <circle cx={CX} cy={CY} r={ring.innerR}
                fill="none" stroke="rgba(0,0,0,0.4)" strokeWidth={0.5} />

              <circle cx={CX} cy={CY} r={ring.midR}
                fill="none" stroke={catColor.color}
                strokeWidth={ring.outerR - ring.innerR}
                strokeOpacity={0.03} />

              {phases.map((phaseNum, pi) => {
                const sa1 = -Math.PI / 2 + pi * segmentAngle + segGap;
                const sa2 = -Math.PI / 2 + (pi + 1) * segmentAngle - segGap;
                const arcSpan = sa2 - sa1;
                const largeArc = arcSpan > Math.PI ? 1 : 0;

                const oR = ring.outerR - 1;
                const iR = ring.innerR + 1;

                const segPath = `M ${CX + oR * Math.cos(sa1)} ${CY + oR * Math.sin(sa1)} A ${oR} ${oR} 0 ${largeArc} 1 ${CX + oR * Math.cos(sa2)} ${CY + oR * Math.sin(sa2)} L ${CX + iR * Math.cos(sa2)} ${CY + iR * Math.sin(sa2)} A ${iR} ${iR} 0 ${largeArc} 0 ${CX + iR * Math.cos(sa1)} ${CY + iR * Math.sin(sa1)} Z`;

                const state = getState(phaseNum);
                const isComplete = state === "complete";
                const isProcessing = state === "processing" || state === "retry";
                const isRetry = state === "retry";
                const isError = state === "hardlock";

                let fillColor = catColor.color;
                let fillOp = 0.04;
                if (isComplete) { fillOp = 0.55 + energyLevel * 0.2; }
                else if (isProcessing) { fillOp = 0.35 + energyLevel * 0.15; }
                else if (isRetry) { fillColor = VALIDATION_RING_COLOR.color; fillOp = 0.4; }
                else if (isError) { fillColor = "#8B0000"; fillOp = 0.45; }

                const midA = (sa1 + sa2) / 2;
                const labelR = ring.midR;
                const lx = CX + labelR * Math.cos(midA);
                const ly = CY + labelR * Math.sin(midA);
                const deg = (midA * 180) / Math.PI;
                const flip = deg > 90 || deg < -90;
                const textRot = flip ? deg + 180 : deg;

                const phaseName = PHASE_LABELS[phaseNum] ?? `P${phaseNum}`;
                const arcLength = arcSpan * ring.midR;
                const maxFontSize = Math.min(8, arcLength / (phaseName.length * 0.65));
                const fontSize = Math.max(3.5, Math.min(maxFontSize, 7));

                const romanR = ring.midR - 9;
                const rx = CX + romanR * Math.cos(midA);
                const ry = CY + romanR * Math.sin(midA);

                return (
                  <g key={`catseg-${catIdx}-${pi}`}>
                    <path d={segPath}
                      fill={fillColor} fillOpacity={fillOp}
                      stroke={isProcessing ? catColor.color : "rgba(255,255,255,0.06)"}
                      strokeWidth={isProcessing ? 1.5 : 0.3}
                      strokeOpacity={isProcessing ? 0.8 : 1}
                      className={isProcessing ? "cog-active-segment" : isComplete ? "analysis-ring-locked" : ""}
                      style={isProcessing ? { filter: `drop-shadow(0 0 6px ${catColor.glow})` } : isError ? { filter: "drop-shadow(0 0 4px rgba(139,0,0,0.4))" } : undefined} />

                    {isComplete && (
                      <path d={segPath} fill="url(#sealedHatch)" fillOpacity={0.3} />
                    )}

                    <text x={lx} y={ly}
                      textAnchor="middle" dominantBaseline="middle"
                      fontSize={fontSize}
                      fontFamily="'JetBrains Mono', monospace"
                      fontWeight={isProcessing ? "700" : isComplete ? "600" : "500"}
                      fill={isProcessing ? "#fff" : isComplete ? catColor.color : isError ? "#CC2020" : catColor.color}
                      fillOpacity={isProcessing ? 0.95 : isComplete ? 0.8 : 0.4}
                      letterSpacing="0.3"
                      transform={`rotate(${textRot}, ${lx}, ${ly})`}
                      style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,0.7)", strokeWidth: 1.5 }}>
                      {phaseName}
                    </text>

                    <text x={rx} y={ry}
                      textAnchor="middle" dominantBaseline="middle"
                      fontSize={Math.max(2.5, fontSize * 0.5)}
                      fontFamily="'Orbitron', monospace"
                      fontWeight="400"
                      fill={isProcessing ? "#00e5ff" : isComplete ? catColor.color : "#6a8a9a"}
                      fillOpacity={isProcessing ? 0.7 : isComplete ? 0.5 : 0.25}
                      letterSpacing="0.3"
                      transform={`rotate(${textRot}, ${rx}, ${ry})`}
                      style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,0.6)", strokeWidth: 1 }}>
                      {ROMAN[phaseNum]}
                    </text>

                    {isComplete && (
                      <DiamondIndicator
                        cx={CX + (ring.innerR + 4) * Math.cos(midA)}
                        cy={CY + (ring.innerR + 4) * Math.sin(midA)}
                        size={2.5} fill={catColor.color} fillOpacity={0.5}
                        stroke={catColor.color} strokeOpacity="0.3" strokeWidth="0.3" />
                    )}

                    {isProcessing && (
                      <DiamondIndicator
                        cx={CX + (ring.innerR + 4) * Math.cos(midA)}
                        cy={CY + (ring.innerR + 4) * Math.sin(midA)}
                        size={3.5} fill="#00e5ff" fillOpacity={0.85}
                        filter="url(#amberGlow)" className="cog-active-indicator" />
                    )}

                    {isError && (
                      <DiamondIndicator
                        cx={CX + (ring.innerR + 4) * Math.cos(midA)}
                        cy={CY + (ring.innerR + 4) * Math.sin(midA)}
                        size={3} fill="#8B0000" fillOpacity={0.7}
                        filter="url(#intenseCrimson)" />
                    )}
                  </g>
                );
              })}

              {/* Category name label */}
              {(() => {
                const labelAngle = -Math.PI / 2 - 0.15;
                const labelDist = ring.outerR + 2;
                const lx = CX + labelDist * Math.cos(labelAngle);
                const ly = CY + labelDist * Math.sin(labelAngle);
                const degR = (labelAngle * 180) / Math.PI;
                const flipR = degR > 90 || degR < -90;
                const rotR = flipR ? degR + 180 : degR;
                const isActive = cc?.active && runState === "running";
                return (
                  <text x={lx} y={ly}
                    textAnchor="start" dominantBaseline="middle"
                    fontSize="5" fontFamily="'Orbitron', monospace"
                    fontWeight="700"
                    fill={isActive ? catColor.color : cc?.ratio >= 1 ? catColor.color : "#7a8a9a"}
                    fillOpacity={isActive ? 0.9 : cc?.ratio >= 1 ? 0.7 : 0.4}
                    letterSpacing="1.5"
                    transform={`rotate(${rotR}, ${lx}, ${ly})`}
                    filter={isActive ? "url(#subtleGlow)" : undefined}
                    style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,0.7)", strokeWidth: 2 }}
                    data-testid={`category-ring-label-${cat.name.toLowerCase()}`}>
                    {cat.name} {cc ? `${cc.done}/${cc.total}` : ""}
                  </text>
                );
              })()}

              {/* Category completion arc */}
              {cc && cc.done > 0 && (() => {
                const arcR = ring.outerR + 1;
                const startA = -Math.PI / 2;
                const endA = startA + cc.ratio * 2 * Math.PI;
                const large = cc.ratio > 0.5 ? 1 : 0;
                return (
                  <path
                    d={`M ${CX + arcR * Math.cos(startA)} ${CY + arcR * Math.sin(startA)} A ${arcR} ${arcR} 0 ${large} 1 ${CX + arcR * Math.cos(endA)} ${CY + arcR * Math.sin(endA)}`}
                    fill="none" stroke={catColor.color}
                    strokeOpacity={cc.ratio >= 1 ? 0.6 : 0.35}
                    strokeWidth="1.5" strokeLinecap="round"
                    filter="url(#subtleGlow)" />
                );
              })()}
            </g>
          );
        })}

        {/* === VALIDATION RING — counter-rotating, activates during retries === */}
        {validationIntensity > 0 && (() => {
          const valR = PHASE_RING_OUTER_R + 6;
          const segments = 24;
          const segAngle = (2 * Math.PI) / segments;
          const rotation = (-cogRotation * 0.2) % 360;
          return (
            <g style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${rotation}deg)` }}>
              {Array.from({ length: segments }, (_, i) => {
                const a1 = -Math.PI / 2 + i * segAngle + 0.02;
                const a2 = -Math.PI / 2 + (i + 1) * segAngle - 0.02;
                const active = i % 3 === 0;
                return (
                  <path key={`val-${i}`}
                    d={`M ${CX + valR * Math.cos(a1)} ${CY + valR * Math.sin(a1)} A ${valR} ${valR} 0 0 1 ${CX + valR * Math.cos(a2)} ${CY + valR * Math.sin(a2)}`}
                    fill="none"
                    stroke={VALIDATION_RING_COLOR.color}
                    strokeWidth={active ? 2.5 : 1}
                    strokeOpacity={active ? validationIntensity * 0.7 : validationIntensity * 0.25}
                    className={active ? "validation-ring-pulse" : ""}
                    filter={active ? "url(#validationGlow)" : undefined} />
                );
              })}
            </g>
          );
        })()}

        {/* === DATA FLOW PARTICLES === */}
        {runState === "running" && energyLevel > 0.05 && (
          <g>
            {dataFlowParticles.slice(0, particleCount).map((p, i) => {
              const speedScale = 0.3 + energyLevel * 0.7;
              const driftAngle = p.baseAngle + cogRotation * p.speed * 50 * speedScale;
              const a = (driftAngle - 90) * Math.PI / 180;
              const px = CX + p.radius * Math.cos(a);
              const py = CY + p.radius * Math.sin(a);
              return (
                <circle key={`dfp-${i}`} cx={px} cy={py} r={p.size}
                  fill="#00e5ff" fillOpacity={0.15 + energyLevel * 0.25}
                  filter="url(#subtleGlow)" />
              );
            })}
          </g>
        )}

        {/* === OUTER RING === */}
        <circle cx={CX} cy={CY} r={OUTER_RING_R} fill="none"
          stroke="#8B7355" strokeWidth="0.6" strokeOpacity="0.25" />
        <circle cx={CX} cy={CY} r={OUTER_RING_R - 4} fill="none"
          stroke="#6B5B45" strokeWidth="0.3" strokeOpacity="0.12" />

        {/* Outer static tick marks — non-rotating reference marks */}
        {Array.from({ length: 4 }, (_, i) => {
          const a = (i / 4) * 2 * Math.PI - Math.PI / 2;
          return (
            <line key={`ot${i}`}
              x1={CX + OUTER_RING_R * Math.cos(a)} y1={CY + OUTER_RING_R * Math.sin(a)}
              x2={CX + (OUTER_RING_R - 6) * Math.cos(a)} y2={CY + (OUTER_RING_R - 6) * Math.sin(a)}
              stroke="#8B7355" strokeWidth={0.6} strokeOpacity={0.3} />
          );
        })}

        {/* Transition ring — only visible during phase transitions or retries */}
        {(transitionBurst || retryStutter || hardlockSeize) && (() => {
          const trR = OUTER_RING_R + 3;
          const segments = 8;
          const segAngle = (2 * Math.PI) / segments;
          return (
            <g className={hardlockSeize ? "cog-seized engine-desync-flicker" : retryStutter ? "cog-retry-stutter" : ""}
              style={{ transformOrigin: `${CX}px ${CY}px` }}>
              {Array.from({ length: segments }, (_, i) => {
                const a1 = -Math.PI / 2 + i * segAngle + 0.03;
                const a2 = -Math.PI / 2 + (i + 1) * segAngle - 0.03;
                const active = transitionBurst || (retryStutter && i % 2 === 0);
                return (
                  <path key={`tr${i}`}
                    d={`M ${CX + trR * Math.cos(a1)} ${CY + trR * Math.sin(a1)} A ${trR} ${trR} 0 0 1 ${CX + trR * Math.cos(a2)} ${CY + trR * Math.sin(a2)}`}
                    fill="none"
                    stroke={hardlockSeize ? "#8B0000" : retryStutter ? VALIDATION_RING_COLOR : "#00e5ff"}
                    strokeWidth={active ? 2 : 1}
                    strokeOpacity={active ? 0.6 : 0.2}
                    filter={active ? "url(#subtleGlow)" : undefined} />
                );
              })}
            </g>
          );
        })()}

        {/* === OUTER SMOKE EFFECT === */}
        {(runState === "running" || runState === "completed") && (() => {
          const isRunning = runState === "running";
          const smokeOpacity = isRunning ? 0.05 : 0.02;
          const smokeR = outerMostR + 8;
          return (
            <g>
              <circle cx={CX} cy={CY} r={smokeR}
                fill="none" stroke="#00e5ff" strokeWidth="6"
                strokeOpacity={smokeOpacity}
                filter="url(#smokeBlur)" />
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
          const a1 = getPhaseAngle(i, TOTAL);
          const a2 = getPhaseAngle(i + 1, TOTAL);
          const midA = (a1 + a2) / 2;
          const num = activePhaseNums[i] ?? (i + 1);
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
          if (isActive) { segColor = "#00e5ff"; segOp = 0.15; }
          if (isRetry) { segColor = "#F97316"; segOp = 0.12; }
          if (isComplete) { segColor = "#00b8d4"; segOp = 0.05; }
          if (isError) { segColor = "#8B0000"; segOp = 0.14; }
          if (isIgniting) { segColor = "#00e5ff"; segOp = 0.22; }
          if (handNearThisPhase && runState === "running" && !isActive && !isComplete && !isError) {
            segColor = "#00e5ff"; segOp = 0.04;
          }

          const segPath = `M ${CX + oR * Math.cos(sa1)} ${CY + oR * Math.sin(sa1)} A ${oR} ${oR} 0 0 1 ${CX + oR * Math.cos(sa2)} ${CY + oR * Math.sin(sa2)} L ${CX + iR * Math.cos(sa2)} ${CY + iR * Math.sin(sa2)} A ${iR} ${iR} 0 0 0 ${CX + iR * Math.cos(sa1)} ${CY + iR * Math.sin(sa1)} Z`;

          const phaseName = PHASE_LABELS[num] ?? `P${num}`;
          const arcLength = (a2 - a1) * ((oR + iR) / 2);
          const maxLabelFont = Math.min(9, arcLength / (phaseName.length * 0.6));
          const labelFont = Math.max(4, Math.min(maxLabelFont, isActive ? 8 : 7));

          const labelR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 + 4;
          const lx = CX + labelR * Math.cos(midA), ly = CY + labelR * Math.sin(midA);
          const deg = (midA * 180) / Math.PI;
          const flip = deg > 90 || deg < -90;
          const textRot = flip ? deg + 180 : deg;

          const subR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 - 10;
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
                    fill="none" stroke="#00e5ff"
                    filter="url(#deepAmberGlow)" className="cog-active-arc" />
                  <path
                    d={`M ${CX + iR * Math.cos(sa1)} ${CY + iR * Math.sin(sa1)} A ${iR} ${iR} 0 0 1 ${CX + iR * Math.cos(sa2)} ${CY + iR * Math.sin(sa2)}`}
                    fill="none" stroke="#00e5ff" strokeWidth="1.5" strokeOpacity="0.1"
                    filter="url(#subtleGlow)" className="cog-active-arc-inner" />
                </>
              )}

              {isError && hardlockSeize && (
                <>
                  <path
                    d={`M ${CX + oR * Math.cos(sa1)} ${CY + oR * Math.sin(sa1)} A ${oR} ${oR} 0 0 1 ${CX + oR * Math.cos(sa2)} ${CY + oR * Math.sin(sa2)}`}
                    fill="none" stroke="#8B0000" strokeWidth="3" strokeOpacity="0.6"
                    filter="url(#intenseCrimson)"
                    className={hardlockSeize ? "engine-desync-flicker" : ""} />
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
                  r="4" fill="none" stroke="#00e5ff"
                  className="cog-handoff-ripple" />
              )}

              <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle"
                fontSize={labelFont} fontFamily="'JetBrains Mono', monospace"
                fontWeight={isActive ? "800" : isComplete ? "700" : "600"}
                fill={isActive ? "#00e5ff" : isComplete ? "#00b8d4" : isError ? "#CC2020" : isSkipped ? "#3d3d3d" : "#4a7a8a"}
                fillOpacity={isActive ? 1.0 : isComplete ? 0.9 : isSkipped ? 0.3 : 0.7}
                letterSpacing="0.3"
                transform={`rotate(${textRot}, ${lx}, ${ly})`}
                filter={isActive ? "url(#amberGlow)" : undefined}
                style={isActive ? { paintOrder: "stroke", stroke: "rgba(0,0,0,0.6)", strokeWidth: 2.5 } : isComplete ? { paintOrder: "stroke", stroke: "rgba(0,0,0,0.4)", strokeWidth: 2 } : { paintOrder: "stroke", stroke: "rgba(0,0,0,0.3)", strokeWidth: 1.5 }}>
                {phaseName}
              </text>

              <text x={sx} y={sy} textAnchor="middle" dominantBaseline="middle"
                fontSize={Math.max(3, labelFont * 0.5)} fontFamily="'Orbitron', monospace"
                fontWeight={isActive ? "600" : "400"}
                fill={isActive ? "#00e5ff" : isComplete ? "#00b8d4" : isSkipped ? "#3d3d3d" : "#6a9aaa"}
                fillOpacity={isActive ? 0.7 : isComplete ? 0.55 : isSkipped ? 0.2 : 0.35}
                letterSpacing="0.3"
                transform={`rotate(${textRot}, ${sx}, ${sy})`}
                style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,0.5)", strokeWidth: 1 }}>
                {ROMAN[num]}
              </text>

              {isComplete && (
                <DiamondIndicator cx={ix} cy={iy} size={3.5}
                  fill="#00b8d4" fillOpacity={0.65}
                  stroke="#00e5ff" strokeOpacity="0.3" strokeWidth="0.5" />
              )}
              {isActive && (
                <>
                  <DiamondIndicator cx={ix} cy={iy} size={5.5}
                    fill="#00e5ff" fillOpacity={0.85}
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
                  fill="#00e5ff" fillOpacity={0.5}
                  filter="url(#deepAmberGlow)" className="cog-ignite-flash" />
              )}
            </g>
          );
        })}

        {/* Active radial ticks */}
        {activePhaseNum !== null && activeRadialTicks && (() => {
          const phMidAngle = midAngle(activePhaseNum);
          return Array.from({ length: 5 }, (_, i) => {
            const spread = ((i - 2) / 4) * 0.06;
            const a = phMidAngle + spread;
            const r1 = PHASE_RING_OUTER_R + 2;
            const r2 = PHASE_RING_OUTER_R + 8 + i * 2;
            return (
              <line key={`rt${i}`}
                x1={CX + r1 * Math.cos(a)} y1={CY + r1 * Math.sin(a)}
                x2={CX + r2 * Math.cos(a)} y2={CY + r2 * Math.sin(a)}
                stroke="#00e5ff" strokeOpacity={0.4 - i * 0.06} strokeWidth="0.6"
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
          const progressFraction = runState === "running"
            ? Math.min((completedCount + 0.5) / TOTAL, 1)
            : completedCount / TOTAL;
          const endA = startA + progressFraction * 2 * Math.PI;
          const large = progressFraction > 0.5 ? 1 : 0;
          return (
            <path
              d={`M ${CX + r * Math.cos(startA)} ${CY + r * Math.sin(startA)} A ${r} ${r} 0 ${large} 1 ${CX + r * Math.cos(endA)} ${CY + r * Math.sin(endA)}`}
              fill="none"
              stroke={runState === "completed" ? "#00b8d4" : "#00e5ff"}
              strokeOpacity={runState === "completed" ? 0.45 : 0.3}
              strokeWidth="2" strokeLinecap="round" filter="url(#subtleGlow)" />
          );
        })()}

        {/* === FIXED ARROW INDICATOR (12 o'clock) === */}
        <g filter="url(#handGlow)">
          <line x1={handBaseX} y1={handBaseY} x2={handTipX} y2={handTipY}
            stroke={runState === "running" ? "#00e5ff" : runState === "completed" ? "#00b8d4" : "#8B7355"}
            strokeWidth="1.5"
            strokeOpacity={runState === "running" ? 0.75 : runState === "completed" ? 0.5 : 0.2}
            strokeLinecap="round" />

          <polygon
            points={`${arrowTipX},${arrowTipY} ${arrowLeftX},${arrowLeftY} ${arrowRightX},${arrowRightY}`}
            fill={runState === "running" ? "#00e5ff" : runState === "completed" ? "#00b8d4" : "#8B7355"}
            fillOpacity={runState === "running" ? 0.9 : runState === "completed" ? 0.5 : 0.2} />

          <circle cx={CX} cy={CY} r={handBaseR - 4}
            fill="none"
            stroke={runState === "running" ? "#00e5ff" : "#8B7355"}
            strokeWidth="0.8"
            strokeOpacity={runState === "running" ? 0.3 : 0.12} />
        </g>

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
                fill="none" stroke="#00e5ff" strokeWidth={isRunning ? 0.8 : 0.3}
                strokeOpacity={intensity * (isRunning ? 0.04 : 0.015)}
                filter="url(#pulseRipple)" />
            </>
          );
        })()}

        {/* Energy ring */}
        <circle cx={CX} cy={CY} r={INNER_IRIS_R + 1}
          fill="none"
          stroke={runState === "running" ? "#00e5ff" : "#8B7355"}
          strokeWidth={runState === "running" ? 0.5 + pulseI * 0.15 : 0.3}
          strokeOpacity={runState === "running" ? 0.18 + pulseI * 0.06 : 0.08}
          strokeDasharray={runState === "running" ? "3 5" : "2 8"}
          className={torquePulse ? "cog-torque-pulse" : ""} />

        {/* === ROTATING GROUP 2 === */}
        <g ref={wheelGroup2Ref} style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${wheelRotationDeg}deg)`, willChange: "transform" }}>

        {activePhaseNum !== null && (() => {
          const midA = midAngle(activePhaseNum);
          return (
            <line
              x1={CX + PHASE_RING_INNER_R * Math.cos(midA)} y1={CY + PHASE_RING_INNER_R * Math.sin(midA)}
              x2={CX + INNER_CORE_R * Math.cos(midA)} y2={CY + INNER_CORE_R * Math.sin(midA)}
              stroke="#00e5ff" strokeOpacity="0.2" strokeWidth="0.6"
              strokeDasharray="2 3" className="cog-active-link" />
          );
        })()}

        {transferParticle && (
          <g>
            <circle cx={particleX} cy={particleY} r={10} fill="#00e5ff" fillOpacity="0.05" filter="url(#atmosphereBloom)" />
            <circle cx={particleX} cy={particleY} r={6} fill="#00e5ff" fillOpacity="0.12" />
            <circle cx={particleX} cy={particleY} r={3.5} fill="#00e5ff" fillOpacity="0.85"
              stroke="#fff" strokeOpacity="0.5" strokeWidth="0.6"
              filter="url(#deepAmberGlow)" />
            <circle cx={particleX} cy={particleY} r={1.5} fill="#fff" fillOpacity="0.9" />
          </g>
        )}

        {phaseTimeline.filter(p => p.state === "complete").map(p => {
          const curIdx = phaseToIdx[p.phaseNumber];
          if (curIdx == null || curIdx >= activePhaseNums.length - 1) return null;
          const nextNum = activePhaseNums[curIdx + 1];
          if (!phaseTimeline.find(e => e.phaseNumber === nextNum)) return null;
          const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
          const a1 = midAngle(p.phaseNumber);
          const a2 = midAngle(nextNum);
          return (
            <path key={`ca${p.phaseNumber}`}
              d={`M ${CX + midR * Math.cos(a1)} ${CY + midR * Math.sin(a1)} A ${midR} ${midR} 0 0 1 ${CX + midR * Math.cos(a2)} ${CY + midR * Math.sin(a2)}`}
              fill="none" stroke="#00b8d4" strokeOpacity="0.2" strokeWidth="0.8" />
          );
        })}

        </g>
        {/* === END ROTATING GROUP 2 === */}

        {/* Phase counter */}
        <text fontSize="7" fontFamily="'Orbitron', monospace"
          fill={runState === "running" ? "#00e5ff" : runState === "completed" ? "#00b8d4" : "#8B7355"}
          fillOpacity={runState === "running" ? 0.7 : 0.45} letterSpacing="2.5"
          filter={runState === "running" ? "url(#subtleGlow)" : undefined}>
          <textPath href="#sigilArcTop" startOffset="50%" textAnchor="middle">
            STEP {completedCount} OF {TOTAL}
          </textPath>
        </text>

        {/* Status label */}
        <text fontSize="7.5" fontFamily="'Orbitron', monospace"
          fill={statusColor} fillOpacity="0.85" letterSpacing="3"
          filter={runState === "running" ? "url(#subtleGlow)" : undefined}
          data-testid="engine-status">
          <textPath href="#sigilArcBottom" startOffset="50%" textAnchor="middle">
            {statusLabel}
          </textPath>
        </text>
      </svg>

      {/* === WOLF SIGIL === */}
      <div className="relative z-10"
        style={{
          width: SIGIL_RADIUS * 2 * scale, height: SIGIL_RADIUS * 2 * scale,
          borderRadius: "50%", overflow: "hidden",
          border: sigilBorder, boxShadow: sigilGlow,
          transform: sigilPulse ? "scale(1.04)" : torquePulse ? "scale(0.97)" : "scale(1)",
          transition: "transform 0.15s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.3s ease-in-out, border-color 0.3s ease-in-out",
        }}
        data-testid="engine-sigil">
        <img src={wolfSigilPath} alt="Resonance Engine Core"
          style={{
            width: "100%", height: "100%", objectFit: "cover", objectPosition: "center 25%",
            ...sigilStyle, transition: "filter 0.3s ease",
          }} />
        <div style={{
          position: "absolute", inset: 0, borderRadius: "50%",
          background: runState === "running"
            ? `radial-gradient(circle at 50% 50%, rgba(0,229,255,${sigilPulse ? 0.08 : 0.04}) 0%, transparent 45%, rgba(6,10,15,0.45) 100%)`
            : "radial-gradient(circle at 50% 50%, transparent 38%, rgba(6,10,15,0.65) 100%)",
          pointerEvents: "none",
        }} />
      </div>
    </div>
  );
}
