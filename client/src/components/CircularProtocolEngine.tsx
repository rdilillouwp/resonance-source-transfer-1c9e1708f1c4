import wolfSigilPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";
import { useState, useEffect, useRef, useMemo } from "react";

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

const OUTER_GEAR_OUTER_R = 230;
const OUTER_GEAR_INNER_R = 208;
const OUTER_TEETH = 24;

const PHASE_RING_OUTER_R = 200;
const PHASE_RING_INNER_R = 148;
const INNER_CORE_R = 142;
const INNER_IRIS_R = 100;

interface GearDef {
  cx: number;
  cy: number;
  bodyR: number;
  toothR: number;
  teeth: number;
  speedMul: number;
  layer: "deep" | "mid" | "top";
  spokeCount: number;
}

const INNER_GEARS: GearDef[] = [
  { cx: 240, cy: 240, bodyR: 38, toothR: 48, teeth: 16, speedMul: 1.0, layer: "mid", spokeCount: 8 },
  { cx: 198, cy: 200, bodyR: 24, toothR: 32, teeth: 12, speedMul: -1.33, layer: "top", spokeCount: 6 },
  { cx: 282, cy: 208, bodyR: 22, toothR: 29, teeth: 10, speedMul: -1.6, layer: "top", spokeCount: 5 },
  { cx: 218, cy: 278, bodyR: 20, toothR: 27, teeth: 10, speedMul: -1.6, layer: "top", spokeCount: 5 },
  { cx: 270, cy: 268, bodyR: 18, toothR: 24, teeth: 8, speedMul: 2.0, layer: "top", spokeCount: 4 },
  { cx: 205, cy: 240, bodyR: 14, toothR: 19, teeth: 8, speedMul: 2.0, layer: "mid", spokeCount: 4 },
  { cx: 258, cy: 230, bodyR: 12, toothR: 17, teeth: 6, speedMul: -2.67, layer: "mid", spokeCount: 3 },
];

const SAT_GEARS: GearDef[] = [
  { cx: 0, cy: 0, bodyR: 38, toothR: 50, teeth: 16, speedMul: -1.5, layer: "mid", spokeCount: 6 },
  { cx: 0, cy: 0, bodyR: 34, toothR: 45, teeth: 14, speedMul: -1.71, layer: "mid", spokeCount: 5 },
  { cx: 0, cy: 0, bodyR: 30, toothR: 40, teeth: 12, speedMul: -2.0, layer: "mid", spokeCount: 4 },
];
const SAT_ANGLES_DEG = [35, 155, 275];
const SAT_DIST = 255;

const DEEP_GEARS: GearDef[] = [
  { cx: 175, cy: 175, bodyR: 50, toothR: 62, teeth: 20, speedMul: 0.3, layer: "deep", spokeCount: 8 },
  { cx: 310, cy: 280, bodyR: 45, toothR: 56, teeth: 18, speedMul: -0.35, layer: "deep", spokeCount: 7 },
  { cx: 240, cy: 320, bodyR: 35, toothR: 44, teeth: 14, speedMul: 0.4, layer: "deep", spokeCount: 5 },
];

function getPhaseAngle(index: number): number {
  return (index / TOTAL) * 2 * Math.PI - Math.PI / 2;
}

function buildGearPath(cx: number, cy: number, innerR: number, outerR: number, toothCount: number): string {
  const parts: string[] = [];
  const step = (2 * Math.PI) / toothCount;
  const halfTooth = step * 0.40;
  const topHalf = halfTooth * 0.48;

  for (let i = 0; i < toothCount; i++) {
    const baseAngle = i * step - Math.PI / 2;
    const b1a = baseAngle - halfTooth;
    const t1a = baseAngle - topHalf;
    const t2a = baseAngle + topHalf;
    const b2a = baseAngle + halfTooth;

    const b1x = cx + innerR * Math.cos(b1a), b1y = cy + innerR * Math.sin(b1a);
    const t1x = cx + outerR * Math.cos(t1a), t1y = cy + outerR * Math.sin(t1a);
    const t2x = cx + outerR * Math.cos(t2a), t2y = cy + outerR * Math.sin(t2a);
    const b2x = cx + innerR * Math.cos(b2a), b2y = cy + innerR * Math.sin(b2a);

    if (i === 0) parts.push(`M ${b1x} ${b1y}`);
    else parts.push(`L ${b1x} ${b1y}`);
    parts.push(`L ${t1x} ${t1y}`, `L ${t2x} ${t2y}`, `L ${b2x} ${b2y}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

interface TransferParticle { fromIdx: number; toIdx: number; startTime: number; }
function easeInOut(t: number): number { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; }

function GearComponent({ gear, rotation, gradId, strokeColor, highlightOpacity }: {
  gear: GearDef; rotation: number; gradId: string; strokeColor: string; highlightOpacity: number;
}) {
  const path = useMemo(() => buildGearPath(0, 0, gear.bodyR, gear.toothR, gear.teeth), [gear]);
  const rot = (rotation * gear.speedMul) % 360;

  return (
    <g style={{
      transform: `translate(${gear.cx}px, ${gear.cy}px) rotate(${rot}deg)`,
      transformOrigin: "0px 0px",
    }}>
      <path d={path} fill={`url(#${gradId})`} stroke={strokeColor} strokeWidth="1.8" />
      <path d={path} fill="none" stroke="#F0E0B0" strokeWidth="0.5" strokeOpacity={highlightOpacity} />

      <circle cx={0} cy={0} r={gear.bodyR} fill="none" stroke={strokeColor} strokeWidth="1.5" strokeOpacity="0.7" />

      {Array.from({ length: gear.spokeCount }, (_, i) => {
        const a = (i / gear.spokeCount) * 2 * Math.PI;
        const r1 = 7;
        const r2 = gear.bodyR - 3;
        return (
          <line key={i}
            x1={r1 * Math.cos(a)} y1={r1 * Math.sin(a)}
            x2={r2 * Math.cos(a)} y2={r2 * Math.sin(a)}
            stroke={strokeColor} strokeWidth="2" strokeOpacity="0.6" />
        );
      })}

      {gear.spokeCount >= 5 && Array.from({ length: gear.spokeCount }, (_, i) => {
        const a = (i / gear.spokeCount) * 2 * Math.PI;
        const holeR_dist = gear.bodyR * 0.6;
        const hx = holeR_dist * Math.cos(a);
        const hy = holeR_dist * Math.sin(a);
        return (
          <circle key={`h${i}`} cx={hx} cy={hy} r={gear.bodyR * 0.12}
            fill="#0D0B07" stroke={strokeColor} strokeWidth="0.6" strokeOpacity="0.5" />
        );
      })}

      <circle cx={0} cy={0} r={8} fill={`url(#hubGrad)`} stroke="#C9A84C" strokeWidth="1.2" />
      <circle cx={0} cy={0} r={4} fill="#1A1510" stroke="#8B7330" strokeWidth="1" />
      <line x1={-2.5} y1={0} x2={2.5} y2={0} stroke="#A08535" strokeWidth="0.8" />
      <line x1={0} y1={-2.5} x2={0} y2={2.5} stroke="#A08535" strokeWidth="0.8" />
    </g>
  );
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
      setCogRotation((now - startTime) * speed);
      cogRafRef.current = requestAnimationFrame(animate);
    };
    cogRafRef.current = requestAnimationFrame(animate);
    return () => { if (cogRafRef.current) cancelAnimationFrame(cogRafRef.current); };
  }, [runState]);

  useEffect(() => {
    const activePhase = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    const newActiveNum = activePhase ? activePhase.phaseNumber : null;
    if (newActiveNum !== null && newActiveNum !== prevActiveRef.current) {
      setTorquePulse(true);
      setActiveRadialTicks(true);
      setCogSnapOffset(prev => prev + (360 / OUTER_TEETH));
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
    const currentCompleted = new Set(phaseTimeline.filter(p => p.state === "complete").map(p => p.phaseNumber));
    const newlyCompleted: number[] = [];
    currentCompleted.forEach(n => { if (!prevCompletedRef.current.has(n)) newlyCompleted.push(n); });
    prevCompletedRef.current = currentCompleted;
    if (newlyCompleted.length > 0) {
      setSnapJolt(true); setTorquePulse(true); setActiveRadialTicks(true);
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
      snapTimerRef.current = setTimeout(() => setSnapJolt(false), 180);
      if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
      torqueTimerRef.current = setTimeout(() => setTorquePulse(false), 600);
      if (activeTickTimerRef.current) clearTimeout(activeTickTimerRef.current);
      activeTickTimerRef.current = setTimeout(() => setActiveRadialTicks(false), 800);
      setCogSnapOffset(prev => prev + (360 / OUTER_TEETH));
      if (snapResetTimerRef.current) clearTimeout(snapResetTimerRef.current);
      snapResetTimerRef.current = setTimeout(() => setCogSnapOffset(0), 300);
      if (!transferParticle) {
        const fromPhase = newlyCompleted[0];
        setTransferParticle({ fromIdx: fromPhase - 1, toIdx: fromPhase % TOTAL, startTime: performance.now() });
        setParticleProgress(0);
      }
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
        const toIdx = transferParticle.toIdx;
        setTransferParticle(null);
        setIgnitingIdx(toIdx);
        igniteTimerRef.current = setTimeout(() => setIgnitingIdx(null), 400);
      }
    };
    rafRef.current = requestAnimationFrame(animate);
    return () => { if (rafRef.current !== null) cancelAnimationFrame(rafRef.current); };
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

  const statusLabel = runState === "idle" || runState === "error" ? "DORMANT"
    : runState === "running" ? "EXECUTING"
    : runState === "completed" ? "CERTIFIED" : "HARDLOCKED";

  const statusColor = runState === "completed" ? "#D4AF37"
    : runState === "running" ? "#C9A84C"
    : runState === "hardlocked" ? "#8B0000" : "rgba(160,120,64,0.35)";

  const containerClass = runState === "idle" || runState === "error" ? "engine-idle-breathe" : "";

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

  let particleX = 0, particleY = 0;
  if (transferParticle) {
    const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
    const fromAngle = getPhaseAngle(transferParticle.fromIdx);
    let toAngle = getPhaseAngle(transferParticle.toIdx);
    if (toAngle <= fromAngle) toAngle += (2 * Math.PI) / TOTAL;
    const angle = fromAngle + (toAngle - fromAngle) * easeInOut(particleProgress);
    particleX = CX + midR * Math.cos(angle);
    particleY = CY + midR * Math.sin(angle);
  }

  const outerGearPath = useMemo(() => buildGearPath(CX, CY, OUTER_GEAR_INNER_R, OUTER_GEAR_OUTER_R, OUTER_TEETH), []);
  const mainRotDeg = (cogRotation + cogSnapOffset) % 360;

  return (
    <div
      className={`relative flex items-center justify-center select-none ${containerClass}`}
      style={{ width: size, height: size }}
      data-testid="protocol-engine"
    >
      <svg width={size} height={size} viewBox="0 0 480 480" xmlns="http://www.w3.org/2000/svg"
        style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
        <defs>
          <filter id="amberSeamGlow" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="deepAmberGlow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="subtleGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="1.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="crimsonBleed" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="gearShadow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="1" dy="2" stdDeviation="3" floodColor="#000000" floodOpacity="0.7" />
          </filter>
          <filter id="deepShadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="1" stdDeviation="2" floodColor="#000000" floodOpacity="0.5" />
          </filter>

          <radialGradient id="gearBrass" cx="40%" cy="35%" r="70%">
            <stop offset="0%" stopColor="#D4B85C" />
            <stop offset="20%" stopColor="#C9A84C" />
            <stop offset="50%" stopColor="#A08535" />
            <stop offset="80%" stopColor="#7B6B30" />
            <stop offset="100%" stopColor="#5C4A25" />
          </radialGradient>
          <radialGradient id="gearGold" cx="45%" cy="40%" r="65%">
            <stop offset="0%" stopColor="#E8D5A0" />
            <stop offset="15%" stopColor="#D4AF37" />
            <stop offset="45%" stopColor="#B89840" />
            <stop offset="75%" stopColor="#8B7330" />
            <stop offset="100%" stopColor="#5C4A25" />
          </radialGradient>
          <radialGradient id="gearDarkBrass" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="#8B7330" />
            <stop offset="40%" stopColor="#6B5A28" />
            <stop offset="80%" stopColor="#4A3D1C" />
            <stop offset="100%" stopColor="#2E2512" />
          </radialGradient>
          <radialGradient id="gearDeep" cx="50%" cy="50%" r="60%">
            <stop offset="0%" stopColor="#5C4A25" stopOpacity="0.6" />
            <stop offset="50%" stopColor="#3D3118" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#1A1510" stopOpacity="0.4" />
          </radialGradient>
          <linearGradient id="hubGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D4AF37" />
            <stop offset="50%" stopColor="#8B7330" />
            <stop offset="100%" stopColor="#3D3118" />
          </linearGradient>
          <radialGradient id="phaseRingFill" cx="50%" cy="50%" r="52%">
            <stop offset="0%" stopColor="#352C1F" />
            <stop offset="60%" stopColor="#2A231A" />
            <stop offset="100%" stopColor="#1A1510" />
          </radialGradient>
          <radialGradient id="coreAmber" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={runState === "running" ? "#C9A84C" : "#5C4A25"} stopOpacity={runState === "running" ? 0.12 : 0.04} />
            <stop offset="100%" stopColor="#0D0B07" stopOpacity="0" />
          </radialGradient>

          <clipPath id="innerCoreClip">
            <circle cx={CX} cy={CY} r={INNER_CORE_R - 2} />
          </clipPath>
        </defs>

        <circle cx={CX} cy={CY} r={238} fill="url(#coreAmber)" />

        {DEEP_GEARS.map((g, i) => (
          <GearComponent key={`deep-${i}`} gear={g} rotation={cogRotation}
            gradId="gearDeep" strokeColor="#3D3118" highlightOpacity={0.08} />
        ))}

        {SAT_GEARS.map((sat, si) => {
          const aRad = (SAT_ANGLES_DEG[si] * Math.PI) / 180;
          const positioned = { ...sat, cx: CX + SAT_DIST * Math.cos(aRad), cy: CY + SAT_DIST * Math.sin(aRad) };
          return (
            <g key={`sat-${si}`} filter="url(#gearShadow)">
              <GearComponent gear={positioned} rotation={cogRotation}
                gradId={si === 0 ? "gearBrass" : si === 1 ? "gearGold" : "gearDarkBrass"}
                strokeColor="#8B7330" highlightOpacity={0.25} />
            </g>
          );
        })}

        <g className="cog-outer-rotation" filter="url(#gearShadow)"
          style={{
            transformOrigin: `${CX}px ${CY}px`,
            transform: `rotate(${mainRotDeg}deg)`,
            transition: cogSnapOffset > 0 ? "transform 0.12s cubic-bezier(0.2, 0, 0.8, 1)" : "none",
          }}>
          <path d={outerGearPath} fill="url(#gearBrass)" stroke="#8B7330" strokeWidth="2" />
          <path d={outerGearPath} fill="none" stroke="#F0E0B0" strokeWidth="0.6" strokeOpacity="0.2" />
          <circle cx={CX} cy={CY} r={OUTER_GEAR_INNER_R} fill="none" stroke="#A08535" strokeWidth="2.5" strokeOpacity="0.7" />

          {Array.from({ length: OUTER_TEETH }, (_, i) => {
            const angle = (i / OUTER_TEETH) * 2 * Math.PI - Math.PI / 2;
            const midR = (OUTER_GEAR_INNER_R + OUTER_GEAR_OUTER_R) / 2;
            const x = CX + midR * Math.cos(angle);
            const y = CY + midR * Math.sin(angle);
            return i % 4 === 0 ? (
              <g key={`rivet-${i}`}>
                <circle cx={x} cy={y} r={3.5} fill="#5C4A25" stroke="#A08535" strokeWidth="1" />
                <circle cx={x} cy={y} r={1.5} fill="#8B7330" />
              </g>
            ) : null;
          })}
        </g>

        <circle cx={CX} cy={CY} r={PHASE_RING_OUTER_R}
          fill="url(#phaseRingFill)" stroke="#A08535" strokeWidth="1.8" strokeOpacity="0.6" />
        <circle cx={CX} cy={CY} r={PHASE_RING_INNER_R}
          fill="none" stroke="#A08535" strokeWidth="1.5" strokeOpacity="0.5" />

        {Array.from({ length: 84 }, (_, i) => {
          const angle = (i / 84) * 2 * Math.PI - Math.PI / 2;
          const isMajor = i % 4 === 0;
          const r1 = PHASE_RING_OUTER_R - 3;
          const r2 = PHASE_RING_OUTER_R - (isMajor ? 10 : 6);
          return (
            <line key={`tick-${i}`}
              x1={CX + r1 * Math.cos(angle)} y1={CY + r1 * Math.sin(angle)}
              x2={CX + r2 * Math.cos(angle)} y2={CY + r2 * Math.sin(angle)}
              stroke="#A08535" strokeWidth={isMajor ? 0.8 : 0.35}
              strokeOpacity={isMajor ? 0.5 : 0.25} />
          );
        })}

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

          let etchColor = "#A08535", etchOpacity = 0.5, etchWidth = 0.8;
          if (isActive) { etchColor = "#D4AF37"; etchOpacity = 0.85; etchWidth = 1.5; }
          if (isComplete) { etchColor = "#C9A84C"; etchOpacity = 0.65; etchWidth = 1.0; }
          if (isError) { etchColor = "#8B0000"; etchOpacity = 0.75; etchWidth = 1.2; }

          const nearActive = activePhaseNum !== null &&
            (Math.abs(num - activePhaseNum) <= 1 || (activePhaseNum === 1 && num === 21) || (activePhaseNum === 21 && num === 1));
          if (nearActive && !isActive) { etchColor = "#D4AF37"; etchOpacity = 0.35; }

          let segmentFill = "transparent", segmentOpacity = 0;
          if (isActive) { segmentFill = "#D4AF37"; segmentOpacity = 0.12; }
          if (isComplete) { segmentFill = "#C9A84C"; segmentOpacity = 0.06; }
          if (isError) { segmentFill = "#8B0000"; segmentOpacity = 0.10; }
          if (isIgniting) { segmentFill = "#D4AF37"; segmentOpacity = 0.18; }

          const segArc1 = angle1 + 0.005, segArc2 = angle2 - 0.005;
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
                <path d={segPath} fill={segmentFill} fillOpacity={segmentOpacity}
                  filter={isActive || isIgniting ? "url(#amberSeamGlow)" : undefined}
                  className={isActive ? "cog-active-segment" : ""} />
              )}
              <line x1={etchX1o} y1={etchY1o} x2={etchX1i} y2={etchY1i}
                stroke={etchColor} strokeOpacity={etchOpacity} strokeWidth={etchWidth}
                filter={isActive || nearActive ? "url(#subtleGlow)" : undefined} />
              <text x={labelX} y={labelY} textAnchor="middle" dominantBaseline="middle"
                fontSize={isActive ? "9" : "8"}
                fontFamily="'Cinzel', 'Georgia', serif"
                fontWeight={isActive ? "700" : "500"}
                fill={isActive ? "#F0E0B0" : isComplete ? "#C9A84C" : isError ? "#8B0000" : isSkipped ? "#3D3425" : "#A08535"}
                fillOpacity={isActive ? 1.0 : isComplete ? 0.85 : isSkipped ? 0.25 : 0.65}
                letterSpacing="0.8"
                transform={`rotate(${textRotation}, ${labelX}, ${labelY})`}
                filter={isActive ? "url(#amberSeamGlow)" : undefined}>
                {ROMAN[num]}
              </text>
              <text x={sublabelX} y={sublabelY} textAnchor="middle" dominantBaseline="middle"
                fontSize="3.2" fontFamily="'JetBrains Mono', monospace"
                fill={isActive ? "#D4AF37" : isComplete ? "#C9A84C" : isError ? "#8B0000" : "#8B7330"}
                fillOpacity={isActive ? 0.75 : isComplete ? 0.55 : 0.35}
                letterSpacing="0.2"
                transform={`rotate(${textRotation}, ${sublabelX}, ${sublabelY})`}>
                {PHASE_LABELS[num]}
              </text>
              {isComplete && (
                <circle cx={indX} cy={indY} r={3} fill="#C9A84C" fillOpacity="0.65"
                  stroke="#D4AF37" strokeWidth="0.5" strokeOpacity="0.4" />
              )}
              {isActive && (
                <>
                  <circle cx={indX} cy={indY} r={4.5} fill="#D4AF37" fillOpacity="0.7"
                    filter="url(#deepAmberGlow)" className="cog-active-indicator" />
                  <circle cx={indX} cy={indY} r={2} fill="#F0E0B0" fillOpacity="0.9" />
                </>
              )}
              {isError && (
                <circle cx={indX} cy={indY} r={3.5} fill="#8B0000" fillOpacity="0.7"
                  filter="url(#crimsonBleed)" />
              )}
              {isIgniting && (
                <circle cx={indX} cy={indY} r={5.5} fill="#D4AF37" fillOpacity="0.6"
                  filter="url(#deepAmberGlow)" className="cog-ignite-flash" />
              )}
            </g>
          );
        })}

        {activePhaseNum !== null && activeRadialTicks && (() => {
          const midAngle = getPhaseAngle(activePhaseNum - 1) + (Math.PI / TOTAL);
          return Array.from({ length: 5 }, (_, i) => {
            const spread = ((i - 2) / 4) * 0.06;
            const a = midAngle + spread;
            const r1 = PHASE_RING_OUTER_R + 2;
            const r2 = PHASE_RING_OUTER_R + 6 + i * 1.5;
            return (
              <line key={`radial-tick-${i}`}
                x1={CX + r1 * Math.cos(a)} y1={CY + r1 * Math.sin(a)}
                x2={CX + r2 * Math.cos(a)} y2={CY + r2 * Math.sin(a)}
                stroke="#D4AF37" strokeOpacity={0.45 - i * 0.06} strokeWidth="0.8"
                className="cog-radial-tick" style={{ animationDelay: `${i * 40}ms` }} />
            );
          });
        })()}

        {completedCount > 0 && (() => {
          const r = PHASE_RING_OUTER_R + 3;
          const startA = -Math.PI / 2;
          const endA = startA + (completedCount / TOTAL) * 2 * Math.PI;
          const large = completedCount / TOTAL > 0.5 ? 1 : 0;
          return (
            <path
              d={`M ${CX + r * Math.cos(startA)} ${CY + r * Math.sin(startA)} A ${r} ${r} 0 ${large} 1 ${CX + r * Math.cos(endA)} ${CY + r * Math.sin(endA)}`}
              fill="none" stroke={runState === "completed" ? "#D4AF37" : "#C9A84C"}
              strokeOpacity={runState === "completed" ? 0.6 : 0.4}
              strokeWidth="2.5" strokeLinecap="round" filter="url(#subtleGlow)" />
          );
        })()}

        <circle cx={CX} cy={CY} r={INNER_CORE_R}
          fill="#0D0B07" stroke="#A08535" strokeWidth="1.5" strokeOpacity="0.5" />

        <g clipPath="url(#innerCoreClip)" filter="url(#deepShadow)">
          {INNER_GEARS.map((g, i) => (
            <GearComponent key={`inner-${i}`} gear={g} rotation={cogRotation}
              gradId={i === 0 ? "gearGold" : i < 4 ? "gearBrass" : "gearDarkBrass"}
              strokeColor={i < 4 ? "#A08535" : "#7B6B30"}
              highlightOpacity={i < 4 ? 0.3 : 0.15} />
          ))}
        </g>

        <circle cx={CX} cy={CY} r={INNER_CORE_R - 1}
          fill="none" stroke="#A08535" strokeWidth="1" strokeOpacity="0.4" />

        {activePhaseNum !== null && (() => {
          const midAngle = getPhaseAngle(activePhaseNum - 1) + (Math.PI / TOTAL);
          const sx = CX + PHASE_RING_INNER_R * Math.cos(midAngle);
          const sy = CY + PHASE_RING_INNER_R * Math.sin(midAngle);
          const ex = CX + INNER_CORE_R * Math.cos(midAngle);
          const ey = CY + INNER_CORE_R * Math.sin(midAngle);
          return (
            <>
              <line x1={sx} y1={sy} x2={ex} y2={ey} stroke="#D4AF37" strokeOpacity="0.15" strokeWidth="1.5" />
              <line x1={sx} y1={sy} x2={ex} y2={ey} stroke="#D4AF37" strokeOpacity="0.4" strokeWidth="0.6"
                strokeDasharray="2 3" className="cog-active-link" />
            </>
          );
        })()}

        {transferParticle && (
          <g>
            <circle cx={particleX} cy={particleY} r={7} fill="#D4AF37" fillOpacity={0.08} />
            <circle cx={particleX} cy={particleY} r={3.5} fill="#D4AF37" fillOpacity="0.8"
              stroke="#F0E0B0" strokeOpacity="0.4" strokeWidth="0.6" filter="url(#deepAmberGlow)" />
          </g>
        )}

        {phaseTimeline.filter(p => p.state === "complete").map(p => {
          const nextNum = p.phaseNumber + 1;
          const nextEntry = phaseTimeline.find(e => e.phaseNumber === nextNum);
          if (!nextEntry) return null;
          const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
          const a1 = getPhaseAngle(p.phaseNumber - 1) + (Math.PI / TOTAL);
          const a2 = getPhaseAngle(nextNum - 1) + (Math.PI / TOTAL);
          return (
            <path key={`arc-${p.phaseNumber}`}
              d={`M ${CX + midR * Math.cos(a1)} ${CY + midR * Math.sin(a1)} A ${midR} ${midR} 0 0 1 ${CX + midR * Math.cos(a2)} ${CY + midR * Math.sin(a2)}`}
              fill="none" stroke="#C9A84C" strokeOpacity="0.3" strokeWidth="1.0" />
          );
        })}

        <text x={CX} y={CY + INNER_CORE_R + 18} textAnchor="middle" dominantBaseline="middle"
          fontSize="8" fontFamily="'Cinzel', 'Georgia', serif"
          fill={statusColor} fillOpacity="0.9" letterSpacing="3" data-testid="engine-status">
          {statusLabel}
        </text>

        {runState === "running" && (
          <text x={CX} y={CY - INNER_CORE_R - 12} textAnchor="middle" dominantBaseline="middle"
            fontSize="7" fontFamily="'Cinzel', 'Georgia', serif"
            fill="#D4AF37" fillOpacity="0.6" letterSpacing="2">
            {completedCount} / {TOTAL}
          </text>
        )}

        {([
          { label: "SYMBOLIC", angle: -135 }, { label: "STRUCTURAL", angle: -45 },
          { label: "IDENTITY", angle: 45 }, { label: "AUDIT", angle: 135 },
        ]).map(({ label, angle }) => {
          const rad = (angle - 90) * (Math.PI / 180);
          return (
            <text key={label} x={CX + (OUTER_GEAR_OUTER_R + 14) * Math.cos(rad)} y={CY + (OUTER_GEAR_OUTER_R + 14) * Math.sin(rad)}
              textAnchor="middle" dominantBaseline="middle"
              fontSize="6.5" fontFamily="'Cinzel', 'Georgia', serif"
              fill="#A08535" fillOpacity="0.35" letterSpacing="1.5">
              {label}
            </text>
          );
        })}
      </svg>

      <div className="relative z-10"
        style={{
          width: SIGIL_RADIUS * 2 * scale, height: SIGIL_RADIUS * 2 * scale,
          borderRadius: "50%", overflow: "hidden",
          WebkitMaskImage: "radial-gradient(circle, #fff 100%, transparent 100%)",
          maskImage: "radial-gradient(circle, #fff 100%, transparent 100%)",
          border: sigilBorder, boxShadow: sigilGlow,
          transform: torquePulse ? "scale(0.97)" : "scale(1)",
          transition: "transform 0.15s cubic-bezier(0.4, 0, 0.2, 1)",
        }}
        data-testid="engine-sigil">
        <img src={wolfSigilPath} alt="Resonance Engine Core"
          style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center 25%",
            ...sigilStyle, transition: "filter 0.8s ease" }} />
        <div style={{
          position: "absolute", inset: 0, borderRadius: "50%",
          background: runState === "running"
            ? "radial-gradient(circle at 50% 50%, transparent 45%, rgba(6,10,15,0.45) 100%)"
            : "radial-gradient(circle at 50% 50%, transparent 38%, rgba(6,10,15,0.65) 100%)",
          pointerEvents: "none",
        }} />
      </div>
    </div>
  );
}
