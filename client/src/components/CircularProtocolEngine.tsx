import wolfSigilPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";
import { useState, useEffect, useRef } from "react";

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
  1:  "LITERAL OBS",
  2:  "STRUCT INTERR",
  3:  "IDENTITY FRME",
  4:  "VOICE ALIGN",
  5:  "SYMBOLIC SCAN",
  6:  "PATTERN RECOG",
  7:  "IDEOL AUDIT",
  8:  "TRUTH VERIFY",
  9:  "CONTENT INTEG",
  10: "CONTEXT MAP",
  11: "DEPTH PROBE",
  12: "NARRATIVE ARC",
  13: "AGENT PROFILE",
  14: "RISK ASSESS",
  15: "CANON CHECK",
  16: "STRUCT VALID",
  17: "FINAL REVIEW",
  18: "CERT PREP",
  19: "HASH SIGN",
  20: "OUTPUT SEAL",
  21: "RELEASE GATE",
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

const OUTER_COG_R = 224;
const OUTER_COG_INNER_R = 206;
const PHASE_RING_OUTER_R = 200;
const PHASE_RING_INNER_R = 148;
const INNER_CORE_R = 142;
const INNER_IRIS_R = 100;

const OUTER_TEETH_COUNT = 42;
const TOOTH_TOP_WIDTH_FRAC = 0.55;

function getPhaseAngle(index: number): number {
  return (index / TOTAL) * 2 * Math.PI - Math.PI / 2;
}

function buildGearToothPath(cx: number, cy: number, innerR: number, outerR: number, toothCount: number, topWidthFrac: number): string {
  const parts: string[] = [];
  const step = (2 * Math.PI) / toothCount;
  const halfTooth = step * 0.42;
  const halfGap = step * 0.08;
  const topHalf = halfTooth * topWidthFrac;

  for (let i = 0; i < toothCount; i++) {
    const baseAngle = i * step - Math.PI / 2;

    const b1a = baseAngle - halfTooth;
    const t1a = baseAngle - topHalf;
    const t2a = baseAngle + topHalf;
    const b2a = baseAngle + halfTooth;

    const b1x = cx + innerR * Math.cos(b1a);
    const b1y = cy + innerR * Math.sin(b1a);
    const t1x = cx + outerR * Math.cos(t1a);
    const t1y = cy + outerR * Math.sin(t1a);
    const t2x = cx + outerR * Math.cos(t2a);
    const t2y = cy + outerR * Math.sin(t2a);
    const b2x = cx + innerR * Math.cos(b2a);
    const b2y = cy + innerR * Math.sin(b2a);

    if (i === 0) {
      parts.push(`M ${b1x} ${b1y}`);
    } else {
      parts.push(`L ${b1x} ${b1y}`);
    }
    parts.push(`L ${t1x} ${t1y}`);
    parts.push(`L ${t2x} ${t2y}`);
    parts.push(`L ${b2x} ${b2y}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

function buildInnerGearTeeth(cx: number, cy: number, baseR: number, toothHeight: number, count: number): string {
  const parts: string[] = [];
  const step = (2 * Math.PI) / count;
  const halfTooth = step * 0.35;
  const topHalf = halfTooth * 0.6;

  for (let i = 0; i < count; i++) {
    const baseAngle = i * step - Math.PI / 2;
    const outerR = baseR;
    const innerR = baseR - toothHeight;

    const b1a = baseAngle - halfTooth;
    const t1a = baseAngle - topHalf;
    const t2a = baseAngle + topHalf;
    const b2a = baseAngle + halfTooth;

    const b1x = cx + outerR * Math.cos(b1a);
    const b1y = cy + outerR * Math.sin(b1a);
    const t1x = cx + innerR * Math.cos(t1a);
    const t1y = cy + innerR * Math.sin(t1a);
    const t2x = cx + innerR * Math.cos(t2a);
    const t2y = cy + innerR * Math.sin(t2a);
    const b2x = cx + outerR * Math.cos(b2a);
    const b2y = cy + outerR * Math.sin(b2a);

    if (i === 0) parts.push(`M ${b1x} ${b1y}`);
    else parts.push(`L ${b1x} ${b1y}`);
    parts.push(`L ${t1x} ${t1y}`);
    parts.push(`L ${t2x} ${t2y}`);
    parts.push(`L ${b2x} ${b2y}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

interface TransferParticle {
  fromIdx: number;
  toIdx: number;
  startTime: number;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

export default function CircularProtocolEngine({ phaseTimeline, runState, completedCount, size = 480 }: CircularProtocolEngineProps) {
  const scale = size / 480;

  const [transferParticle, setTransferParticle] = useState<TransferParticle | null>(null);
  const [particleProgress, setParticleProgress] = useState<number>(0);
  const [ignitingIdx, setIgnitingIdx] = useState<number | null>(null);
  const prevCompletedRef = useRef<Set<number>>(new Set());
  const prevActiveRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const igniteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [cogRotation, setCogRotation] = useState(0);
  const [cogSnapOffset, setCogSnapOffset] = useState(0);
  const cogRafRef = useRef<number | null>(null);
  const [torquePulse, setTorquePulse] = useState(false);
  const [snapJolt, setSnapJolt] = useState(false);
  const [activeRadialTicks, setActiveRadialTicks] = useState(false);
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const torqueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let startTime: number | null = null;
    const speed = runState === "running" ? 0.012 : runState === "completed" ? 0.003 : 0.005;
    const animate = (now: number) => {
      if (!startTime) startTime = now;
      const elapsed = now - startTime;
      setCogRotation(elapsed * speed);
      cogRafRef.current = requestAnimationFrame(animate);
    };
    cogRafRef.current = requestAnimationFrame(animate);
    return () => {
      if (cogRafRef.current) cancelAnimationFrame(cogRafRef.current);
    };
  }, [runState]);

  useEffect(() => {
    const activePhase = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    const newActiveNum = activePhase ? activePhase.phaseNumber : null;

    if (newActiveNum !== null && newActiveNum !== prevActiveRef.current) {
      setTorquePulse(true);
      setActiveRadialTicks(true);
      setCogSnapOffset(prev => prev + (360 / OUTER_TEETH_COUNT));
      if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
      torqueTimerRef.current = setTimeout(() => setTorquePulse(false), 600);
      if (activeTickTimerRef.current) clearTimeout(activeTickTimerRef.current);
      activeTickTimerRef.current = setTimeout(() => setActiveRadialTicks(false), 800);
      if (snapResetTimerRef.current) clearTimeout(snapResetTimerRef.current);
      snapResetTimerRef.current = setTimeout(() => setCogSnapOffset(0), 300);
    }
    prevActiveRef.current = newActiveNum;
  }, [phaseTimeline]);

  useEffect(() => {
    const currentCompleted = new Set(
      phaseTimeline.filter(p => p.state === "complete").map(p => p.phaseNumber)
    );
    const newlyCompleted: number[] = [];
    currentCompleted.forEach(n => {
      if (!prevCompletedRef.current.has(n)) newlyCompleted.push(n);
    });
    prevCompletedRef.current = currentCompleted;

    if (newlyCompleted.length > 0) {
      setSnapJolt(true);
      setTorquePulse(true);
      setActiveRadialTicks(true);
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
      snapTimerRef.current = setTimeout(() => setSnapJolt(false), 180);
      if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
      torqueTimerRef.current = setTimeout(() => setTorquePulse(false), 600);
      if (activeTickTimerRef.current) clearTimeout(activeTickTimerRef.current);
      activeTickTimerRef.current = setTimeout(() => setActiveRadialTicks(false), 800);

      setCogSnapOffset(prev => prev + (360 / OUTER_TEETH_COUNT));
      if (snapResetTimerRef.current) clearTimeout(snapResetTimerRef.current);
      snapResetTimerRef.current = setTimeout(() => setCogSnapOffset(0), 300);

      if (!transferParticle) {
        const fromPhase = newlyCompleted[0];
        const fromIdx = fromPhase - 1;
        const toIdx = fromPhase % TOTAL;
        setTransferParticle({ fromIdx, toIdx, startTime: performance.now() });
        setParticleProgress(0);
      }
    }
  }, [phaseTimeline]);

  useEffect(() => {
    if (!transferParticle) return;

    const animate = (now: number) => {
      const elapsed = now - transferParticle.startTime;
      const raw = Math.min(elapsed / 500, 1);
      setParticleProgress(raw);

      if (raw < 1) {
        rafRef.current = requestAnimationFrame(animate);
      } else {
        rafRef.current = null;
        const toIdx = transferParticle.toIdx;
        setTransferParticle(null);
        setIgnitingIdx(toIdx);
        igniteTimerRef.current = setTimeout(() => {
          setIgnitingIdx(null);
        }, 400);
      }
    };

    rafRef.current = requestAnimationFrame(animate);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [transferParticle]);

  useEffect(() => {
    return () => {
      if (igniteTimerRef.current) clearTimeout(igniteTimerRef.current);
      if (activeTickTimerRef.current) clearTimeout(activeTickTimerRef.current);
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
      if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
      if (snapResetTimerRef.current) clearTimeout(snapResetTimerRef.current);
    };
  }, []);

  const getPhaseState = (num: number): PhaseState => {
    const entry = phaseTimeline.find(p => p.phaseNumber === num);
    return entry?.state ?? "pending";
  };

  const activePhaseIdx = phaseTimeline.findIndex(p => p.state === "processing" || p.state === "retry");
  const activePhaseNum = activePhaseIdx >= 0 ? phaseTimeline[activePhaseIdx].phaseNumber : null;

  const statusLabel = runState === "idle" || runState === "error"
    ? "DORMANT"
    : runState === "running"
    ? "EXECUTING"
    : runState === "completed"
    ? "CERTIFIED"
    : "HARDLOCKED";

  const statusColor = runState === "completed"
    ? "#B8860B"
    : runState === "running"
    ? "#FFBF00"
    : runState === "hardlocked"
    ? "#8B0000"
    : "rgba(139,115,85,0.30)";

  const containerClass = runState === "idle" || runState === "error"
    ? "engine-idle-breathe"
    : "";

  const sigilStyle: React.CSSProperties = runState === "running"
    ? { filter: "brightness(1.05) saturate(1.2)" }
    : runState === "completed"
    ? { filter: "brightness(0.92) saturate(1.0) drop-shadow(0 0 10px rgba(184,134,11,0.4))" }
    : runState === "hardlocked"
    ? { filter: "brightness(0.4) saturate(0.15) drop-shadow(0 0 14px rgba(139,0,0,0.6))" }
    : { filter: "brightness(0.60) saturate(0.75)" };

  const sigilGlow = runState === "running"
    ? "0 0 36px rgba(255,191,0,0.45), 0 0 18px rgba(255,191,0,0.25), inset 0 0 20px rgba(0,0,0,0.5)"
    : runState === "completed"
    ? "0 0 22px rgba(184,134,11,0.38), inset 0 0 16px rgba(0,0,0,0.5)"
    : runState === "hardlocked"
    ? "0 0 24px rgba(139,0,0,0.50), inset 0 0 16px rgba(0,0,0,0.6)"
    : "0 0 12px rgba(139,115,85,0.08), inset 0 0 24px rgba(0,0,0,0.75)";

  const sigilBorder = runState === "running"
    ? "2px solid rgba(255,191,0,0.60)"
    : runState === "completed"
    ? "2px solid rgba(184,134,11,0.50)"
    : runState === "hardlocked"
    ? "2px solid rgba(139,0,0,0.55)"
    : "2px solid rgba(139,115,85,0.22)";

  let particleX = 0;
  let particleY = 0;

  if (transferParticle) {
    const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
    const fromAngle = getPhaseAngle(transferParticle.fromIdx);
    let toAngle = getPhaseAngle(transferParticle.toIdx);
    if (toAngle <= fromAngle) toAngle += (2 * Math.PI) / TOTAL;
    const particleEased = easeInOut(particleProgress);
    const angle = fromAngle + (toAngle - fromAngle) * particleEased;
    particleX = CX + midR * Math.cos(angle);
    particleY = CY + midR * Math.sin(angle);
  }

  const outerCogPath = buildGearToothPath(CX, CY, OUTER_COG_INNER_R, OUTER_COG_R, OUTER_TEETH_COUNT, TOOTH_TOP_WIDTH_FRAC);

  const meshTeethPath = buildInnerGearTeeth(CX, CY, PHASE_RING_OUTER_R + 6, 8, OUTER_TEETH_COUNT);

  const irisSegments = 12;
  const boltCount = 8;

  return (
    <div
      className={`relative flex items-center justify-center select-none ${containerClass}`}
      style={{ width: size, height: size }}
      data-testid="protocol-engine"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 480 480"
        xmlns="http://www.w3.org/2000/svg"
        style={{ position: "absolute", inset: 0 }}
      >
        <defs>
          <filter id="amberSeamGlow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="deepAmberGlow" x="-150%" y="-150%" width="400%" height="400%">
            <feGaussianBlur stdDeviation="6" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="subtleGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="crimsonBleed" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="torqueFilter" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <radialGradient id="ironSurface" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#2d2d2d" />
            <stop offset="70%" stopColor="#1a1a1a" />
            <stop offset="100%" stopColor="#111111" />
          </radialGradient>
          <radialGradient id="gunmetalSurface" cx="50%" cy="40%" r="55%">
            <stop offset="0%" stopColor="#4a4a4a" />
            <stop offset="50%" stopColor="#3d3d3d" />
            <stop offset="100%" stopColor="#2a2a2a" />
          </radialGradient>
          <radialGradient id="brassSurface" cx="50%" cy="45%" r="50%">
            <stop offset="0%" stopColor="#8B7355" stopOpacity="0.9" />
            <stop offset="60%" stopColor="#6B5B45" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#4a3d2e" stopOpacity="0.5" />
          </radialGradient>
          <radialGradient id="coreAmber" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={runState === "running" ? "#FFBF00" : "#8B7355"} stopOpacity={runState === "running" ? 0.15 : 0.06} />
            <stop offset="100%" stopColor="#1a1a1a" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="brassEdge" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#B8860B" stopOpacity="0.6" />
            <stop offset="50%" stopColor="#8B7355" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#B8860B" stopOpacity="0.6" />
          </linearGradient>
          <linearGradient id="ironEdge" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#4a4a4a" stopOpacity="0.8" />
            <stop offset="50%" stopColor="#3d3d3d" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#4a4a4a" stopOpacity="0.8" />
          </linearGradient>
        </defs>

        <circle cx={CX} cy={CY} r={160} fill="url(#coreAmber)" />

        <g
          className="cog-outer-rotation"
          style={{
            transformOrigin: `${CX}px ${CY}px`,
            transform: `rotate(${(cogRotation + cogSnapOffset) % 360}deg)`,
            transition: cogSnapOffset > 0 ? "transform 0.12s cubic-bezier(0.2, 0, 0.8, 1)" : "none",
          }}
        >
          <path
            d={outerCogPath}
            fill="url(#ironSurface)"
            stroke="#4a4a4a"
            strokeWidth="0.8"
            strokeOpacity="0.6"
          />
          <circle cx={CX} cy={CY} r={OUTER_COG_INNER_R}
            fill="none" stroke="#4a4a4a" strokeWidth="1.2" strokeOpacity="0.5" />
          <circle cx={CX} cy={CY} r={OUTER_COG_INNER_R + 1}
            fill="none" stroke="#B8860B" strokeWidth="0.3" strokeOpacity="0.25" />

          {Array.from({ length: OUTER_TEETH_COUNT }, (_, i) => {
            const angle = (i / OUTER_TEETH_COUNT) * 2 * Math.PI - Math.PI / 2;
            const midR = (OUTER_COG_INNER_R + OUTER_COG_R) / 2;
            const x = CX + midR * Math.cos(angle);
            const y = CY + midR * Math.sin(angle);
            return i % 7 === 0 ? (
              <circle key={`rivet-outer-${i}`} cx={x} cy={y} r={1.5}
                fill="#3d3d3d" stroke="#4a4a4a" strokeWidth="0.5" />
            ) : null;
          })}
        </g>

        <g
          style={{
            transformOrigin: `${CX}px ${CY}px`,
            transform: `rotate(${-(cogRotation * 0.7) % 360}deg)`,
          }}
        >
          <path
            d={meshTeethPath}
            fill="#2d2d2d"
            stroke="#3d3d3d"
            strokeWidth="0.5"
            strokeOpacity="0.4"
          />
        </g>

        <circle cx={CX} cy={CY} r={PHASE_RING_OUTER_R}
          fill="url(#gunmetalSurface)" stroke="#8B7355" strokeWidth="1" strokeOpacity="0.35" />
        <circle cx={CX} cy={CY} r={PHASE_RING_INNER_R}
          fill="#1a1a1a" stroke="#8B7355" strokeWidth="0.8" strokeOpacity="0.3" />

        <circle cx={CX} cy={CY} r={PHASE_RING_OUTER_R - 1}
          fill="none" stroke="#B8860B" strokeWidth="0.3" strokeOpacity="0.15" />
        <circle cx={CX} cy={CY} r={PHASE_RING_INNER_R + 1}
          fill="none" stroke="#B8860B" strokeWidth="0.3" strokeOpacity="0.15" />

        {Array.from({ length: TOTAL }, (_, i) => {
          const angle1 = getPhaseAngle(i);
          const angle2 = getPhaseAngle(i + 1);
          const midAngle = (angle1 + angle2) / 2;
          const num = i + 1;
          const state = getPhaseState(num);
          const isActive = state === "processing" || state === "retry";
          const isComplete = state === "complete";
          const isError = state === "hardlock";
          const isSkipped = state === "skipped";
          const isIgniting = ignitingIdx === i;

          const etchX1o = CX + PHASE_RING_OUTER_R * Math.cos(angle1);
          const etchY1o = CY + PHASE_RING_OUTER_R * Math.sin(angle1);
          const etchX1i = CX + PHASE_RING_INNER_R * Math.cos(angle1);
          const etchY1i = CY + PHASE_RING_INNER_R * Math.sin(angle1);

          const labelR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 + 6;
          const labelX = CX + labelR * Math.cos(midAngle);
          const labelY = CY + labelR * Math.sin(midAngle);
          const labelAngleDeg = (midAngle * 180) / Math.PI;
          const flip = labelAngleDeg > 90 || labelAngleDeg < -90;
          const textRotation = flip ? labelAngleDeg + 180 : labelAngleDeg;

          const sublabelR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 - 8;
          const sublabelX = CX + sublabelR * Math.cos(midAngle);
          const sublabelY = CY + sublabelR * Math.sin(midAngle);

          const indicatorR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 - 20;
          const indX = CX + indicatorR * Math.cos(midAngle);
          const indY = CY + indicatorR * Math.sin(midAngle);

          let etchColor = "#8B7355";
          let etchOpacity = 0.4;
          let etchWidth = 0.8;

          if (isActive) { etchColor = "#FFBF00"; etchOpacity = 0.8; etchWidth = 1.2; }
          if (isComplete) { etchColor = "#B8860B"; etchOpacity = 0.6; etchWidth = 1.0; }
          if (isError) { etchColor = "#8B0000"; etchOpacity = 0.7; etchWidth = 1.0; }

          const nearActive = activePhaseNum !== null &&
            (Math.abs(num - activePhaseNum) <= 1 || (activePhaseNum === 1 && num === 21) || (activePhaseNum === 21 && num === 1));

          if (nearActive && !isActive) {
            etchColor = "#FFBF00";
            etchOpacity = 0.25;
          }

          let segmentFill = "transparent";
          let segmentOpacity = 0;
          if (isActive) { segmentFill = "#FFBF00"; segmentOpacity = 0.12; }
          if (isComplete) { segmentFill = "#B8860B"; segmentOpacity = 0.06; }
          if (isError) { segmentFill = "#8B0000"; segmentOpacity = 0.1; }
          if (isIgniting) { segmentFill = "#FFBF00"; segmentOpacity = 0.18; }

          const segArc1 = angle1 + 0.005;
          const segArc2 = angle2 - 0.005;

          const so1x = CX + (PHASE_RING_OUTER_R - 2) * Math.cos(segArc1);
          const so1y = CY + (PHASE_RING_OUTER_R - 2) * Math.sin(segArc1);
          const so2x = CX + (PHASE_RING_OUTER_R - 2) * Math.cos(segArc2);
          const so2y = CY + (PHASE_RING_OUTER_R - 2) * Math.sin(segArc2);
          const si1x = CX + (PHASE_RING_INNER_R + 2) * Math.cos(segArc2);
          const si1y = CY + (PHASE_RING_INNER_R + 2) * Math.sin(segArc2);
          const si2x = CX + (PHASE_RING_INNER_R + 2) * Math.cos(segArc1);
          const si2y = CY + (PHASE_RING_INNER_R + 2) * Math.sin(segArc1);

          const segPath = `M ${so1x} ${so1y} A ${PHASE_RING_OUTER_R - 2} ${PHASE_RING_OUTER_R - 2} 0 0 1 ${so2x} ${so2y} L ${si1x} ${si1y} A ${PHASE_RING_INNER_R + 2} ${PHASE_RING_INNER_R + 2} 0 0 0 ${si2x} ${si2y} Z`;

          return (
            <g key={`phase-seg-${num}`}>
              {segmentOpacity > 0 && (
                <path
                  d={segPath}
                  fill={segmentFill}
                  fillOpacity={segmentOpacity}
                  filter={isActive || isIgniting ? "url(#amberSeamGlow)" : undefined}
                  className={isActive ? "cog-active-segment" : ""}
                />
              )}

              <line
                x1={etchX1o} y1={etchY1o} x2={etchX1i} y2={etchY1i}
                stroke={etchColor} strokeOpacity={etchOpacity} strokeWidth={etchWidth}
                filter={isActive || nearActive ? "url(#subtleGlow)" : undefined}
              />

              <text
                x={labelX} y={labelY}
                textAnchor="middle" dominantBaseline="middle"
                fontSize={isActive ? "8.5" : "7.5"}
                fontFamily="'Orbitron', monospace"
                fontWeight={isActive ? "700" : "500"}
                fill={isActive ? "#FFBF00" : isComplete ? "#B8860B" : isError ? "#8B0000" : isSkipped ? "#3d3d3d" : "#8B7355"}
                fillOpacity={isActive ? 1.0 : isComplete ? 0.8 : isSkipped ? 0.3 : 0.55}
                letterSpacing="0.5"
                transform={`rotate(${textRotation}, ${labelX}, ${labelY})`}
                filter={isActive ? "url(#amberSeamGlow)" : undefined}
              >
                {ROMAN[num]}
              </text>

              <text
                x={sublabelX} y={sublabelY}
                textAnchor="middle" dominantBaseline="middle"
                fontSize="3.5"
                fontFamily="'JetBrains Mono', monospace"
                fill={isActive ? "#FFBF00" : isComplete ? "#B8860B" : isError ? "#8B0000" : "#6B5B45"}
                fillOpacity={isActive ? 0.7 : isComplete ? 0.5 : 0.3}
                letterSpacing="0.2"
                transform={`rotate(${textRotation}, ${sublabelX}, ${sublabelY})`}
              >
                {PHASE_LABELS[num]}
              </text>

              {isComplete && (
                <circle cx={indX} cy={indY} r={3}
                  fill="#B8860B" fillOpacity="0.6"
                  stroke="#B8860B" strokeWidth="0.5" strokeOpacity="0.3" />
              )}
              {isActive && (
                <>
                  <circle cx={indX} cy={indY} r={4}
                    fill="#FFBF00" fillOpacity="0.8"
                    filter="url(#deepAmberGlow)"
                    className="cog-active-indicator" />
                  <circle cx={indX} cy={indY} r={2}
                    fill="#fff" fillOpacity="0.9" />
                </>
              )}
              {isError && (
                <circle cx={indX} cy={indY} r={3.5}
                  fill="#8B0000" fillOpacity="0.7"
                  filter="url(#crimsonBleed)" />
              )}
              {isIgniting && (
                <circle cx={indX} cy={indY} r={5}
                  fill="#FFBF00" fillOpacity="0.6"
                  filter="url(#deepAmberGlow)"
                  className="cog-ignite-flash" />
              )}
            </g>
          );
        })}

        {activePhaseNum !== null && activeRadialTicks && (() => {
          const midAngle = getPhaseAngle(activePhaseNum - 1) + (Math.PI / TOTAL);
          const tickCount = 5;
          return Array.from({ length: tickCount }, (_, i) => {
            const spread = ((i - 2) / 4) * 0.06;
            const a = midAngle + spread;
            const r1 = PHASE_RING_OUTER_R + 2;
            const r2 = PHASE_RING_OUTER_R + 8 + i * 2;
            return (
              <line key={`radial-tick-${i}`}
                x1={CX + r1 * Math.cos(a)} y1={CY + r1 * Math.sin(a)}
                x2={CX + r2 * Math.cos(a)} y2={CY + r2 * Math.sin(a)}
                stroke="#FFBF00" strokeOpacity={0.5 - i * 0.08} strokeWidth="0.8"
                className="cog-radial-tick"
                style={{ animationDelay: `${i * 40}ms` }}
              />
            );
          });
        })()}

        {completedCount > 0 && (() => {
          const r = PHASE_RING_OUTER_R + 3;
          const startA = -Math.PI / 2;
          const endA = startA + (completedCount / TOTAL) * 2 * Math.PI;
          const large = completedCount / TOTAL > 0.5 ? 1 : 0;
          const x1 = CX + r * Math.cos(startA);
          const y1 = CY + r * Math.sin(startA);
          const x2 = CX + r * Math.cos(endA);
          const y2 = CY + r * Math.sin(endA);
          return (
            <path
              d={`M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`}
              fill="none"
              stroke={runState === "completed" ? "#B8860B" : "#FFBF00"}
              strokeOpacity={runState === "completed" ? 0.5 : 0.35}
              strokeWidth="2.5"
              strokeLinecap="round"
              filter="url(#subtleGlow)"
            />
          );
        })()}

        <circle cx={CX} cy={CY} r={INNER_CORE_R}
          fill="url(#ironSurface)" stroke="#8B7355" strokeWidth="1.2" strokeOpacity="0.4" />
        <circle cx={CX} cy={CY} r={INNER_CORE_R - 2}
          fill="none" stroke="#4a4a4a" strokeWidth="0.5" strokeOpacity="0.3" />

        {Array.from({ length: irisSegments }, (_, i) => {
          const angle1 = (i / irisSegments) * 2 * Math.PI - Math.PI / 2;
          const angle2 = ((i + 0.7) / irisSegments) * 2 * Math.PI - Math.PI / 2;
          const innerR = INNER_IRIS_R + 2;
          const outerR = INNER_CORE_R - 4;

          const o1x = CX + outerR * Math.cos(angle1);
          const o1y = CY + outerR * Math.sin(angle1);
          const o2x = CX + outerR * Math.cos(angle2);
          const o2y = CY + outerR * Math.sin(angle2);
          const i2x = CX + innerR * Math.cos(angle2);
          const i2y = CY + innerR * Math.sin(angle2);
          const i1x = CX + innerR * Math.cos(angle1);
          const i1y = CY + innerR * Math.sin(angle1);

          return (
            <g key={`iris-${i}`}>
              <path
                d={`M ${o1x} ${o1y} A ${outerR} ${outerR} 0 0 1 ${o2x} ${o2y} L ${i2x} ${i2y} A ${innerR} ${innerR} 0 0 0 ${i1x} ${i1y} Z`}
                fill="#2d2d2d"
                stroke="#4a4a4a"
                strokeWidth="0.5"
                strokeOpacity="0.5"
              />
              <line
                x1={o1x} y1={o1y} x2={i1x} y2={i1y}
                stroke="#3d3d3d" strokeWidth="0.8" strokeOpacity="0.4"
              />
            </g>
          );
        })}

        {Array.from({ length: boltCount }, (_, i) => {
          const angle = (i / boltCount) * 2 * Math.PI - Math.PI / 2;
          const boltR = INNER_CORE_R - 8;
          const bx = CX + boltR * Math.cos(angle);
          const by = CY + boltR * Math.sin(angle);
          return (
            <g key={`bolt-${i}`}>
              <circle cx={bx} cy={by} r={3} fill="#2d2d2d" stroke="#4a4a4a" strokeWidth="0.8" />
              <circle cx={bx} cy={by} r={1.5} fill="#3d3d3d" />
              <line
                x1={bx - 1} y1={by - 1} x2={bx + 1} y2={by + 1}
                stroke="#4a4a4a" strokeWidth="0.6" strokeOpacity="0.6"
              />
            </g>
          );
        })}

        {Array.from({ length: 24 }, (_, i) => {
          const angle = (i / 24) * 2 * Math.PI - Math.PI / 2;
          const r1 = INNER_IRIS_R + 3;
          const r2 = INNER_IRIS_R + (i % 4 === 0 ? 12 : 7);
          const x1 = CX + r1 * Math.cos(angle);
          const y1 = CY + r1 * Math.sin(angle);
          const x2 = CX + r2 * Math.cos(angle);
          const y2 = CY + r2 * Math.sin(angle);
          return (
            <line key={`ratchet-${i}`}
              x1={x1} y1={y1} x2={x2} y2={y2}
              stroke="#4a4a4a" strokeWidth={i % 4 === 0 ? 0.8 : 0.4} strokeOpacity={i % 4 === 0 ? 0.5 : 0.25}
            />
          );
        })}

        <circle cx={CX} cy={CY} r={INNER_IRIS_R}
          fill="none" stroke="#8B7355" strokeWidth="0.8" strokeOpacity="0.3" />

        {runState === "running" && (
          <circle cx={CX} cy={CY} r={INNER_IRIS_R + 1}
            fill="none" stroke="#FFBF00" strokeWidth="0.5" strokeOpacity="0.2"
            strokeDasharray="3 5"
            className={torquePulse ? "cog-torque-pulse" : ""}
          />
        )}

        {activePhaseNum !== null && (() => {
          const midAngle = getPhaseAngle(activePhaseNum - 1) + (Math.PI / TOTAL);
          const startR = PHASE_RING_INNER_R;
          const endR = INNER_CORE_R;
          const sx = CX + startR * Math.cos(midAngle);
          const sy = CY + startR * Math.sin(midAngle);
          const ex = CX + endR * Math.cos(midAngle);
          const ey = CY + endR * Math.sin(midAngle);
          return (
            <>
              <line x1={sx} y1={sy} x2={ex} y2={ey}
                stroke="#FFBF00" strokeOpacity="0.15" strokeWidth="1.5" />
              <line x1={sx} y1={sy} x2={ex} y2={ey}
                stroke="#FFBF00" strokeOpacity="0.45" strokeWidth="0.6"
                strokeDasharray="3 4" className="cog-active-link" />
            </>
          );
        })()}

        {transferParticle && (
          <g>
            <circle cx={particleX} cy={particleY} r={8}
              fill="#FFBF00" fillOpacity={0.1} />
            <circle cx={particleX} cy={particleY} r={4}
              fill="#FFBF00" fillOpacity="0.85"
              stroke="#fff" strokeOpacity="0.4" strokeWidth="0.6"
              filter="url(#deepAmberGlow)" />
          </g>
        )}

        {phaseTimeline.filter(p => p.state === "complete").map(p => {
          const nextNum = p.phaseNumber + 1;
          const nextEntry = phaseTimeline.find(e => e.phaseNumber === nextNum);
          if (!nextEntry) return null;
          const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
          const a1 = getPhaseAngle(p.phaseNumber - 1) + (Math.PI / TOTAL);
          const a2 = getPhaseAngle(nextNum - 1) + (Math.PI / TOTAL);
          const x1 = CX + midR * Math.cos(a1);
          const y1 = CY + midR * Math.sin(a1);
          const x2 = CX + midR * Math.cos(a2);
          const y2 = CY + midR * Math.sin(a2);
          return (
            <path key={`arc-${p.phaseNumber}`}
              d={`M ${x1} ${y1} A ${midR} ${midR} 0 0 1 ${x2} ${y2}`}
              fill="none"
              stroke="#B8860B"
              strokeOpacity="0.25"
              strokeWidth="1"
            />
          );
        })}

        <text x={CX} y={CY + INNER_CORE_R + 18}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="8"
          fontFamily="'Orbitron', monospace"
          fill={statusColor}
          fillOpacity="0.92"
          letterSpacing="3"
          data-testid="engine-status"
        >
          {statusLabel}
        </text>

        {runState === "running" && (
          <text x={CX} y={CY - INNER_CORE_R - 12}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize="7"
            fontFamily="'Orbitron', monospace"
            fill="#FFBF00"
            fillOpacity="0.60"
            letterSpacing="2"
          >
            {completedCount} / {TOTAL}
          </text>
        )}

        {([
          { label: "SYMBOLIC",   angle: -135 },
          { label: "STRUCTURAL", angle:  -45 },
          { label: "IDENTITY",   angle:   45 },
          { label: "AUDIT",      angle:  135 },
        ]).map(({ label, angle }) => {
          const rad = (angle - 90) * (Math.PI / 180);
          const x = CX + (OUTER_COG_R + 12) * Math.cos(rad);
          const y = CY + (OUTER_COG_R + 12) * Math.sin(rad);
          return (
            <text key={label} x={x} y={y}
              textAnchor="middle" dominantBaseline="middle"
              fontSize="7" fontFamily="'Orbitron', monospace"
              fill="#8B7355" fillOpacity="0.35" letterSpacing="1.5">
              {label}
            </text>
          );
        })}
      </svg>

      <div
        className="relative z-10"
        style={{
          width: SIGIL_RADIUS * 2 * scale,
          height: SIGIL_RADIUS * 2 * scale,
          borderRadius: "50%",
          overflow: "hidden",
          WebkitMaskImage: "radial-gradient(circle, #fff 100%, transparent 100%)",
          maskImage: "radial-gradient(circle, #fff 100%, transparent 100%)",
          border: sigilBorder,
          boxShadow: sigilGlow,
          transform: torquePulse ? "scale(0.97)" : "scale(1)",
          transition: "transform 0.15s cubic-bezier(0.4, 0, 0.2, 1)",
        }}
        data-testid="engine-sigil"
      >
        <img
          src={wolfSigilPath}
          alt="Resonance Engine Core"
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "center 25%",
            ...sigilStyle,
            transition: "filter 0.8s ease",
          }}
        />

        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "50%",
            background: runState === "running"
              ? "radial-gradient(circle at 50% 50%, transparent 45%, rgba(6,10,15,0.45) 100%)"
              : "radial-gradient(circle at 50% 50%, transparent 38%, rgba(6,10,15,0.65) 100%)",
            pointerEvents: "none",
          }}
        />
      </div>
    </div>
  );
}
