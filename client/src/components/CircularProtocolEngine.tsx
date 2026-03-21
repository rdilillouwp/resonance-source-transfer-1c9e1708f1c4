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

interface RingSegment {
  label: string;
  phaseNum: number;
}

const PRIMARY_RING_CONFIG: RingSegment[] = [
  { label: "READ", phaseNum: 1 },
  { label: "STRUCTURE", phaseNum: 2 },
  { label: "VOICE", phaseNum: 3 },
  { label: "TONE", phaseNum: 4 },
  { label: "DEEP SCAN", phaseNum: 5 },
  { label: "PATTERNS", phaseNum: 6 },
  { label: "PERSPECTIVE", phaseNum: 7 },
  { label: "PLATFORM", phaseNum: 8 },
  { label: "AFFILIATE", phaseNum: 11 },
  { label: "VERIFY", phaseNum: 10 },
  { label: "FORECAST", phaseNum: 9 },
  { label: "PLACEHOLDER", phaseNum: 14 },
];

const SECONDARY_RING_CONFIG: RingSegment[] = [
  { label: "BUNDLE", phaseNum: 12 },
  { label: "MARKETING", phaseNum: 13 },
  { label: "VARIANTS", phaseNum: 18 },
  { label: "DISTRIBUTE", phaseNum: 20 },
  { label: "SEO", phaseNum: 15 },
  { label: "IDENTITY", phaseNum: 17 },
  { label: "METADATA", phaseNum: 22 },
  { label: "ASSEMBLE", phaseNum: 23 },
];

const AUTHORITY_RING_CONFIG: RingSegment[] = [
  { label: "P-OBSERVE", phaseNum: 27 },
  { label: "P-PROFILE", phaseNum: 36 },
  { label: "P-SYMBOL", phaseNum: 28 },
  { label: "P-EMOTION", phaseNum: 29 },
  { label: "P-TRAUMA", phaseNum: 30 },
  { label: "P-IDENTITY", phaseNum: 31 },
  { label: "P-RESONANCE", phaseNum: 32 },
  { label: "P-READY", phaseNum: 33 },
  { label: "P-UNPACK", phaseNum: 34 },
  { label: "P-COLLAPSE", phaseNum: 25 },
  { label: "P-SCRAPE", phaseNum: 35 },
];

const PRIMARY_TO_SECONDARY_LINKS: Record<number, number[]> = {
  0: [0],       // READ → BUNDLE
  1: [7],       // STRUCTURE → ASSEMBLE
  2: [],        // VOICE
  3: [],        // TONE
  4: [4],       // DEEP SCAN → SEO
  5: [2],       // PATTERNS → VARIANTS
  6: [],        // PERSPECTIVE
  7: [3, 6],    // PLATFORM → DISTRIBUTE, METADATA
  8: [1],       // AFFILIATE → MARKETING
  9: [],        // VERIFY
  10: [],       // FORECAST
  11: [5],      // PLACEHOLDER → IDENTITY
};

const PRIMARY_TO_AUTHORITY_LINKS: Record<number, number[]> = {
  0: [0],       // READ → P-OBSERVE
  1: [1],       // STRUCTURE → P-PROFILE
  2: [2],       // VOICE → P-SYMBOL
  3: [3],       // TONE → P-EMOTION
  4: [10],      // DEEP SCAN → P-SCRAPE
  5: [6],       // PATTERNS → P-RESONANCE
  6: [8],       // PERSPECTIVE → P-UNPACK
  7: [],        // PLATFORM
  8: [],        // AFFILIATE
  9: [7],       // VERIFY → P-READY
  10: [9],      // FORECAST → P-COLLAPSE
  11: [4, 5],   // PLACEHOLDER → P-TRAUMA, P-IDENTITY
};

const CX = 240;
const CY = 240;
const SIGIL_RADIUS = 72;

const HALO_R = 80;
const GEAR_INNER_R = 87;
const GEAR_OUTER_R = 103;
const NUMERIC_INNER_R = 107;
const NUMERIC_OUTER_R = 127;
const TICK_INNER_R = 131;
const TICK_OUTER_R = 150;
const PRIMARY_INNER_R = 155;
const PRIMARY_OUTER_R = 202;
const SECONDARY_INNER_R = 207;
const SECONDARY_OUTER_R = 235;
const AUTHORITY_INNER_R = 240;
const AUTHORITY_OUTER_R = 268;

const GEAR_TEETH_COUNT = 48;
const NUMERIC_STEPS = 24;
const TICK_COUNT = 72;

function toRoman(n: number): string {
  const vals = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1];
  const syms = ["M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"];
  let result = "";
  for (let i = 0; i < vals.length; i++) {
    while (n >= vals[i]) { result += syms[i]; n -= vals[i]; }
  }
  return result;
}

function arcSegmentPath(cx: number, cy: number, innerR: number, outerR: number, startAngle: number, endAngle: number): string {
  const la = (endAngle - startAngle) > Math.PI ? 1 : 0;
  return [
    `M ${cx + outerR * Math.cos(startAngle)} ${cy + outerR * Math.sin(startAngle)}`,
    `A ${outerR} ${outerR} 0 ${la} 1 ${cx + outerR * Math.cos(endAngle)} ${cy + outerR * Math.sin(endAngle)}`,
    `L ${cx + innerR * Math.cos(endAngle)} ${cy + innerR * Math.sin(endAngle)}`,
    `A ${innerR} ${innerR} 0 ${la} 0 ${cx + innerR * Math.cos(startAngle)} ${cy + innerR * Math.sin(startAngle)}`,
    "Z",
  ].join(" ");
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

  const TOTAL = useMemo(() => {
    const active = phaseTimeline.filter(p => p.state !== "skipped");
    return active.length || 36;
  }, [phaseTimeline]);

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

  const phaseToRingMap = useMemo(() => {
    const m = new Map<number, { ring: "primary" | "secondary" | "authority"; idx: number }>();
    PRIMARY_RING_CONFIG.forEach((s, i) => m.set(s.phaseNum, { ring: "primary", idx: i }));
    SECONDARY_RING_CONFIG.forEach((s, i) => m.set(s.phaseNum, { ring: "secondary", idx: i }));
    AUTHORITY_RING_CONFIG.forEach((s, i) => m.set(s.phaseNum, { ring: "authority", idx: i }));
    return m;
  }, []);

  const [hoveredSegment, setHoveredSegment] = useState<{ ring: string; idx: number } | null>(null);
  const [clickedPrimaryIdx, setClickedPrimaryIdx] = useState<number | null>(null);
  const [clickHaloActive, setClickHaloActive] = useState(false);
  const clickHaloTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const prevRunStateRef = useRef<RunState>(runState);
  const [validationIntensity, setValidationIntensity] = useState(0);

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
  const heartbeatRef = useRef(0);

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
            setCogRotation(cogAngleRef.current);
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

  const handlePrimaryClick = useCallback((idx: number) => {
    setClickedPrimaryIdx(idx);
    setClickHaloActive(true);
    triggerBurst();
    if (clickHaloTimerRef.current) clearTimeout(clickHaloTimerRef.current);
    clickHaloTimerRef.current = setTimeout(() => setClickHaloActive(false), 1200);
  }, [triggerBurst]);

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
      const info = phaseToRingMap.get(newly[0]);
      if (info && info.ring === "primary" && !transferParticle) {
        const nextIdx = Math.min(info.idx + 1, PRIMARY_RING_CONFIG.length - 1);
        setTransferParticle({ fromIdx: info.idx, toIdx: nextIdx, startTime: performance.now() });
        setParticleProgress(0);
      }
      if (info) {
        setHandoffBurstIdx(info.idx);
        if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
        handoffTimerRef.current = setTimeout(() => setHandoffBurstIdx(null), 700);
      }
    }
  }, [phaseTimeline]);

  useEffect(() => {
    if (!transferParticle) return;
    let cancelled = false;
    const animate = (now: number) => {
      if (cancelled) return;
      try {
        const raw = Math.min((now - transferParticle.startTime) / 500, 1);
        if (!cancelled) setParticleProgress(raw);
        if (raw < 1) { rafRef.current = requestAnimationFrame(animate); }
        else {
          rafRef.current = null;
          if (!cancelled) {
            const idx = transferParticle.toIdx;
            setTransferParticle(null);
            setIgnitingIdx(idx);
            igniteTimerRef.current = setTimeout(() => setIgnitingIdx(null), 400);
          }
        }
      } catch {
        cancelled = true;
      }
    };
    rafRef.current = requestAnimationFrame(animate);
    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [transferParticle]);

  useEffect(() => () => {
    if (igniteTimerRef.current) clearTimeout(igniteTimerRef.current);
    if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
    if (activeTickTimerRef.current) clearTimeout(activeTickTimerRef.current);
    if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
    if (transitionBurstTimerRef.current) clearTimeout(transitionBurstTimerRef.current);
    if (sigilPulseTimerRef.current) clearTimeout(sigilPulseTimerRef.current);
    if (clickHaloTimerRef.current) clearTimeout(clickHaloTimerRef.current);
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    if (cogRafRef.current !== null) { cancelAnimationFrame(cogRafRef.current); cogRafRef.current = null; }
  }, []);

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

  const haloColor = clickHaloActive ? "#00e5ff"
    : runState === "running" ? "#00e5ff"
    : runState === "completed" ? "#00b8d4"
    : runState === "hardlocked" ? "#8B0000"
    : "#8B7355";

  const haloOpacity = clickHaloActive ? 0.85
    : runState === "running" ? 0.7 + pulseI * 0.3
    : runState === "completed" ? 0.5
    : runState === "hardlocked" ? 0.6
    : 0.15;

  const haloWidth = clickHaloActive ? 3.5
    : runState === "running" ? 2.5 + pulseI * 1.5
    : runState === "completed" ? 2
    : 1.5;

  const activeNumericStep = useMemo(() => {
    if (clickedPrimaryIdx !== null && clickHaloActive) {
      return clickedPrimaryIdx + 1;
    }
    if (activePhaseNum !== null) {
      const info = phaseToRingMap.get(activePhaseNum);
      if (info && info.ring === "primary") return info.idx + 1;
      if (info && info.ring === "secondary") return Math.min(PRIMARY_RING_CONFIG.length + info.idx + 1, NUMERIC_STEPS);
      return Math.min(activePhaseNum, NUMERIC_STEPS);
    }
    return Math.min(completedCount + 1, NUMERIC_STEPS);
  }, [activePhaseNum, completedCount, phaseToRingMap, clickedPrimaryIdx, clickHaloActive]);

  let particleX = 0, particleY = 0;
  if (transferParticle) {
    const midR = (PRIMARY_INNER_R + PRIMARY_OUTER_R) / 2;
    const segAngle = (2 * Math.PI) / PRIMARY_RING_CONFIG.length;
    const a1 = -Math.PI / 2 + transferParticle.fromIdx * segAngle + segAngle / 2;
    const a2 = -Math.PI / 2 + transferParticle.toIdx * segAngle + segAngle / 2;
    const a = a1 + (a2 - a1) * easeInOut(particleProgress);
    particleX = CX + midR * Math.cos(a);
    particleY = CY + midR * Math.sin(a);
  }

  const viewBoxPadding = 40;
  const viewBoxSize = 480 + viewBoxPadding * 2;

  const hasAnyAuthorityActive = useMemo(() =>
    AUTHORITY_RING_CONFIG.some(s => {
      const st = getState(s.phaseNum);
      return st === "processing" || st === "retry" || st === "complete";
    }),
    [getState]
  );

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
          <filter id="atmosphereBloom" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="8" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="pulseRipple" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="goldGlow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="purpleGlow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="tealGlow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="smokeBlur" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="12" />
          </filter>
          <pattern id="sealedHatch" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="4" stroke="#00b8d4" strokeWidth="0.3" strokeOpacity="0.12" />
          </pattern>
          <radialGradient id="atmosphereGlow" cx="42%" cy="38%" r="55%">
            <stop offset="0%" stopColor={runState === "running" ? "#00e5ff" : "#8B7355"} stopOpacity={runState === "running" ? 0.08 : 0.03} />
            <stop offset="50%" stopColor="#8B7355" stopOpacity="0.015" />
            <stop offset="100%" stopColor="#000" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="coreGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#2a2520" />
            <stop offset="70%" stopColor="#1a1714" />
            <stop offset="100%" stopColor="#12100e" />
          </radialGradient>
          <radialGradient id="pulseOutwardGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#00e5ff" stopOpacity="1" />
            <stop offset="30%" stopColor="#00e5ff" stopOpacity="0.5" />
            <stop offset="70%" stopColor="#00b8d4" stopOpacity="0.15" />
            <stop offset="100%" stopColor="#0097a7" stopOpacity="0" />
          </radialGradient>
          <path id="sigilArcTop" d={`M ${CX - 86} ${CY} A 86 86 0 0 1 ${CX + 86} ${CY}`} fill="none" />
          <path id="sigilArcBottom" d={`M ${CX - 86} ${CY} A 86 86 0 0 0 ${CX + 86} ${CY}`} fill="none" />
        </defs>

        {/* === ATMOSPHERE === */}
        <circle cx={CX} cy={CY} r={AUTHORITY_OUTER_R + 15} fill="url(#atmosphereGlow)" />
        <ellipse cx={CX - 50} cy={CY - 60} rx={130} ry={110}
          fill={runState === "running" ? "#00e5ff" : "#8B7355"}
          fillOpacity={runState === "running" ? 0.012 : 0.005}
          filter="url(#atmosphereBloom)" />

        {/* === OUTER SMOKE === */}
        {(runState === "running" || runState === "completed") && (
          <circle cx={CX} cy={CY} r={AUTHORITY_OUTER_R + 8}
            fill="none" stroke="#00e5ff" strokeWidth="6"
            strokeOpacity={runState === "running" ? 0.05 : 0.02}
            filter="url(#smokeBlur)" />
        )}

        {/* ═══════════════════════════════════════════════════ */}
        {/* RING 8 — OUTER AUTHORITY RING (P-Layer)            */}
        {/* ═══════════════════════════════════════════════════ */}
        <circle cx={CX} cy={CY} r={AUTHORITY_OUTER_R} fill="none" stroke="#4c1d95" strokeWidth="0.6" strokeOpacity="0.3" />
        <circle cx={CX} cy={CY} r={AUTHORITY_INNER_R} fill="none" stroke="#4c1d95" strokeWidth="0.4" strokeOpacity="0.2" />
        {AUTHORITY_RING_CONFIG.map((seg, i) => {
          const count = AUTHORITY_RING_CONFIG.length;
          const segAngle = (2 * Math.PI) / count;
          const gap = 0.03;
          const a1 = -Math.PI / 2 + i * segAngle + gap;
          const a2 = -Math.PI / 2 + (i + 1) * segAngle - gap;
          const midA = (a1 + a2) / 2;
          const state = getState(seg.phaseNum);
          const isActive = state === "processing" || state === "retry";
          const isComplete = state === "complete";
          const isError = state === "hardlock";
          const isHovered = hoveredSegment?.ring === "authority" && hoveredSegment.idx === i;
          const linkedHover = hoveredSegment?.ring === "primary" &&
            (PRIMARY_TO_AUTHORITY_LINKS[hoveredSegment.idx] ?? []).includes(i);

          let fillColor = "#2d1b4e";
          let fillOp = hasAnyAuthorityActive || runState === "running" ? 0.25 : 0.12;
          if (isActive) { fillColor = "#7c3aed"; fillOp = 0.55; }
          else if (isComplete) { fillColor = "#6d28d9"; fillOp = 0.45; }
          else if (isError) { fillColor = "#8B0000"; fillOp = 0.4; }
          if (isHovered || linkedHover) fillOp = Math.min(fillOp + 0.2, 0.8);

          const path = arcSegmentPath(CX, CY, AUTHORITY_INNER_R + 1, AUTHORITY_OUTER_R - 1, a1, a2);
          const arcR = (AUTHORITY_INNER_R + AUTHORITY_OUTER_R) / 2;
          const arcId = `authArc-${i}`;
          const needsFlip = Math.sin(midA) > 0;
          const arcPath = needsFlip
            ? `M ${CX + arcR * Math.cos(a2)} ${CY + arcR * Math.sin(a2)} A ${arcR} ${arcR} 0 0 0 ${CX + arcR * Math.cos(a1)} ${CY + arcR * Math.sin(a1)}`
            : `M ${CX + arcR * Math.cos(a1)} ${CY + arcR * Math.sin(a1)} A ${arcR} ${arcR} 0 0 1 ${CX + arcR * Math.cos(a2)} ${CY + arcR * Math.sin(a2)}`;

          const textColor = isActive ? "#c084fc" : isComplete ? "#a78bfa" : isError ? "#ef4444" : "#7c3aed";
          const textOp = isActive ? 0.95 : isComplete ? 0.8 : 0.5;

          return (
            <g key={`auth-${i}`}
              onMouseEnter={() => setHoveredSegment({ ring: "authority", idx: i })}
              onMouseLeave={() => setHoveredSegment(null)}
              data-testid={`segment-authority-${i}`}
              style={{ cursor: "pointer" }}>
              <defs><path id={arcId} d={arcPath} fill="none" /></defs>
              <path d={path} fill={fillColor} fillOpacity={fillOp}
                stroke={isActive ? "#a855f7" : linkedHover ? "#a855f7" : "rgba(124,58,237,0.15)"}
                strokeWidth={isActive ? 1.5 : linkedHover ? 1 : 0.4}
                strokeOpacity={linkedHover && !isActive ? 0.6 : 1}
                className={isActive ? "cog-active-segment" : isComplete ? "analysis-ring-locked" : ""}
                style={isActive || linkedHover ? { filter: "drop-shadow(0 0 6px rgba(168,85,247,0.5))" } : undefined} />
              {isComplete && <path d={path} fill="url(#sealedHatch)" fillOpacity={0.2} />}
              <text fontSize="5.5" fontFamily="'JetBrains Mono', monospace"
                fontWeight={isActive || linkedHover ? "700" : "500"}
                fill={textColor} fillOpacity={linkedHover ? Math.max(textOp, 0.85) : textOp} letterSpacing="0.8"
                style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,0.8)", strokeWidth: 1.5 }}>
                <textPath href={`#${arcId}`} startOffset="50%" textAnchor="middle" dominantBaseline="central">
                  {seg.label}
                </textPath>
              </text>
            </g>
          );
        })}

        {/* ═══════════════════════════════════════════════════ */}
        {/* RING 7 — SECONDARY OUTPUT RING                     */}
        {/* ═══════════════════════════════════════════════════ */}
        <circle cx={CX} cy={CY} r={SECONDARY_OUTER_R} fill="none" stroke="#0e7490" strokeWidth="0.5" strokeOpacity="0.25" />
        <circle cx={CX} cy={CY} r={SECONDARY_INNER_R} fill="none" stroke="#0e7490" strokeWidth="0.4" strokeOpacity="0.18" />
        {SECONDARY_RING_CONFIG.map((seg, i) => {
          const count = SECONDARY_RING_CONFIG.length;
          const segAngle = (2 * Math.PI) / count;
          const gap = 0.03;
          const a1 = -Math.PI / 2 + i * segAngle + gap;
          const a2 = -Math.PI / 2 + (i + 1) * segAngle - gap;
          const midA = (a1 + a2) / 2;
          const state = getState(seg.phaseNum);
          const isActive = state === "processing" || state === "retry";
          const isComplete = state === "complete";
          const isError = state === "hardlock";
          const isHovered = hoveredSegment?.ring === "secondary" && hoveredSegment.idx === i;
          const linkedFromPrimary = hoveredSegment?.ring === "primary" &&
            (PRIMARY_TO_SECONDARY_LINKS[hoveredSegment.idx] ?? []).includes(i);

          let fillColor = "#0c4a6e";
          let fillOp = 0.15;
          if (isActive) { fillColor = "#0891b2"; fillOp = 0.5; }
          else if (isComplete) { fillColor = "#06b6d4"; fillOp = 0.35; }
          else if (isError) { fillColor = "#8B0000"; fillOp = 0.35; }
          if (isHovered || linkedFromPrimary) fillOp = Math.min(fillOp + 0.2, 0.7);

          const path = arcSegmentPath(CX, CY, SECONDARY_INNER_R + 1, SECONDARY_OUTER_R - 1, a1, a2);
          const arcR = (SECONDARY_INNER_R + SECONDARY_OUTER_R) / 2;
          const arcId = `secArc-${i}`;
          const needsFlip = Math.sin(midA) > 0;
          const arcPath = needsFlip
            ? `M ${CX + arcR * Math.cos(a2)} ${CY + arcR * Math.sin(a2)} A ${arcR} ${arcR} 0 0 0 ${CX + arcR * Math.cos(a1)} ${CY + arcR * Math.sin(a1)}`
            : `M ${CX + arcR * Math.cos(a1)} ${CY + arcR * Math.sin(a1)} A ${arcR} ${arcR} 0 0 1 ${CX + arcR * Math.cos(a2)} ${CY + arcR * Math.sin(a2)}`;

          const textColor = isActive ? "#67e8f9" : isComplete ? "#22d3ee" : "#0891b2";
          const textOp = isActive ? 0.95 : isComplete ? 0.8 : 0.55;

          return (
            <g key={`sec-${i}`}
              onMouseEnter={() => setHoveredSegment({ ring: "secondary", idx: i })}
              onMouseLeave={() => setHoveredSegment(null)}
              data-testid={`segment-secondary-${i}`}
              style={{ cursor: "pointer" }}>
              <defs><path id={arcId} d={arcPath} fill="none" /></defs>
              <path d={path} fill={fillColor} fillOpacity={fillOp}
                stroke={isActive ? "#22d3ee" : linkedFromPrimary ? "#22d3ee" : "rgba(8,145,178,0.15)"}
                strokeWidth={isActive ? 1.5 : linkedFromPrimary ? 1 : 0.4}
                strokeOpacity={linkedFromPrimary && !isActive ? 0.6 : 1}
                className={isActive ? "cog-active-segment" : isComplete ? "analysis-ring-locked" : ""}
                style={isActive || linkedFromPrimary ? { filter: "drop-shadow(0 0 5px rgba(34,211,238,0.4))" } : undefined} />
              {isComplete && <path d={path} fill="url(#sealedHatch)" fillOpacity={0.25} />}
              <text fontSize="6" fontFamily="'JetBrains Mono', monospace"
                fontWeight={isActive || linkedFromPrimary ? "700" : "500"}
                fill={textColor} fillOpacity={linkedFromPrimary ? Math.max(textOp, 0.85) : textOp} letterSpacing="0.6"
                style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,0.8)", strokeWidth: 1.5 }}>
                <textPath href={`#${arcId}`} startOffset="50%" textAnchor="middle" dominantBaseline="central">
                  {seg.label}
                </textPath>
              </text>
            </g>
          );
        })}

        {/* ═══════════════════════════════════════════════════ */}
        {/* RING 6 — PRIMARY PROTOCOL RING (main interaction)  */}
        {/* ═══════════════════════════════════════════════════ */}
        <circle cx={CX} cy={CY} r={PRIMARY_OUTER_R} fill="none" stroke="#8B7355" strokeWidth="0.8" strokeOpacity="0.35" />
        <circle cx={CX} cy={CY} r={PRIMARY_INNER_R} fill="none" stroke="#8B7355" strokeWidth="0.6" strokeOpacity="0.25" />
        {PRIMARY_RING_CONFIG.map((seg, i) => {
          const count = PRIMARY_RING_CONFIG.length;
          const segAngle = (2 * Math.PI) / count;
          const gap = 0.02;
          const a1 = -Math.PI / 2 + i * segAngle + gap;
          const a2 = -Math.PI / 2 + (i + 1) * segAngle - gap;
          const midA = (a1 + a2) / 2;
          const state = getState(seg.phaseNum);
          const isActive = state === "processing" || state === "retry";
          const isRetry = state === "retry";
          const isComplete = state === "complete";
          const isError = state === "hardlock";
          const isIgniting = ignitingIdx === i;
          const isHandoffBurst = handoffBurstIdx === i;
          const isHovered = hoveredSegment?.ring === "primary" && hoveredSegment.idx === i;

          let segColor = "#1a2332";
          let segOp = 0.2;
          if (isActive) { segColor = "#00e5ff"; segOp = 0.25; }
          if (isRetry) { segColor = "#F97316"; segOp = 0.2; }
          if (isComplete) { segColor = "#00b8d4"; segOp = 0.12; }
          if (isError) { segColor = "#8B0000"; segOp = 0.2; }
          if (isIgniting) { segColor = "#00e5ff"; segOp = 0.3; }
          if (isHovered) segOp = Math.min(segOp + 0.15, 0.6);

          const path = arcSegmentPath(CX, CY, PRIMARY_INNER_R + 1, PRIMARY_OUTER_R - 1, a1, a2);
          const indR = (PRIMARY_INNER_R + PRIMARY_OUTER_R) / 2 - 16;
          const ix = CX + indR * Math.cos(midA), iy = CY + indR * Math.sin(midA);

          const arcR = (PRIMARY_INNER_R + PRIMARY_OUTER_R) / 2 + 4;
          const arcId = `priArc-${i}`;
          const needsFlip = Math.sin(midA) > 0;
          const arcPath = needsFlip
            ? `M ${CX + arcR * Math.cos(a2)} ${CY + arcR * Math.sin(a2)} A ${arcR} ${arcR} 0 0 0 ${CX + arcR * Math.cos(a1)} ${CY + arcR * Math.sin(a1)}`
            : `M ${CX + arcR * Math.cos(a1)} ${CY + arcR * Math.sin(a1)} A ${arcR} ${arcR} 0 0 1 ${CX + arcR * Math.cos(a2)} ${CY + arcR * Math.sin(a2)}`;

          const romanLabel = `${toRoman(i + 1)}·${seg.label}`;
          const arcLength = (a2 - a1) * arcR;
          const ringThickness = PRIMARY_OUTER_R - PRIMARY_INNER_R;
          const maxByArc = arcLength / (romanLabel.length * 0.52);
          const maxByHeight = ringThickness * 0.5;
          const fontSize = Math.max(5, Math.min(maxByArc, maxByHeight, 11));

          const textColor = isActive ? "#fff" : isComplete ? "#00e5ff" : isError ? "#CC2020" : "#c9a84c";
          const textOp = isActive ? 0.95 : isComplete ? 0.85 : 0.6;

          const oR = PRIMARY_OUTER_R - 1;
          const iR = PRIMARY_INNER_R + 1;

          return (
            <g key={`pri-${i}`}
              onClick={() => handlePrimaryClick(i)}
              onMouseEnter={() => setHoveredSegment({ ring: "primary", idx: i })}
              onMouseLeave={() => setHoveredSegment(null)}
              data-testid={`segment-primary-${i}`}
              style={{ cursor: "pointer" }}>
              <defs><path id={arcId} d={arcPath} fill="none" /></defs>
              <path d={path} fill={segColor} fillOpacity={segOp}
                stroke={isActive ? "#00e5ff" : isHovered ? "#c9a84c" : "rgba(139,115,85,0.12)"}
                strokeWidth={isActive ? 1.5 : isHovered ? 1 : 0.4}
                className={isActive ? "cog-active-segment" : isComplete ? "cog-sealed-segment" : ""}
                style={isActive || isIgniting ? { filter: "drop-shadow(0 0 6px rgba(0,229,255,0.4))" } : isError ? { filter: "drop-shadow(0 0 4px rgba(139,0,0,0.4))" } : undefined} />

              {isComplete && <path d={path} fill="url(#sealedHatch)" />}

              {isActive && (
                <>
                  <path
                    d={`M ${CX + oR * Math.cos(a1)} ${CY + oR * Math.sin(a1)} A ${oR} ${oR} 0 0 1 ${CX + oR * Math.cos(a2)} ${CY + oR * Math.sin(a2)}`}
                    fill="none" stroke="#00e5ff" strokeWidth="2" strokeOpacity="0.6"
                    filter="url(#deepAmberGlow)" className="cog-active-arc" />
                  <path
                    d={`M ${CX + iR * Math.cos(a1)} ${CY + iR * Math.sin(a1)} A ${iR} ${iR} 0 0 1 ${CX + iR * Math.cos(a2)} ${CY + iR * Math.sin(a2)}`}
                    fill="none" stroke="#00e5ff" strokeWidth="1.5" strokeOpacity="0.15"
                    filter="url(#subtleGlow)" className="cog-active-arc-inner" />
                </>
              )}

              {isError && hardlockSeize && (
                <path
                  d={`M ${CX + oR * Math.cos(a1)} ${CY + oR * Math.sin(a1)} A ${oR} ${oR} 0 0 1 ${CX + oR * Math.cos(a2)} ${CY + oR * Math.sin(a2)}`}
                  fill="none" stroke="#8B0000" strokeWidth="3" strokeOpacity="0.6"
                  filter="url(#intenseCrimson)" className="engine-desync-flicker" />
              )}

              {isHandoffBurst && (
                <circle cx={CX + ((PRIMARY_INNER_R + PRIMARY_OUTER_R) / 2) * Math.cos(midA)} cy={CY + ((PRIMARY_INNER_R + PRIMARY_OUTER_R) / 2) * Math.sin(midA)}
                  r="4" fill="none" stroke="#00e5ff" className="cog-handoff-ripple" />
              )}

              <text fontSize={fontSize} fontFamily="'JetBrains Mono', monospace"
                fontWeight={isActive ? "700" : isComplete ? "600" : "500"}
                fill={textColor} fillOpacity={textOp} letterSpacing="0.5"
                style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,0.8)", strokeWidth: 1.8, pointerEvents: "none" }}>
                <textPath href={`#${arcId}`} startOffset="50%" textAnchor="middle" dominantBaseline="central">
                  {romanLabel}
                </textPath>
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

        {/* Active radial ticks on primary ring */}
        {activePhaseNum !== null && activeRadialTicks && (() => {
          const info = phaseToRingMap.get(activePhaseNum);
          if (!info || info.ring !== "primary") return null;
          const segAngle = (2 * Math.PI) / PRIMARY_RING_CONFIG.length;
          const phMidAngle = -Math.PI / 2 + info.idx * segAngle + segAngle / 2;
          return Array.from({ length: 5 }, (_, i) => {
            const spread = ((i - 2) / 4) * 0.06;
            const a = phMidAngle + spread;
            const r1 = PRIMARY_OUTER_R + 2;
            const r2 = PRIMARY_OUTER_R + 8 + i * 2;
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

        {/* Transfer particle on primary ring */}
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

        {/* Progress arc on primary ring */}
        {completedCount > 0 && (() => {
          const r = PRIMARY_OUTER_R + 3;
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
              stroke={runState === "completed" ? "#00b8d4" : "#c9a84c"}
              strokeOpacity={runState === "completed" ? 0.45 : 0.35}
              strokeWidth="1.5" strokeLinecap="round" filter="url(#subtleGlow)" />
          );
        })()}

        {/* ═══════════════════════════════════════════════════ */}
        {/* RING 5 — CALIBRATION TICK RING                     */}
        {/* ═══════════════════════════════════════════════════ */}
        <g data-testid="ring-calibration">
          {Array.from({ length: TICK_COUNT }, (_, i) => {
            const a = (i / TICK_COUNT) * 2 * Math.PI - Math.PI / 2;
            const isMajor = i % 6 === 0;
            const isMedium = i % 3 === 0;
            const r1 = TICK_INNER_R;
            const r2 = isMajor ? TICK_OUTER_R : isMedium ? TICK_OUTER_R - 6 : TICK_OUTER_R - 12;

            const isHighlighted = hoveredSegment?.ring === "primary" && (() => {
              const segAngle = (2 * Math.PI) / PRIMARY_RING_CONFIG.length;
              const segStart = hoveredSegment.idx * segAngle;
              const segEnd = (hoveredSegment.idx + 1) * segAngle;
              const tickAngle = (i / TICK_COUNT) * 2 * Math.PI;
              return tickAngle >= segStart - 0.01 && tickAngle <= segEnd + 0.01;
            })();

            return (
              <line key={`tick-${i}`}
                x1={CX + r1 * Math.cos(a)} y1={CY + r1 * Math.sin(a)}
                x2={CX + r2 * Math.cos(a)} y2={CY + r2 * Math.sin(a)}
                stroke={isHighlighted ? "#c9a84c" : "#8B7355"}
                strokeWidth={isMajor ? 0.8 : isMedium ? 0.5 : 0.3}
                strokeOpacity={isHighlighted ? 0.8 : isMajor ? 0.35 : isMedium ? 0.2 : 0.1} />
            );
          })}
        </g>

        {/* ═══════════════════════════════════════════════════ */}
        {/* RING 4 — NUMERIC COUNT RING                        */}
        {/* ═══════════════════════════════════════════════════ */}
        <g data-testid="ring-numeric">
          <circle cx={CX} cy={CY} r={NUMERIC_OUTER_R} fill="none" stroke="#8B7355" strokeWidth="0.5" strokeOpacity="0.2" />
          <circle cx={CX} cy={CY} r={NUMERIC_INNER_R} fill="none" stroke="#8B7355" strokeWidth="0.4" strokeOpacity="0.15" />
          {Array.from({ length: NUMERIC_STEPS }, (_, i) => {
            const num = i + 1;
            const a = (i / NUMERIC_STEPS) * 2 * Math.PI - Math.PI / 2;
            const midR = (NUMERIC_INNER_R + NUMERIC_OUTER_R) / 2;
            const nx = CX + midR * Math.cos(a);
            const ny = CY + midR * Math.sin(a);

            const isCurrentStep = num === activeNumericStep;
            const isCompleted = num <= completedCount;
            const isHoveredNum = hoveredSegment?.ring === "primary" && (hoveredSegment.idx + 1) === num;

            let fill = "#c9a84c";
            let op = 0.35;
            if (isCurrentStep && runState === "running") { fill = "#fbbf24"; op = 1; }
            else if (isCompleted) { fill = "#c9a84c"; op = 0.7; }
            else if (isHoveredNum) { fill = "#fbbf24"; op = 0.8; }

            const rotDeg = (a * 180) / Math.PI + 90;

            return (
              <g key={`num-${i}`}>
                {isCurrentStep && runState === "running" && (
                  <circle cx={nx} cy={ny} r={8} fill="#fbbf24" fillOpacity="0.08" filter="url(#goldGlow)" />
                )}
                <text x={nx} y={ny}
                  fontSize="7" fontFamily="'Orbitron', monospace" fontWeight={isCurrentStep ? "800" : "600"}
                  fill={fill} fillOpacity={op} textAnchor="middle" dominantBaseline="central"
                  letterSpacing="0.5"
                  transform={`rotate(${rotDeg}, ${nx}, ${ny})`}
                  filter={isCurrentStep && runState === "running" ? "url(#goldGlow)" : undefined}
                  style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,0.6)", strokeWidth: 1 }}>
                  {String(num).padStart(2, "0")}
                </text>
              </g>
            );
          })}
        </g>

        {/* ═══════════════════════════════════════════════════ */}
        {/* RING 3 — TOOTH/GEAR RING                           */}
        {/* ═══════════════════════════════════════════════════ */}
        <g data-testid="ring-gear"
          style={{
            transformOrigin: `${CX}px ${CY}px`,
            transform: `rotate(${cogRotation}deg)`,
          }}
          className={retryStutter ? "cog-retry-stutter" : hardlockSeize ? "cog-seized" : ""}>
          {Array.from({ length: GEAR_TEETH_COUNT }, (_, i) => {
            const a = (i / GEAR_TEETH_COUNT) * 2 * Math.PI - Math.PI / 2;
            const toothHalfWidth = Math.PI / GEAR_TEETH_COUNT * 0.6;
            const a1 = a - toothHalfWidth;
            const a2 = a + toothHalfWidth;
            const iR = GEAR_INNER_R + 1;
            const oR = GEAR_OUTER_R - 1;

            const isNearActive = (() => {
              let targetAngle: number | null = null;
              if (activePhaseNum !== null) {
                const info = phaseToRingMap.get(activePhaseNum);
                if (info && info.ring === "primary") targetAngle = (info.idx / PRIMARY_RING_CONFIG.length) * 2 * Math.PI;
              }
              if (clickedPrimaryIdx !== null && clickHaloActive) {
                targetAngle = (clickedPrimaryIdx / PRIMARY_RING_CONFIG.length) * 2 * Math.PI;
              }
              if (hoveredSegment?.ring === "primary") {
                targetAngle = (hoveredSegment.idx / PRIMARY_RING_CONFIG.length) * 2 * Math.PI;
              }
              if (targetAngle === null) return false;
              const toothAngle = (i / GEAR_TEETH_COUNT) * 2 * Math.PI;
              const diff = Math.abs(targetAngle - toothAngle);
              return diff < 0.3 || diff > (2 * Math.PI - 0.3);
            })();

            return (
              <path key={`gear-${i}`}
                d={arcSegmentPath(CX, CY, iR, oR, a1, a2)}
                fill={isNearActive ? "#c9a84c" : "#5a4a3a"}
                fillOpacity={isNearActive ? (runState === "running" ? 0.45 : 0.35) : 0.2}
                stroke="#8B7355"
                strokeWidth="0.3"
                strokeOpacity={0.2}
                className={torquePulse ? "cog-torque-pulse" : ""} />
            );
          })}
        </g>

        {/* ═══════════════════════════════════════════════════ */}
        {/* RING 2 — INNER HALO (STATE RING)                   */}
        {/* ═══════════════════════════════════════════════════ */}
        <g data-testid="ring-state">
          <circle cx={CX} cy={CY} r={HALO_R}
            fill="none"
            stroke={haloColor}
            strokeWidth={hoveredSegment?.ring === "primary" ? Math.max(haloWidth, 2.5) : haloWidth}
            strokeOpacity={hoveredSegment?.ring === "primary" ? Math.max(haloOpacity, 0.5) : haloOpacity}
            filter={runState === "running" || clickHaloActive || hoveredSegment?.ring === "primary" ? "url(#subtleGlow)" : undefined}
            className={runState === "running" || clickHaloActive ? "cog-active-arc" : ""} />
          {(runState === "running" || clickHaloActive || hoveredSegment?.ring === "primary") && (
            <circle cx={CX} cy={CY} r={HALO_R + 2}
              fill="none" stroke="#00e5ff"
              strokeWidth="0.8"
              strokeOpacity={clickHaloActive ? 0.35 : hoveredSegment?.ring === "primary" ? 0.25 : 0.15 + pulseI * 0.1}
              strokeDasharray="3 5"
              filter="url(#subtleGlow)" />
          )}
        </g>

        {/* ═══════════════════════════════════════════════════ */}
        {/* RING 1 — CENTER CORE                               */}
        {/* ═══════════════════════════════════════════════════ */}
        <circle cx={CX} cy={CY} r={SIGIL_RADIUS + 6} fill="url(#coreGrad)"
          stroke={runState === "running" ? "#00e5ff" : runState === "completed" ? "#00b8d4" : "#8B7355"}
          strokeWidth={0.6} strokeOpacity={0.25} />

        {/* Inner decorative rings */}
        {[74, 78].map(r => (
          <circle key={`cr${r}`} cx={CX} cy={CY} r={r}
            fill="none"
            stroke={runState === "running" ? "#00e5ff" : runState === "completed" ? "#00b8d4" : "#8B7355"}
            strokeWidth={0.4}
            strokeOpacity={runState === "running" ? 0.2 : 0.12} />
        ))}

        {/* Outward pulse */}
        {(runState === "running" || runState === "completed") && pulseI > 0.1 && (() => {
          const isRunning = runState === "running";
          const intensity = isRunning ? pulseI * 0.4 : pulseI * 0.15;
          const pulseRadius = SIGIL_RADIUS + intensity * (PRIMARY_INNER_R - SIGIL_RADIUS) * 0.6;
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
        <circle cx={CX} cy={CY} r={HALO_R - 2}
          fill="none"
          stroke={runState === "running" ? "#00e5ff" : runState === "completed" ? "#00b8d4" : "#8B7355"}
          strokeWidth={runState === "running" ? 0.8 + pulseI * 0.2 : 0.6}
          strokeOpacity={runState === "running" ? 0.35 + pulseI * 0.1 : runState === "completed" ? 0.2 : 0.18}
          strokeDasharray={runState === "running" ? "3 5" : "2 8"}
          className={torquePulse ? "cog-torque-pulse" : ""} />

        {/* Active phase link line — works for any ring */}
        {activePhaseNum !== null && (() => {
          const info = phaseToRingMap.get(activePhaseNum);
          let midA: number;
          let outerR: number;
          if (info) {
            const configs = { primary: PRIMARY_RING_CONFIG, secondary: SECONDARY_RING_CONFIG, authority: AUTHORITY_RING_CONFIG };
            const ringInnerRs = { primary: PRIMARY_INNER_R, secondary: SECONDARY_INNER_R, authority: AUTHORITY_INNER_R };
            const config = configs[info.ring];
            const segAngle = (2 * Math.PI) / config.length;
            midA = -Math.PI / 2 + info.idx * segAngle + segAngle / 2;
            outerR = ringInnerRs[info.ring];
          } else {
            const stepAngle = (2 * Math.PI) / Math.max(NUMERIC_STEPS, TOTAL);
            const stepIdx = Math.min(activePhaseNum - 1, Math.max(NUMERIC_STEPS, TOTAL) - 1);
            midA = -Math.PI / 2 + stepIdx * stepAngle + stepAngle / 2;
            outerR = NUMERIC_OUTER_R;
          }
          return (
            <line
              x1={CX + outerR * Math.cos(midA)} y1={CY + outerR * Math.sin(midA)}
              x2={CX + HALO_R * Math.cos(midA)} y2={CY + HALO_R * Math.sin(midA)}
              stroke="#00e5ff" strokeOpacity="0.2" strokeWidth="0.6"
              strokeDasharray="2 3" className="cog-active-link" />
          );
        })()}

        {/* Unmapped active phase indicator — shows on numeric ring for phases not in any labeled ring */}
        {activePhaseNum !== null && !phaseToRingMap.has(activePhaseNum) && (() => {
          const stepAngle = (2 * Math.PI) / Math.max(NUMERIC_STEPS, TOTAL);
          const stepIdx = Math.min(activePhaseNum - 1, Math.max(NUMERIC_STEPS, TOTAL) - 1);
          const midA = -Math.PI / 2 + stepIdx * stepAngle;
          const indicatorR = (NUMERIC_INNER_R + NUMERIC_OUTER_R) / 2;
          return (
            <g>
              <circle cx={CX + indicatorR * Math.cos(midA)} cy={CY + indicatorR * Math.sin(midA)}
                r={10} fill="#00e5ff" fillOpacity="0.06" filter="url(#amberGlow)" />
              <circle cx={CX + indicatorR * Math.cos(midA)} cy={CY + indicatorR * Math.sin(midA)}
                r={5} fill="#00e5ff" fillOpacity="0.15"
                className="cog-active-indicator" filter="url(#subtleGlow)" />
            </g>
          );
        })()}

        {/* Validation ring during retries */}
        {validationIntensity > 0 && (() => {
          const valR = PRIMARY_OUTER_R + 6;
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
                    stroke="#f59e0b"
                    strokeWidth={active ? 2.5 : 1}
                    strokeOpacity={active ? validationIntensity * 0.7 : validationIntensity * 0.25}
                    className={active ? "validation-ring-pulse" : ""}
                    filter={active ? "url(#goldGlow)" : undefined} />
                );
              })}
            </g>
          );
        })()}

        {/* Transition ring */}
        {(transitionBurst || retryStutter || hardlockSeize) && (() => {
          const trR = AUTHORITY_OUTER_R + 3;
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
                    stroke={hardlockSeize ? "#8B0000" : retryStutter ? "#f59e0b" : "#00e5ff"}
                    strokeWidth={active ? 2 : 1}
                    strokeOpacity={active ? 0.6 : 0.2}
                    filter={active ? "url(#subtleGlow)" : undefined} />
                );
              })}
            </g>
          );
        })()}

        {/* Phase counter text */}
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
            background: "#060a0f",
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
