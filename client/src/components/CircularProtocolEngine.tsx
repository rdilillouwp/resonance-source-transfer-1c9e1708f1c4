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
  1: "LITERAL OBS", 2: "STRUCT INTERR", 3: "IDENTITY FRME", 4: "VOICE ALIGN",
  5: "SYMBOLIC SCAN", 6: "PATTERN RECOG", 7: "IDEOL AUDIT", 8: "TRUTH VERIFY",
  9: "CONTENT INTEG", 10: "CONTEXT MAP", 11: "DEPTH PROBE", 12: "NARRATIVE ARC",
  13: "AGENT PROFILE", 14: "RISK ASSESS", 15: "CANON CHECK", 16: "STRUCT VALID",
  17: "FINAL REVIEW", 18: "CERT PREP", 19: "HASH SIGN", 20: "OUTPUT SEAL", 21: "RELEASE GATE",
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

const PHASE_RING_OUTER_R = 200;
const PHASE_RING_INNER_R = 152;
const INNER_CORE_R = 146;

interface MeshedGear {
  cx: number;
  cy: number;
  pitchR: number;
  toothDepth: number;
  teeth: number;
  direction: 1 | -1;
}

function meshGears(g1: MeshedGear, g2Teeth: number, angleDeg: number): MeshedGear {
  const pitchCirc1 = (2 * Math.PI * g1.pitchR);
  const toothPitch = pitchCirc1 / g1.teeth;
  const g2PitchR = (toothPitch * g2Teeth) / (2 * Math.PI);
  const centerDist = g1.pitchR + g2PitchR;
  const aRad = (angleDeg - 90) * Math.PI / 180;
  return {
    cx: g1.cx + centerDist * Math.cos(aRad),
    cy: g1.cy + centerDist * Math.sin(aRad),
    pitchR: g2PitchR,
    toothDepth: g1.toothDepth * (g2PitchR / g1.pitchR) * 0.9 + 1,
    teeth: g2Teeth,
    direction: (g1.direction * -1) as 1 | -1,
  };
}

const CENTRAL_GEAR: MeshedGear = {
  cx: CX, cy: CY, pitchR: 28, toothDepth: 7, teeth: 16, direction: 1,
};
const GEAR_B = meshGears(CENTRAL_GEAR, 12, 30);
const GEAR_C = meshGears(CENTRAL_GEAR, 10, 150);
const GEAR_D = meshGears(CENTRAL_GEAR, 14, 260);
const GEAR_E = meshGears(GEAR_B, 8, 70);
const ALL_GEARS = [CENTRAL_GEAR, GEAR_B, GEAR_C, GEAR_D, GEAR_E];

function buildGearPath(pitchR: number, toothDepth: number, teeth: number): string {
  const outerR = pitchR + toothDepth * 0.5;
  const innerR = pitchR - toothDepth * 0.5;
  const step = (2 * Math.PI) / teeth;
  const tw = step * 0.35;
  const tipW = tw * 0.6;
  const parts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const base = i * step - Math.PI / 2;
    const pts = [
      [innerR * Math.cos(base - tw), innerR * Math.sin(base - tw)],
      [outerR * Math.cos(base - tipW), outerR * Math.sin(base - tipW)],
      [outerR * Math.cos(base + tipW), outerR * Math.sin(base + tipW)],
      [innerR * Math.cos(base + tw), innerR * Math.sin(base + tw)],
    ];
    parts.push(i === 0 ? `M ${pts[0][0]} ${pts[0][1]}` : `L ${pts[0][0]} ${pts[0][1]}`);
    parts.push(`L ${pts[1][0]} ${pts[1][1]}`, `L ${pts[2][0]} ${pts[2][1]}`, `L ${pts[3][0]} ${pts[3][1]}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

function getPhaseAngle(index: number): number {
  return (index / TOTAL) * 2 * Math.PI - Math.PI / 2;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

interface Particle { id: number; angle: number; r: number; speed: number; size: number; baseOp: number; }
interface TransferParticle { fromIdx: number; toIdx: number; startTime: number; }

function SpectralGear({ gear, rotation, pulseBright }: {
  gear: MeshedGear; rotation: number; pulseBright: number;
}) {
  const path = useMemo(() => buildGearPath(gear.pitchR, gear.toothDepth, gear.teeth), [gear]);
  const speedRatio = CENTRAL_GEAR.teeth / gear.teeth;
  const rot = (rotation * speedRatio * gear.direction) % 360;
  const innerR = gear.pitchR - gear.toothDepth * 0.5;

  return (
    <g style={{
      transform: `translate(${gear.cx}px, ${gear.cy}px) rotate(${rot}deg)`,
      transformOrigin: "0px 0px",
    }}>
      <path d={path} fill="none" stroke="#5A7A90" strokeWidth="1.2"
        strokeOpacity={0.35 + pulseBright * 0.15} />
      <path d={path} fill="url(#gearFill)" fillOpacity={0.12 + pulseBright * 0.06} />

      <circle cx={0} cy={0} r={innerR} fill="none"
        stroke="#6090B0" strokeWidth="0.6" strokeOpacity={0.25 + pulseBright * 0.1} />

      {gear.teeth >= 12 && Array.from({ length: Math.min(gear.teeth / 2, 6) }, (_, i) => {
        const a = (i / Math.min(gear.teeth / 2, 6)) * 2 * Math.PI;
        return (
          <line key={i} x1={4 * Math.cos(a)} y1={4 * Math.sin(a)}
            x2={(innerR - 2) * Math.cos(a)} y2={(innerR - 2) * Math.sin(a)}
            stroke="#5A7A90" strokeWidth="0.5" strokeOpacity="0.2" />
        );
      })}

      <circle cx={0} cy={0} r={4.5} fill="none" stroke="#7AB0D0"
        strokeWidth="0.8" strokeOpacity={0.3 + pulseBright * 0.2} />
      <circle cx={0} cy={0} r={2} fill="#0A1520" stroke="#5A8AAA"
        strokeWidth="0.5" strokeOpacity="0.4" />
    </g>
  );
}

export default function CircularProtocolEngine({
  phaseTimeline, runState, completedCount, size = 480
}: CircularProtocolEngineProps) {
  const scale = size / 480;

  const [rotation, setRotation] = useState(0);
  const [heartbeat, setHeartbeat] = useState(0);
  const [particles, setParticles] = useState<Particle[]>([]);
  const [hudRotation, setHudRotation] = useState(0);

  const [transferParticle, setTransferParticle] = useState<TransferParticle | null>(null);
  const [particleProgress, setParticleProgress] = useState(0);
  const [ignitingIdx, setIgnitingIdx] = useState<number | null>(null);
  const prevCompletedRef = useRef<Set<number>>(new Set());
  const prevActiveRef = useRef<number | null>(null);
  const igniteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [torquePulse, setTorquePulse] = useState(false);
  const torqueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mainRaf = useRef<number | null>(null);
  const transferRaf = useRef<number | null>(null);

  useEffect(() => {
    let prev = performance.now();
    const gearSpeed = runState === "running" ? 0.015 : runState === "completed" ? 0.005 : 0.007;

    const initParticles: Particle[] = Array.from({ length: 20 }, (_, i) => ({
      id: i, angle: (i / 20) * Math.PI * 2 + Math.random() * 0.5,
      r: 210 + Math.random() * 35, speed: 0.00015 + Math.random() * 0.0003,
      size: 0.5 + Math.random() * 1.2, baseOp: 0.08 + Math.random() * 0.15,
    }));
    setParticles(initParticles);

    const frame = (now: number) => {
      const dt = now - prev;
      prev = now;
      setRotation(r => r + dt * gearSpeed);
      setHeartbeat(h => (h + dt * 0.00055) % 1);
      setHudRotation(h => h + dt * 0.002);
      setParticles(ps => ps.map(p => ({
        ...p,
        angle: p.angle + p.speed * dt,
        r: p.r + Math.sin(now * 0.0005 + p.id) * 0.02,
      })));
      mainRaf.current = requestAnimationFrame(frame);
    };
    mainRaf.current = requestAnimationFrame(frame);
    return () => { if (mainRaf.current) cancelAnimationFrame(mainRaf.current); };
  }, [runState]);

  useEffect(() => {
    const active = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    const num = active ? active.phaseNumber : null;
    if (num !== null && num !== prevActiveRef.current) {
      setTorquePulse(true);
      if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
      torqueTimerRef.current = setTimeout(() => setTorquePulse(false), 600);
    }
    prevActiveRef.current = num;
  }, [phaseTimeline]);

  useEffect(() => {
    const completed = new Set(phaseTimeline.filter(p => p.state === "complete").map(p => p.phaseNumber));
    const newly: number[] = [];
    completed.forEach(n => { if (!prevCompletedRef.current.has(n)) newly.push(n); });
    prevCompletedRef.current = completed;
    if (newly.length > 0) {
      setTorquePulse(true);
      if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
      torqueTimerRef.current = setTimeout(() => setTorquePulse(false), 600);
      if (!transferParticle) {
        setTransferParticle({ fromIdx: newly[0] - 1, toIdx: newly[0] % TOTAL, startTime: performance.now() });
        setParticleProgress(0);
      }
    }
  }, [phaseTimeline]);

  useEffect(() => {
    if (!transferParticle) return;
    const animate = (now: number) => {
      const raw = Math.min((now - transferParticle.startTime) / 500, 1);
      setParticleProgress(raw);
      if (raw < 1) { transferRaf.current = requestAnimationFrame(animate); }
      else {
        const idx = transferParticle.toIdx;
        setTransferParticle(null);
        setIgnitingIdx(idx);
        if (igniteTimerRef.current) clearTimeout(igniteTimerRef.current);
        igniteTimerRef.current = setTimeout(() => setIgnitingIdx(null), 400);
      }
    };
    transferRaf.current = requestAnimationFrame(animate);
    return () => { if (transferRaf.current) cancelAnimationFrame(transferRaf.current); };
  }, [transferParticle]);

  useEffect(() => () => {
    if (igniteTimerRef.current) clearTimeout(igniteTimerRef.current);
    if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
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

  const pulse = Math.sin(heartbeat * Math.PI * 2);
  const pulseI = Math.max(0, pulse);
  const pulseBright = pulseI * (runState === "running" ? 0.6 : 0.25);

  const statusLabel = runState === "idle" || runState === "error" ? "DORMANT"
    : runState === "running" ? "EXECUTING"
    : runState === "completed" ? "CERTIFIED" : "HARDLOCKED";

  const energyColor = runState === "running" ? "#7AB8E0"
    : runState === "completed" ? "#B8A060" : "#4A6880";
  const accentColor = runState === "completed" ? "#C9A84C"
    : runState === "hardlocked" ? "#8B0000" : "#7AB8E0";

  const statusColor = runState === "completed" ? "#B8A060"
    : runState === "running" ? "#7AB8E0"
    : runState === "hardlocked" ? "#8B0000" : "rgba(100,140,170,0.35)";

  const sigilStyle: React.CSSProperties = runState === "running"
    ? { filter: "brightness(1.05) saturate(1.1)" }
    : runState === "completed"
    ? { filter: "brightness(0.92) saturate(1.0) drop-shadow(0 0 10px rgba(120,160,200,0.3))" }
    : runState === "hardlocked"
    ? { filter: "brightness(0.4) saturate(0.15) drop-shadow(0 0 14px rgba(139,0,0,0.6))" }
    : { filter: "brightness(0.55) saturate(0.7)" };

  const sigilGlow = runState === "running"
    ? `0 0 30px rgba(100,170,220,${0.25 + pulseBright * 0.2}), 0 0 15px rgba(100,170,220,0.15), inset 0 0 18px rgba(0,0,0,0.5)`
    : runState === "completed"
    ? "0 0 20px rgba(160,140,80,0.3), inset 0 0 14px rgba(0,0,0,0.5)"
    : runState === "hardlocked"
    ? "0 0 22px rgba(139,0,0,0.45), inset 0 0 14px rgba(0,0,0,0.6)"
    : "0 0 10px rgba(80,120,150,0.06), inset 0 0 22px rgba(0,0,0,0.75)";

  const sigilBorder = runState === "running"
    ? `1.5px solid rgba(100,170,220,${0.35 + pulseBright * 0.25})`
    : runState === "completed"
    ? "1.5px solid rgba(160,140,80,0.4)"
    : runState === "hardlocked"
    ? "1.5px solid rgba(139,0,0,0.5)"
    : "1.5px solid rgba(80,120,150,0.15)";

  let tpX = 0, tpY = 0;
  if (transferParticle) {
    const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
    const a1 = getPhaseAngle(transferParticle.fromIdx);
    let a2 = getPhaseAngle(transferParticle.toIdx);
    if (a2 <= a1) a2 += (2 * Math.PI) / TOTAL;
    const a = a1 + (a2 - a1) * easeInOut(particleProgress);
    tpX = CX + midR * Math.cos(a);
    tpY = CY + midR * Math.sin(a);
  }

  const containerClass = runState === "idle" || runState === "error" ? "engine-idle-breathe" : "";

  return (
    <div
      className={`relative flex items-center justify-center select-none ${containerClass}`}
      style={{ width: size, height: size }}
      data-testid="protocol-engine"
    >
      <svg width={size} height={size} viewBox="0 0 480 480" xmlns="http://www.w3.org/2000/svg"
        style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <defs>
          <filter id="bloom" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="6" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="softGlow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="fineGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="1.5" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="sparkGlow" x="-200%" y="-200%" width="500%" height="500%">
            <feGaussianBlur stdDeviation="2.5" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="crimsonGlow" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>

          <radialGradient id="atmosphereGlow" cx="42%" cy="38%" r="55%">
            <stop offset="0%" stopColor={energyColor} stopOpacity={0.06 + pulseBright * 0.04} />
            <stop offset="40%" stopColor={energyColor} stopOpacity={0.02} />
            <stop offset="100%" stopColor="#000" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="gearFill" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="#5A8AAA" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#3A5A6A" stopOpacity="0.03" />
          </radialGradient>

          <clipPath id="coreClip">
            <circle cx={CX} cy={CY} r={INNER_CORE_R} />
          </clipPath>
        </defs>

        {/* === ATMOSPHERE === */}
        <circle cx={CX} cy={CY} r={238} fill="url(#atmosphereGlow)" />

        {/* Bloom / mist on upper-left */}
        <ellipse cx={CX - 60} cy={CY - 70} rx={140} ry={120}
          fill={energyColor} fillOpacity={0.018 + pulseBright * 0.012}
          filter="url(#bloom)" />

        {/* === TEMPORAL HALO (outer ghost clock) === */}
        <circle cx={CX} cy={CY} r={228} fill="none"
          stroke="#4A6880" strokeWidth="0.4" strokeOpacity={0.12 + pulseBright * 0.08}
          strokeDasharray="2 6" />
        <circle cx={CX} cy={CY} r={222} fill="none"
          stroke="#5A7A90" strokeWidth="0.3" strokeOpacity={0.08 + pulseBright * 0.06} />

        {/* Ghost clock markers */}
        {Array.from({ length: 60 }, (_, i) => {
          const a = (i / 60) * 2 * Math.PI - Math.PI / 2;
          const major = i % 5 === 0;
          const r1 = 224;
          const r2 = major ? 216 : 220;
          const fade = 0.5 + 0.5 * Math.sin(a * 2 + heartbeat * Math.PI * 2);
          return (
            <line key={`hm${i}`}
              x1={CX + r1 * Math.cos(a)} y1={CY + r1 * Math.sin(a)}
              x2={CX + r2 * Math.cos(a)} y2={CY + r2 * Math.sin(a)}
              stroke="#6A9AB0" strokeWidth={major ? 0.8 : 0.3}
              strokeOpacity={(major ? 0.2 : 0.08) * fade} />
          );
        })}

        {/* Floating particles drifting outward */}
        {particles.map(p => (
          <circle key={`p${p.id}`}
            cx={CX + p.r * Math.cos(p.angle)} cy={CY + p.r * Math.sin(p.angle)}
            r={p.size} fill="#8AC0E0"
            fillOpacity={p.baseOp * (0.6 + 0.4 * Math.sin(heartbeat * Math.PI * 2 + p.id))} />
        ))}

        {/* === HUD LAYER — thin rotating arcs === */}
        <g style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${(hudRotation * 0.3) % 360}deg)` }}>
          {[0, 72, 144, 216, 288].map((deg, i) => {
            const startA = (deg - 90) * Math.PI / 180;
            const arcLen = (25 + i * 5) * Math.PI / 180;
            const r = 212 + i * 2;
            return (
              <path key={`hud${i}`}
                d={`M ${CX + r * Math.cos(startA)} ${CY + r * Math.sin(startA)} A ${r} ${r} 0 0 1 ${CX + r * Math.cos(startA + arcLen)} ${CY + r * Math.sin(startA + arcLen)}`}
                fill="none" stroke="#5A9ABB" strokeWidth="0.6"
                strokeOpacity={0.15 + pulseBright * 0.1} />
            );
          })}
        </g>

        {/* Counter-rotating HUD arcs */}
        <g style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${(-hudRotation * 0.2) % 360}deg)` }}>
          {[36, 108, 180, 252, 324].map((deg, i) => {
            const startA = (deg - 90) * Math.PI / 180;
            const arcLen = 15 * Math.PI / 180;
            const r = 208;
            return (
              <path key={`hud2${i}`}
                d={`M ${CX + r * Math.cos(startA)} ${CY + r * Math.sin(startA)} A ${r} ${r} 0 0 1 ${CX + r * Math.cos(startA + arcLen)} ${CY + r * Math.sin(startA + arcLen)}`}
                fill="none" stroke="#4A8AAA" strokeWidth="0.4"
                strokeOpacity={0.1 + pulseBright * 0.08}
                strokeDasharray="1.5 2" />
            );
          })}
        </g>

        {/* Orbiting nodes */}
        {[0, 120, 240].map((baseDeg, i) => {
          const a = ((baseDeg + hudRotation * 0.15) - 90) * Math.PI / 180;
          const r = 215;
          const nx = CX + r * Math.cos(a), ny = CY + r * Math.sin(a);
          return (
            <g key={`node${i}`} filter="url(#fineGlow)">
              <circle cx={nx} cy={ny} r={2.5} fill="#8AC0E0"
                fillOpacity={0.3 + pulseBright * 0.2} />
              <circle cx={nx} cy={ny} r={1} fill="#C0E0F0"
                fillOpacity={0.6 + pulseBright * 0.2} />
            </g>
          );
        })}

        {/* === PHASE CHRONOMETER === */}
        <circle cx={CX} cy={CY} r={PHASE_RING_OUTER_R} fill="none"
          stroke="#4A6880" strokeWidth="1" strokeOpacity={0.3 + pulseBright * 0.1} />
        <circle cx={CX} cy={CY} r={PHASE_RING_INNER_R} fill="none"
          stroke="#3A5A70" strokeWidth="0.8" strokeOpacity={0.2 + pulseBright * 0.08} />

        {/* Fine tick marks on phase ring */}
        {Array.from({ length: 84 }, (_, i) => {
          const a = (i / 84) * 2 * Math.PI - Math.PI / 2;
          const major = i % 4 === 0;
          return (
            <line key={`ptk${i}`}
              x1={CX + (PHASE_RING_OUTER_R - 2) * Math.cos(a)}
              y1={CY + (PHASE_RING_OUTER_R - 2) * Math.sin(a)}
              x2={CX + (PHASE_RING_OUTER_R - (major ? 8 : 4)) * Math.cos(a)}
              y2={CY + (PHASE_RING_OUTER_R - (major ? 8 : 4)) * Math.sin(a)}
              stroke="#5A8AAA" strokeWidth={major ? 0.5 : 0.2}
              strokeOpacity={major ? 0.3 : 0.12} />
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
          const isComplete = state === "complete";
          const isError = state === "hardlock";
          const isSkipped = state === "skipped";
          const isIgniting = ignitingIdx === i;

          const gap = 0.008;
          const sa1 = a1 + gap, sa2 = a2 - gap;
          const oR = PHASE_RING_OUTER_R - 1.5, iR = PHASE_RING_INNER_R + 1.5;

          let segColor = "transparent", segOp = 0;
          if (isActive) { segColor = "#7AB8E0"; segOp = 0.1 + pulseBright * 0.08; }
          if (isComplete) { segColor = "#5A9AB0"; segOp = 0.05; }
          if (isError) { segColor = "#8B0000"; segOp = 0.1; }
          if (isIgniting) { segColor = "#8AC0E0"; segOp = 0.18; }

          const segPath = `M ${CX + oR * Math.cos(sa1)} ${CY + oR * Math.sin(sa1)} A ${oR} ${oR} 0 0 1 ${CX + oR * Math.cos(sa2)} ${CY + oR * Math.sin(sa2)} L ${CX + iR * Math.cos(sa2)} ${CY + iR * Math.sin(sa2)} A ${iR} ${iR} 0 0 0 ${CX + iR * Math.cos(sa1)} ${CY + iR * Math.sin(sa1)} Z`;

          const labelR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 + 5;
          const lx = CX + labelR * Math.cos(midA), ly = CY + labelR * Math.sin(midA);
          const deg = (midA * 180) / Math.PI;
          const flip = deg > 90 || deg < -90;
          const textRot = flip ? deg + 180 : deg;

          const subR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 - 8;
          const sx = CX + subR * Math.cos(midA), sy = CY + subR * Math.sin(midA);

          const indR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 - 19;
          const ix = CX + indR * Math.cos(midA), iy = CY + indR * Math.sin(midA);

          let gapColor = "#3A5A70", gapOp = 0.25;
          if (isActive) { gapColor = "#7AB8E0"; gapOp = 0.7; }
          if (isComplete) { gapColor = "#5A9AB0"; gapOp = 0.45; }
          if (isError) { gapColor = "#8B0000"; gapOp = 0.6; }

          const nearActive = activePhaseNum !== null &&
            (Math.abs(num - activePhaseNum) <= 1 || (activePhaseNum === 1 && num === 21) || (activePhaseNum === 21 && num === 1));
          if (nearActive && !isActive) { gapColor = "#6AA8C8"; gapOp = 0.35; }

          return (
            <g key={`ph${num}`}>
              {segOp > 0 && (
                <path d={segPath} fill={segColor} fillOpacity={segOp}
                  filter={isActive || isIgniting ? "url(#softGlow)" : undefined}
                  className={isActive ? "cog-active-segment" : ""} />
              )}

              <line x1={CX + PHASE_RING_OUTER_R * Math.cos(a1)} y1={CY + PHASE_RING_OUTER_R * Math.sin(a1)}
                x2={CX + PHASE_RING_INNER_R * Math.cos(a1)} y2={CY + PHASE_RING_INNER_R * Math.sin(a1)}
                stroke={gapColor} strokeOpacity={gapOp} strokeWidth={isActive ? 1.2 : 0.5}
                filter={isActive ? "url(#fineGlow)" : undefined} />

              <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle"
                fontSize={isActive ? "8.5" : "7"} fontFamily="'Cinzel', 'Georgia', serif"
                fontWeight={isActive ? "700" : "400"}
                fill={isActive ? "#C0E0F0" : isComplete ? "#7AB0C8" : isError ? "#8B0000" : isSkipped ? "#2A3A45" : "#5A8A9A"}
                fillOpacity={isActive ? 1.0 : isComplete ? 0.7 : isSkipped ? 0.15 : 0.45}
                letterSpacing="0.6"
                transform={`rotate(${textRot}, ${lx}, ${ly})`}
                filter={isActive ? "url(#softGlow)" : undefined}>
                {ROMAN[num]}
              </text>

              <text x={sx} y={sy} textAnchor="middle" dominantBaseline="middle"
                fontSize="2.8" fontFamily="'JetBrains Mono', monospace"
                fill={isActive ? "#7AB8E0" : isComplete ? "#5A9AB0" : "#3A5A6A"}
                fillOpacity={isActive ? 0.6 : isComplete ? 0.4 : 0.2}
                letterSpacing="0.1"
                transform={`rotate(${textRot}, ${sx}, ${sy})`}>
                {PHASE_LABELS[num]}
              </text>

              {isComplete && (
                <circle cx={ix} cy={iy} r={2} fill="#5A9AB0" fillOpacity="0.5"
                  stroke="#7AB0C8" strokeWidth="0.3" strokeOpacity="0.3" />
              )}
              {isActive && (
                <>
                  <circle cx={ix} cy={iy} r={3.5} fill="#7AB8E0" fillOpacity="0.6"
                    filter="url(#softGlow)" className="cog-active-indicator" />
                  <circle cx={ix} cy={iy} r={1.5} fill="#C0E8FF" fillOpacity="0.8" />
                </>
              )}
              {isError && (
                <circle cx={ix} cy={iy} r={2.5} fill="#8B0000" fillOpacity="0.6"
                  filter="url(#crimsonGlow)" />
              )}
              {isIgniting && (
                <circle cx={ix} cy={iy} r={4.5} fill="#8AC0E0" fillOpacity="0.45"
                  filter="url(#softGlow)" className="cog-ignite-flash" />
              )}
            </g>
          );
        })}

        {/* Progress arc */}
        {completedCount > 0 && (() => {
          const r = PHASE_RING_OUTER_R + 2.5;
          const startA = -Math.PI / 2;
          const endA = startA + (completedCount / TOTAL) * 2 * Math.PI;
          const large = completedCount / TOTAL > 0.5 ? 1 : 0;
          return (
            <path
              d={`M ${CX + r * Math.cos(startA)} ${CY + r * Math.sin(startA)} A ${r} ${r} 0 ${large} 1 ${CX + r * Math.cos(endA)} ${CY + r * Math.sin(endA)}`}
              fill="none" stroke={runState === "completed" ? "#B8A060" : "#5A9ABB"}
              strokeOpacity={runState === "completed" ? 0.45 : 0.3}
              strokeWidth="1.5" strokeLinecap="round" filter="url(#fineGlow)" />
          );
        })()}

        {/* === INNER CORE — dark chamber with mechanical heart === */}
        <circle cx={CX} cy={CY} r={INNER_CORE_R} fill="#060808"
          stroke="#3A5A6A" strokeWidth="0.8" strokeOpacity="0.25" />

        {/* Faint radial grooves (gyroscope machining) */}
        {Array.from({ length: 36 }, (_, i) => {
          const a = (i / 36) * 2 * Math.PI;
          return (
            <line key={`gr${i}`}
              x1={CX + SIGIL_RADIUS * Math.cos(a)} y1={CY + SIGIL_RADIUS * Math.sin(a)}
              x2={CX + INNER_CORE_R * Math.cos(a)} y2={CY + INNER_CORE_R * Math.sin(a)}
              stroke="#1A2A30" strokeWidth="0.3" strokeOpacity="0.25" />
          );
        })}

        {/* Concentric machine rings */}
        {[82, 98, 114, 130].map(r => (
          <circle key={`cr${r}`} cx={CX} cy={CY} r={r}
            fill="none" stroke="#1A2830" strokeWidth="0.25" strokeOpacity="0.2" />
        ))}

        {/* === INTERLOCKING GEAR CLUSTER === */}
        <g clipPath="url(#coreClip)">
          {ALL_GEARS.map((g, i) => (
            <SpectralGear key={`gear${i}`} gear={g} rotation={rotation} pulseBright={pulseBright} />
          ))}
        </g>

        {/* Core rim */}
        <circle cx={CX} cy={CY} r={INNER_CORE_R}
          fill="none" stroke="#4A6A80" strokeWidth="0.6" strokeOpacity="0.2" />

        {/* === HEARTBEAT ENERGY RING === */}
        <circle cx={CX} cy={CY} r={SIGIL_RADIUS + 3}
          fill="none" stroke={energyColor}
          strokeWidth={0.8 + pulseI * 1.5}
          strokeOpacity={0.1 + pulseI * (runState === "running" ? 0.4 : 0.12)}
          filter={pulseI > 0.3 ? "url(#fineGlow)" : undefined} />

        {/* Pulse wave ripple */}
        {pulseI > 0.15 && (
          <>
            <circle cx={CX} cy={CY} r={SIGIL_RADIUS + 3 + pulseI * 25}
              fill="none" stroke={energyColor} strokeWidth="0.4"
              strokeOpacity={pulseI * 0.08} />
            <circle cx={CX} cy={CY} r={SIGIL_RADIUS + 3 + pulseI * 55}
              fill="none" stroke={energyColor} strokeWidth="0.25"
              strokeOpacity={pulseI * 0.04} />
          </>
        )}

        {/* Active phase connector */}
        {activePhaseNum !== null && (() => {
          const midA = getPhaseAngle(activePhaseNum - 1) + (Math.PI / TOTAL);
          return (
            <line
              x1={CX + PHASE_RING_INNER_R * Math.cos(midA)} y1={CY + PHASE_RING_INNER_R * Math.sin(midA)}
              x2={CX + INNER_CORE_R * Math.cos(midA)} y2={CY + INNER_CORE_R * Math.sin(midA)}
              stroke="#6AA8C8" strokeOpacity="0.2" strokeWidth="0.6"
              strokeDasharray="1.5 2.5" className="cog-active-link" />
          );
        })()}

        {/* Transfer particle */}
        {transferParticle && (
          <g filter="url(#sparkGlow)">
            <circle cx={tpX} cy={tpY} r={5} fill={accentColor} fillOpacity={0.06} />
            <circle cx={tpX} cy={tpY} r={2.5} fill={accentColor} fillOpacity="0.7"
              stroke="#C0E8FF" strokeOpacity="0.3" strokeWidth="0.4" />
          </g>
        )}

        {/* Completed arcs */}
        {phaseTimeline.filter(p => p.state === "complete").map(p => {
          const next = p.phaseNumber + 1;
          if (!phaseTimeline.find(e => e.phaseNumber === next)) return null;
          const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
          const a1 = getPhaseAngle(p.phaseNumber - 1) + (Math.PI / TOTAL);
          const a2 = getPhaseAngle(next - 1) + (Math.PI / TOTAL);
          return (
            <path key={`ca${p.phaseNumber}`}
              d={`M ${CX + midR * Math.cos(a1)} ${CY + midR * Math.sin(a1)} A ${midR} ${midR} 0 0 1 ${CX + midR * Math.cos(a2)} ${CY + midR * Math.sin(a2)}`}
              fill="none" stroke="#5A9AB0" strokeOpacity="0.2" strokeWidth="0.6" />
          );
        })}

        {/* Status label */}
        <text x={CX} y={CY + INNER_CORE_R + 16} textAnchor="middle" dominantBaseline="middle"
          fontSize="7.5" fontFamily="'Cinzel', 'Georgia', serif"
          fill={statusColor} fillOpacity="0.85" letterSpacing="3" data-testid="engine-status">
          {statusLabel}
        </text>

        {runState === "running" && (
          <text x={CX} y={CY - INNER_CORE_R - 12} textAnchor="middle" dominantBaseline="middle"
            fontSize="6.5" fontFamily="'Cinzel', 'Georgia', serif"
            fill="#7AB8E0" fillOpacity="0.5" letterSpacing="2">
            {completedCount} / {TOTAL}
          </text>
        )}
      </svg>

      {/* === WOLF SIGIL === */}
      <div className="relative z-10"
        style={{
          width: SIGIL_RADIUS * 2 * scale, height: SIGIL_RADIUS * 2 * scale,
          borderRadius: "50%", overflow: "hidden",
          border: sigilBorder, boxShadow: sigilGlow,
          transform: torquePulse ? "scale(0.97)" : "scale(1)",
          transition: "transform 0.15s cubic-bezier(0.4, 0, 0.2, 1)",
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
            ? "radial-gradient(circle at 50% 50%, transparent 45%, rgba(6,10,15,0.5) 100%)"
            : "radial-gradient(circle at 50% 50%, transparent 38%, rgba(6,10,15,0.7) 100%)",
          pointerEvents: "none",
        }} />
      </div>
    </div>
  );
}
