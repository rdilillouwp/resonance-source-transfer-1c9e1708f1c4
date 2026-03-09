import wolfSigilPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773037466864.png";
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

const TOTAL = 21;
const CX = 240;
const CY = 240;
const NODE_RADIUS = 183;
const SIGIL_RADIUS = 82;

function getNodePos(index: number) {
  const angle = (index / TOTAL) * 2 * Math.PI - Math.PI / 2;
  return {
    x: CX + NODE_RADIUS * Math.cos(angle),
    y: CY + NODE_RADIUS * Math.sin(angle),
  };
}

function getTickPos(index: number, r: number) {
  const angle = (index / 42) * 2 * Math.PI - Math.PI / 2;
  return { x: CX + r * Math.cos(angle), y: CY + r * Math.sin(angle) };
}

function HexagonPoints(cx: number, cy: number, r: number): string {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (i * 60 - 30) * (Math.PI / 180);
    return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
  }).join(" ");
}

function DiamondPoints(cx: number, cy: number, s: number): string {
  return `${cx},${cy - s} ${cx + s},${cy} ${cx},${cy + s} ${cx - s},${cy}`;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

function buildArcPath(fromIdx: number, toIdx: number): string {
  const from = getNodePos(fromIdx);
  const to = getNodePos(toIdx);
  const mx = CX + (NODE_RADIUS + 16) * Math.cos(((fromIdx + 0.5) / TOTAL) * 2 * Math.PI - Math.PI / 2);
  const my = CY + (NODE_RADIUS + 16) * Math.sin(((fromIdx + 0.5) / TOTAL) * 2 * Math.PI - Math.PI / 2);
  return `M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`;
}

interface TransferParticle {
  fromIdx: number;
  toIdx: number;
  startTime: number;
}

export default function CircularProtocolEngine({ phaseTimeline, runState, completedCount, size = 480 }: CircularProtocolEngineProps) {
  const scale = size / 480;

  const [travelIdx, setTravelIdx] = useState<number>(0);
  const [transferParticle, setTransferParticle] = useState<TransferParticle | null>(null);
  const [particleProgress, setParticleProgress] = useState<number>(0);
  const [ignitingIdx, setIgnitingIdx] = useState<number | null>(null);
  const prevCompletedRef = useRef<Set<number>>(new Set());
  const rafRef = useRef<number | null>(null);
  const igniteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (runState !== "idle" && runState !== "error") {
      setTravelIdx(-1);
      return;
    }
    const id = setInterval(() => setTravelIdx(n => (n + 1) % TOTAL), 390);
    return () => clearInterval(id);
  }, [runState]);

  useEffect(() => {
    const currentCompleted = new Set(
      phaseTimeline.filter(p => p.state === "complete").map(p => p.phaseNumber)
    );
    const newlyCompleted: number[] = [];
    currentCompleted.forEach(n => {
      if (!prevCompletedRef.current.has(n)) newlyCompleted.push(n);
    });
    prevCompletedRef.current = currentCompleted;

    if (newlyCompleted.length > 0 && !transferParticle) {
      const fromPhase = newlyCompleted[0];
      const fromIdx = fromPhase - 1;
      const toIdx = fromPhase % TOTAL;
      setTransferParticle({ fromIdx, toIdx, startTime: performance.now() });
      setParticleProgress(0);
    }
  }, [phaseTimeline]);

  useEffect(() => {
    if (!transferParticle) return;

    const animate = (now: number) => {
      const elapsed = now - transferParticle.startTime;
      const raw = Math.min(elapsed / 700, 1);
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
    };
  }, []);

  const getPhaseState = (num: number): PhaseState => {
    const entry = phaseTimeline.find(p => p.phaseNumber === num);
    return entry?.state ?? "pending";
  };

  const sigilFilter = runState === "running" ? "sigil-running" : "";

  const sigilStyle: React.CSSProperties = runState === "running"
    ? { filter: "brightness(1.0) saturate(1.1)" }
    : runState === "completed"
    ? { filter: "brightness(0.9) saturate(1.0) drop-shadow(0 0 10px rgba(207,164,92,0.4))" }
    : runState === "hardlocked"
    ? { filter: "brightness(0.5) saturate(0.2) drop-shadow(0 0 10px rgba(255,92,92,0.5))" }
    : { filter: "brightness(0.65) saturate(0.8)" };

  const statusLabel = runState === "idle" || runState === "error"
    ? "DORMANT"
    : runState === "running"
    ? "EXECUTING"
    : runState === "completed"
    ? "CERTIFIED"
    : "HARDLOCKED";

  const statusColor = runState === "completed"
    ? "#cfa45c"
    : runState === "running"
    ? "#f5d27a"
    : runState === "hardlocked"
    ? "#ff5c5c"
    : "rgba(229,233,240,0.20)";

  const activePhaseIdx = phaseTimeline.findIndex(p => p.state === "processing" || p.state === "retry");
  const activePhaseNum = activePhaseIdx >= 0 ? phaseTimeline[activePhaseIdx].phaseNumber : null;

  const outerRingClass = runState === "running"
    ? "ring-cw-running"
    : runState === "completed"
    ? "ring-cw-complete"
    : "ring-cw-idle";

  const innerRingClass = runState === "running"
    ? "ring-ccw-running"
    : "ring-ccw-idle";

  const scanClass = runState === "running"
    ? "scan-sweep-running"
    : runState === "hardlocked"
    ? ""
    : "scan-sweep-idle";

  const containerClass = runState === "idle" || runState === "error"
    ? "engine-idle-breathe"
    : "";

  const sigilGlow = runState === "running"
    ? "0 0 28px rgba(207,164,92,0.35), inset 0 0 20px rgba(0,0,0,0.5)"
    : runState === "completed"
    ? "0 0 18px rgba(207,164,92,0.28), inset 0 0 16px rgba(0,0,0,0.5)"
    : runState === "hardlocked"
    ? "0 0 20px rgba(255,92,92,0.35), inset 0 0 16px rgba(0,0,0,0.5)"
    : "0 0 10px rgba(207,164,92,0.06), inset 0 0 20px rgba(0,0,0,0.7)";

  const sigilBorder = runState === "running"
    ? "2px solid rgba(245,210,122,0.55)"
    : runState === "completed"
    ? "2px solid rgba(207,164,92,0.45)"
    : runState === "hardlocked"
    ? "2px solid rgba(255,92,92,0.45)"
    : "2px solid rgba(207,164,92,0.18)";

  let particleX = 0;
  let particleY = 0;
  let particleEased = 0;

  if (transferParticle) {
    const fromAngle = (transferParticle.fromIdx / TOTAL) * 2 * Math.PI - Math.PI / 2;
    let toAngle = (transferParticle.toIdx / TOTAL) * 2 * Math.PI - Math.PI / 2;
    if (toAngle <= fromAngle) toAngle += (2 * Math.PI) / TOTAL;
    particleEased = easeInOut(particleProgress);
    const angle = fromAngle + (toAngle - fromAngle) * particleEased;
    particleX = CX + NODE_RADIUS * Math.cos(angle);
    particleY = CY + NODE_RADIUS * Math.sin(angle);
  }

  return (
    <div
      className={`relative flex items-center justify-center select-none ${containerClass}`}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 480 480"
        xmlns="http://www.w3.org/2000/svg"
        style={{ position: "absolute", inset: 0 }}
      >
        <defs>
          <filter id="goldGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="activeGlow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="sigilGlowFilter" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="8" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="scanGlowFilter" x="-200%" y="-200%" width="500%" height="500%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="particleGlow" x="-150%" y="-150%" width="400%" height="400%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <radialGradient id="centerGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#cfa45c" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#0b0f14" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="runningGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f5d27a" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#0b0f14" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="scanBeamGrad" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor="#f5d27a" stopOpacity="0" />
            <stop offset="40%" stopColor="#f5d27a" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#f5d27a" stopOpacity="0.55" />
          </linearGradient>
          <radialGradient id="coreBreathGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#cfa45c" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#cfa45c" stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx={CX} cy={CY} r={160}
          fill={runState === "running" ? "url(#runningGrad)" : "url(#centerGrad)"} />

        <circle
          cx={CX} cy={CY} r={100}
          fill="url(#coreBreathGrad)"
          className="core-breathe"
        />

        <g className={outerRingClass}>
          {/* Outer bezel lip ring */}
          <circle cx={CX} cy={CY} r={222} fill="none" stroke="#cfa45c" strokeOpacity="0.14" strokeWidth="0.4" />
          {/* Bezel base ring */}
          <circle cx={CX} cy={CY} r={205} fill="none" stroke="#cfa45c" strokeOpacity="0.32" strokeWidth="0.8" />
          {/* 60 radial calibration tick marks — precision bezel, every 6° */}
          {Array.from({ length: 60 }, (_, i) => {
            const angle = (i / 60) * 2 * Math.PI - Math.PI / 2;
            const isCardinal = i % 15 === 0;
            const isMajor   = i % 5 === 0;
            const innerR = isCardinal ? 205 : isMajor ? 207 : 208;
            const outerR = isCardinal ? 222 : isMajor ? 219 : 213;
            const color     = isCardinal ? "#f5d27a" : isMajor ? "#cfa45c" : "#a07840";
            const opacity   = isCardinal ? 0.85 : isMajor ? 0.70 : 0.42;
            const width     = isCardinal ? 1.1 : isMajor ? 0.9 : 0.55;
            const x1 = CX + innerR * Math.cos(angle);
            const y1 = CY + innerR * Math.sin(angle);
            const x2 = CX + outerR * Math.cos(angle);
            const y2 = CY + outerR * Math.sin(angle);
            return (
              <line key={`tick-${i}`}
                x1={x1} y1={y1} x2={x2} y2={y2}
                stroke={color} strokeOpacity={opacity} strokeWidth={width}
                strokeLinecap="round"
              />
            );
          })}
          {/* Cardinal T-bar caps — perpendicular cross-line at major tick tips */}
          {[0, 15, 30, 45].map((i) => {
            const angle = (i / 60) * 2 * Math.PI - Math.PI / 2;
            const tipR = 222;
            const cx2 = CX + tipR * Math.cos(angle);
            const cy2 = CY + tipR * Math.sin(angle);
            const perpX = Math.sin(angle);
            const perpY = -Math.cos(angle);
            const hw = 3.5;
            return (
              <line key={`tbar-${i}`}
                x1={cx2 - perpX * hw} y1={cy2 - perpY * hw}
                x2={cx2 + perpX * hw} y2={cy2 + perpY * hw}
                stroke="#f5d27a" strokeOpacity="0.80" strokeWidth="1.0"
                strokeLinecap="round"
              />
            );
          })}
        </g>

        {scanClass !== "" && (
          <g className={scanClass}>
            <line
              x1={CX} y1={CY}
              x2={CX} y2={CY - NODE_RADIUS - 10}
              stroke="url(#scanBeamGrad)"
              strokeWidth="2"
              filter="url(#scanGlowFilter)"
            />
          </g>
        )}

        {/* Phase node guide ring — static, anchors the dial face position */}
        <circle cx={CX} cy={CY} r={NODE_RADIUS} fill="none" stroke="#cfa45c"
          strokeOpacity={runState === "running" ? 0.18 : 0.10}
          strokeWidth="0.8"
          strokeDasharray="2 6" />

        <g className={innerRingClass}>
          {/* Inner instrument face — dark backing disk */}
          <circle cx={CX} cy={CY} r={120}
            fill="rgba(7,10,16,0.90)" stroke="#cfa45c" strokeOpacity="0.30" strokeWidth="1.0" />
          {/* Concentric calibration rings — graduated measurement bands */}
          <circle cx={CX} cy={CY} r={119} fill="none" stroke="#cfa45c" strokeOpacity="0.26" strokeWidth="0.6" />
          <circle cx={CX} cy={CY} r={116} fill="none" stroke="#cfa45c" strokeOpacity="0.16" strokeWidth="0.4" />
          <circle cx={CX} cy={CY} r={113} fill="none" stroke="#cfa45c" strokeOpacity="0.22" strokeWidth="0.5" />
          {/* 36 inward-facing radial tick marks — precision counter-dial */}
          {Array.from({ length: 36 }, (_, i) => {
            const angle = (i / 36) * 2 * Math.PI - Math.PI / 2;
            const isMajor = i % 4 === 0;
            const outerR = 119;
            const innerR = isMajor ? 112 : 115;
            const color   = isMajor ? "#cfa45c" : "#a07840";
            const opacity = isMajor ? 0.60 : 0.35;
            const width   = isMajor ? 0.8 : 0.5;
            const x1 = CX + outerR * Math.cos(angle);
            const y1 = CY + outerR * Math.sin(angle);
            const x2 = CX + innerR * Math.cos(angle);
            const y2 = CY + innerR * Math.sin(angle);
            return (
              <line key={`cog-tick-${i}`}
                x1={x1} y1={y1} x2={x2} y2={y2}
                stroke={color} strokeOpacity={opacity} strokeWidth={width}
                strokeLinecap="round"
              />
            );
          })}
          {/* Hub inner boundary ring */}
          <circle cx={CX} cy={CY} r={100}
            fill="none" stroke="#cfa45c" strokeOpacity="0.12" strokeWidth="0.5" />
        </g>

        

        {/* Section quadrant labels — engraved zone markers outside gear ring */}
        {([
          { label: "SYMBOLIC",   angle: -135 },
          { label: "STRUCTURAL", angle:  -45 },
          { label: "IDENTITY",   angle:   45 },
          { label: "AUDIT",      angle:  135 },
        ]).map(({ label, angle }) => {
          const rad = (angle - 90) * (Math.PI / 180);
          const x = CX + 232 * Math.cos(rad);
          const y = CY + 232 * Math.sin(rad);
          return (
            <text key={label} x={x} y={y}
              textAnchor="middle" dominantBaseline="middle"
              fontSize="9" fontFamily="'JetBrains Mono', monospace"
              fill="#cfa45c" fillOpacity="0.50" letterSpacing="1.5">
              {label}
            </text>
          );
        })}

        {phaseTimeline.filter(p => p.state === "complete").map(p => {
          const nextNum = p.phaseNumber + 1;
          const nextEntry = phaseTimeline.find(e => e.phaseNumber === nextNum);
          if (!nextEntry) return null;
          return (
            <path key={`arc-${p.phaseNumber}`}
              d={buildArcPath(p.phaseNumber - 1, nextNum - 1)}
              fill="none"
              stroke="#cfa45c"
              strokeOpacity="0.30"
              strokeWidth="1.2"
            />
          );
        })}

        {activePhaseNum !== null && (() => {
          const nodePos = getNodePos(activePhaseNum - 1);
          const angle = ((activePhaseNum - 1) / TOTAL) * 2 * Math.PI - Math.PI / 2;
          const startX = CX + SIGIL_RADIUS * Math.cos(angle);
          const startY = CY + SIGIL_RADIUS * Math.sin(angle);
          return (
            <>
              <line x1={startX} y1={startY} x2={nodePos.x} y2={nodePos.y}
                stroke="#f5d27a" strokeOpacity="0.18" strokeWidth="1.5" />
              <line x1={startX} y1={startY} x2={nodePos.x} y2={nodePos.y}
                stroke="#f5d27a" strokeOpacity="0.55" strokeWidth="0.6"
                strokeDasharray="3 4" className="animate-gold-pulse" />
            </>
          );
        })()}

        {Array.from({ length: TOTAL }, (_, i) => {
          const num = i + 1;
          const pos = getNodePos(i);
          const state = getPhaseState(num);
          const isActive = state === "processing" || state === "retry";
          const isComplete = state === "complete";
          const isError = state === "hardlock";
          const isSkipped = state === "skipped";
          const isTraveling = travelIdx === i && (runState === "idle" || runState === "error");
          const isIgniting = ignitingIdx === i;

          const angle = (i / TOTAL) * 2 * Math.PI - Math.PI / 2;

          // Dial tick mark — radial line just inside gear ring
          const tickInnerR = 172;
          const tickOuterR = 194;
          const tx1 = CX + tickInnerR * Math.cos(angle);
          const ty1 = CY + tickInnerR * Math.sin(angle);
          const tx2 = CX + tickOuterR * Math.cos(angle);
          const ty2 = CY + tickOuterR * Math.sin(angle);

          // Phase number label — clear inner zone between cog ring (R=120) and tick inner edge (R=172)
          const lx = CX + 155 * Math.cos(angle);
          const ly = CY + 155 * Math.sin(angle);

          // Tick state colors
          let tickColor = "#cfa45c";
          let tickOpacity = isSkipped ? 0.04 : isTraveling ? 0.65 : isIgniting ? 1.0 : 0.20;
          let tickWidth = isActive ? 3.2 : isIgniting ? 3.5 : isTraveling ? 2.2 : isComplete ? 2.0 : 1.4;
          let labelOpacity = isActive ? 0.96 : isComplete ? 0.70 : isTraveling ? 0.80 : isIgniting ? 1.0 : 0.42;

          if (isActive) { tickColor = "#f5d27a"; tickOpacity = 1.0; }
          if (isError)  { tickColor = "#ff5c5c"; tickOpacity = 0.90; tickWidth = 3.0; }

          return (
            <g key={`phase-${num}`}>
              {/* Traveling pulse ring */}
              {isTraveling && (
                <circle cx={pos.x} cy={pos.y} r={11}
                  fill="none" stroke="#cfa45c" strokeOpacity="0.28" strokeWidth="1"
                  className="traveling-node-pulse" />
              )}
              {/* Igniting arrival flash ring */}
              {isIgniting && (
                <circle cx={pos.x} cy={pos.y} r={13}
                  fill="none" stroke="#f5d27a" strokeOpacity="0.70" strokeWidth="1.5"
                  className="traveling-node-pulse" />
              )}
              {/* Active state node dot (at NODE_RADIUS arc center) */}
              {(isActive || isComplete || isError || isIgniting) && (
                <circle cx={pos.x} cy={pos.y}
                  r={isActive || isIgniting ? 4.5 : 3}
                  fill={isError ? "#ff5c5c" : isIgniting ? "#f5d27a" : "#cfa45c"}
                  fillOpacity={isIgniting ? 0.90 : isComplete ? 0.42 : isActive ? 1.0 : 0.28}
                  className={isActive ? "phase-node-pulse" : ""}
                />
              )}
              {/* Traveling diamond marker */}
              {isTraveling && (
                <polygon points={DiamondPoints(pos.x, pos.y, 3.5)}
                  fill="#cfa45c" fillOpacity="0.55" />
              )}
              {/* Dial tick mark — engraved radial segment */}
              <line x1={tx1} y1={ty1} x2={tx2} y2={ty2}
                stroke={tickColor}
                strokeOpacity={tickOpacity}
                strokeWidth={tickWidth}
                strokeLinecap="square"
                filter={isActive || isIgniting ? "url(#goldGlow)" : undefined}
              />
              {/* Phase number — engraved just inside gear ring */}
              <text x={lx} y={ly}
                textAnchor="middle" dominantBaseline="middle"
                fontSize={isActive ? "13" : "11"}
                fontFamily="'JetBrains Mono', monospace"
                fill={isActive ? "#f5d27a" : isError ? "#ff5c5c" : "#cfa45c"}
                fillOpacity={labelOpacity}
                fontWeight={isActive ? "700" : "400"}
                letterSpacing="0.5"
              >
                {String(num).padStart(2, "0")}
              </text>
            </g>
          );
        })}

        {transferParticle && (
          <g>
            <circle
              cx={particleX} cy={particleY} r={10}
              fill="#f5d27a"
              fillOpacity={0.10}
            />
            <polygon
              points={DiamondPoints(particleX, particleY, 5.5)}
              fill="#f5d27a"
              fillOpacity="0.92"
              stroke="#ffffff"
              strokeOpacity="0.60"
              strokeWidth="0.6"
              filter="url(#particleGlow)"
            />
            {particleProgress > 0.78 && (() => {
              const toPos = getNodePos(transferParticle.toIdx);
              const flareProgress = (particleProgress - 0.78) / 0.22;
              const flareR = 11 + flareProgress * 14;
              const flareOpacity = 0.55 * (1 - flareProgress);
              return (
                <circle
                  cx={toPos.x} cy={toPos.y}
                  r={flareR}
                  fill="#f5d27a"
                  fillOpacity={flareOpacity * 0.3}
                  stroke="#f5d27a"
                  strokeOpacity={flareOpacity}
                  strokeWidth="1"
                />
              );
            })()}
          </g>
        )}

        <circle cx={CX} cy={CY} r={SIGIL_RADIUS + 6}
          fill="none"
          stroke="#cfa45c"
          strokeOpacity={runState === "running" ? 0.50 : 0.20}
          strokeWidth={runState === "running" ? 1.5 : 0.8}
          strokeDasharray={runState === "running" ? "6 4" : "4 8"}
          className={runState === "running" ? "animate-gold-pulse" : ""}
        />

        <circle cx={CX} cy={CY} r={SIGIL_RADIUS + 14}
          fill="none"
          stroke="#cfa45c"
          strokeOpacity="0.08"
          strokeWidth="0.5"
          strokeDasharray="1 6"
        />

        <text x={CX} y={CY + 106}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="8"
          fontFamily="'Orbitron', monospace"
          fill={statusColor}
          fillOpacity="0.9"
          letterSpacing="3">
          {statusLabel}
        </text>

        {runState === "running" && (
          <text x={CX} y={CY + 120}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize="6"
            fontFamily="'JetBrains Mono', monospace"
            fill="#cfa45c"
            fillOpacity="0.50"
            letterSpacing="1">
            {completedCount} / {TOTAL}
          </text>
        )}
      </svg>

      {/* Wolf sigil — profile crop framing face */}
      <div
        className={`relative z-10 overflow-hidden ${sigilFilter}`}
        style={{
          width: SIGIL_RADIUS * 2 * scale,
          height: SIGIL_RADIUS * 2 * scale,
          borderRadius: "50%",
          border: sigilBorder,
          boxShadow: sigilGlow,
        }}
      >
        <img
          src={wolfSigilPath}
          alt="Resonance Engine Core"
          className={sigilFilter}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "center 22%",
            ...sigilStyle,
            transition: "filter 0.8s ease",
          }}
        />

        {/* Red eye overlay — blinks when processing */}
        <div
          className={runState === "running" ? "eye-blink" : ""}
          style={{
            position: "absolute",
            top: "46%",
            left: "34%",
            width: "23%",
            height: "15%",
            borderRadius: "50%",
            background: runState === "running"
              ? "radial-gradient(ellipse at 50% 50%, rgba(255,30,10,0.95) 0%, rgba(255,60,20,0.60) 35%, transparent 70%)"
              : "radial-gradient(ellipse at 50% 50%, rgba(207,120,30,0.40) 0%, transparent 60%)",
            pointerEvents: "none",
            mixBlendMode: "screen",
            transition: "background 0.8s ease",
          }}
        />

        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "50%",
            background: runState === "running"
              ? "radial-gradient(circle at 50% 50%, transparent 50%, rgba(11,15,20,0.4) 100%)"
              : "radial-gradient(circle at 50% 50%, transparent 40%, rgba(11,15,20,0.60) 100%)",
            pointerEvents: "none",
          }}
        />
      </div>
    </div>
  );
}
