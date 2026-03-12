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

function getIndicatorAngle(index: number, total: number): number {
  return (index / total) * 2 * Math.PI - Math.PI / 2;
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
  const [indicatorAngle, setIndicatorAngle] = useState<number>(-Math.PI / 2);
  const indicatorRafRef = useRef<number | null>(null);
  const indicatorTargetRef = useRef<number>(-Math.PI / 2);

  useEffect(() => {
    if (runState !== "idle" && runState !== "error") {
      setTravelIdx(-1);
      return;
    }
    const id = setInterval(() => setTravelIdx(n => (n + 1) % TOTAL), 390);
    return () => clearInterval(id);
  }, [runState]);

  useEffect(() => {
    if (runState === "idle" || runState === "error") {
      let startTime: number | null = null;
      const sweepDuration = 8200;
      const animate = (now: number) => {
        if (!startTime) startTime = now;
        const elapsed = (now - startTime) % sweepDuration;
        const progress = elapsed / sweepDuration;
        const angle = progress * 2 * Math.PI - Math.PI / 2;
        setIndicatorAngle(angle);
        indicatorRafRef.current = requestAnimationFrame(animate);
      };
      indicatorRafRef.current = requestAnimationFrame(animate);
      return () => {
        if (indicatorRafRef.current) cancelAnimationFrame(indicatorRafRef.current);
      };
    }

    const activePhaseIdx = phaseTimeline.findIndex(p => p.state === "processing" || p.state === "retry");
    if (activePhaseIdx >= 0) {
      const targetAngle = getIndicatorAngle(phaseTimeline[activePhaseIdx].phaseNumber - 1, TOTAL);
      indicatorTargetRef.current = targetAngle;
    }

    const animate = (now: number) => {
      setIndicatorAngle(prev => {
        const target = indicatorTargetRef.current;
        let diff = target - prev;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        if (Math.abs(diff) < 0.01) return target;
        return prev + diff * 0.08;
      });
      indicatorRafRef.current = requestAnimationFrame(animate);
    };
    indicatorRafRef.current = requestAnimationFrame(animate);
    return () => {
      if (indicatorRafRef.current) cancelAnimationFrame(indicatorRafRef.current);
    };
  }, [runState, phaseTimeline]);

  useEffect(() => {
    const activePhaseIdx = phaseTimeline.findIndex(p => p.state === "processing" || p.state === "retry");
    if (activePhaseIdx >= 0) {
      indicatorTargetRef.current = getIndicatorAngle(phaseTimeline[activePhaseIdx].phaseNumber - 1, TOTAL);
    }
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
    ? { filter: "brightness(1.05) saturate(1.2)" }
    : runState === "completed"
    ? { filter: "brightness(0.92) saturate(1.0) drop-shadow(0 0 10px rgba(207,164,92,0.4))" }
    : runState === "hardlocked"
    ? { filter: "brightness(0.4) saturate(0.15) drop-shadow(0 0 14px rgba(255,80,80,0.6))" }
    : { filter: "brightness(0.60) saturate(0.75)" };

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
    ? "#f97316"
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
    ? "0 0 36px rgba(249,115,22,0.55), 0 0 18px rgba(249,115,22,0.30), inset 0 0 20px rgba(0,0,0,0.5)"
    : runState === "completed"
    ? "0 0 22px rgba(207,164,92,0.38), inset 0 0 16px rgba(0,0,0,0.5)"
    : runState === "hardlocked"
    ? "0 0 24px rgba(255,80,80,0.50), inset 0 0 16px rgba(0,0,0,0.6)"
    : "0 0 12px rgba(207,164,92,0.08), inset 0 0 24px rgba(0,0,0,0.75)";

  const sigilBorder = runState === "running"
    ? "2px solid rgba(249,115,22,0.70)"
    : runState === "completed"
    ? "2px solid rgba(207,164,92,0.50)"
    : runState === "hardlocked"
    ? "2px solid rgba(255,80,80,0.55)"
    : "2px solid rgba(207,164,92,0.22)";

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

  const compassPoints = [
    { angle: -Math.PI / 2, label: "N" },
    { angle: 0,            label: "E" },
    { angle: Math.PI / 2,  label: "S" },
    { angle: Math.PI,      label: "W" },
  ];

  const completionFraction = completedCount / TOTAL;
  const completionArcStart = -Math.PI / 2;
  const completionArcEnd = completionArcStart + completionFraction * 2 * Math.PI;

  const INDICATOR_R = 222;
  const indX = CX + INDICATOR_R * Math.cos(indicatorAngle);
  const indY = CY + INDICATOR_R * Math.sin(indicatorAngle);

  const trailPoints = 6;
  const trailSpacing = 0.04;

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
          <filter id="amberGlow" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="6" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="indicatorGlow" x="-200%" y="-200%" width="500%" height="500%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="completedNodeGlow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="6" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <radialGradient id="centerGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#cfa45c" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#060a0f" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="runningGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f97316" stopOpacity="0.16" />
            <stop offset="60%" stopColor="#cfa45c" stopOpacity="0.05" />
            <stop offset="100%" stopColor="#060a0f" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="scanBeamGrad" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor={runState === "running" ? "#f97316" : "#f5d27a"} stopOpacity="0" />
            <stop offset="40%" stopColor={runState === "running" ? "#f97316" : "#f5d27a"} stopOpacity="0.09" />
            <stop offset="100%" stopColor={runState === "running" ? "#f97316" : "#f5d27a"} stopOpacity="0.60" />
          </linearGradient>
          <radialGradient id="coreBreathGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={runState === "running" ? "#f97316" : "#cfa45c"} stopOpacity="0.07" />
            <stop offset="100%" stopColor="#cfa45c" stopOpacity="0" />
          </radialGradient>
          <path
            id="counterArcPath"
            d={(() => {
              const r = SIGIL_RADIUS + 28;
              const startAngle = Math.PI * 0.65;
              const endAngle = Math.PI * 0.35;
              const x1 = CX + r * Math.cos(startAngle);
              const y1 = CY + r * Math.sin(startAngle);
              const x2 = CX + r * Math.cos(endAngle);
              const y2 = CY + r * Math.sin(endAngle);
              return `M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`;
            })()}
            fill="none"
          />
        </defs>

        <circle cx={CX} cy={CY} r={160}
          fill={runState === "running" ? "url(#runningGrad)" : "url(#centerGrad)"} />

        <circle
          cx={CX} cy={CY} r={100}
          fill="url(#coreBreathGrad)"
          className="core-breathe"
        />

        <g className={outerRingClass}>
          <circle cx={CX} cy={CY} r={230} fill="none" stroke="#cfa45c" strokeOpacity="0.06" strokeWidth="0.4" />
          <circle cx={CX} cy={CY} r={222} fill="none" stroke="#cfa45c" strokeOpacity="0.18" strokeWidth="0.5" />
          <circle cx={CX} cy={CY} r={205} fill="none" stroke="#cfa45c" strokeOpacity="0.35" strokeWidth="0.9" />
          {Array.from({ length: 60 }, (_, i) => {
            const angle = (i / 60) * 2 * Math.PI - Math.PI / 2;
            const isCardinal = i % 15 === 0;
            const isMajor   = i % 5 === 0;
            const innerR = isCardinal ? 205 : isMajor ? 207 : 208;
            const outerR = isCardinal ? 222 : isMajor ? 219 : 213;
            const color     = isCardinal ? "#f5d27a" : isMajor ? "#cfa45c" : "#a07840";
            const opacity   = isCardinal ? 0.90 : isMajor ? 0.72 : 0.44;
            const width     = isCardinal ? 1.2 : isMajor ? 0.9 : 0.55;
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
                stroke="#f5d27a" strokeOpacity="0.85" strokeWidth="1.1"
                strokeLinecap="round"
              />
            );
          })}
          {compassPoints.map(({ angle, label }) => {
            const nx = CX + 230 * Math.cos(angle);
            const ny = CY + 230 * Math.sin(angle);
            return (
              <g key={`compass-${label}`}>
                <polygon
                  points={DiamondPoints(nx, ny, 5.5)}
                  fill={runState === "running" ? "rgba(249,115,22,0.75)" : "rgba(207,164,92,0.65)"}
                  stroke={runState === "running" ? "rgba(249,115,22,0.90)" : "rgba(245,210,122,0.85)"}
                  strokeWidth="0.6"
                  filter={runState === "running" ? "url(#amberGlow)" : undefined}
                />
                <polygon
                  points={DiamondPoints(nx, ny, 2.5)}
                  fill={runState === "running" ? "#f97316" : "#f5d27a"}
                  fillOpacity="0.90"
                />
              </g>
            );
          })}
        </g>

        {completedCount > 0 && (() => {
          const r = NODE_RADIUS + 2;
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
              stroke={runState === "completed" ? "#cfa45c" : "#f97316"}
              strokeOpacity={runState === "completed" ? 0.65 : 0.50}
              strokeWidth="3"
              strokeLinecap="round"
              filter="url(#goldGlow)"
            />
          );
        })()}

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

        <circle cx={CX} cy={CY} r={NODE_RADIUS} fill="none" stroke="#cfa45c"
          strokeOpacity={runState === "running" ? 0.20 : 0.12}
          strokeWidth="0.8"
          strokeDasharray="2 6" />

        <circle cx={CX} cy={CY} r={NODE_RADIUS - 12} fill="none" stroke="#cfa45c"
          strokeOpacity="0.06" strokeWidth="0.4" strokeDasharray="1 8" />
        <circle cx={CX} cy={CY} r={NODE_RADIUS - 24} fill="none" stroke="#cfa45c"
          strokeOpacity="0.05" strokeWidth="0.3" />
        <circle cx={CX} cy={CY} r={NODE_RADIUS - 36} fill="none" stroke="#cfa45c"
          strokeOpacity="0.04" strokeWidth="0.3" strokeDasharray="2 10" />
        <circle cx={CX} cy={CY} r={NODE_RADIUS - 48} fill="none" stroke="#cfa45c"
          strokeOpacity="0.06" strokeWidth="0.4" strokeDasharray="1 5" />

        <g className={innerRingClass}>
          <circle cx={CX} cy={CY} r={120}
            fill="rgba(4,7,12,0.92)" stroke="#cfa45c" strokeOpacity="0.35" strokeWidth="1.1" />
          <circle cx={CX} cy={CY} r={119} fill="none" stroke="#cfa45c" strokeOpacity="0.28" strokeWidth="0.6" />
          <circle cx={CX} cy={CY} r={116} fill="none" stroke="#cfa45c" strokeOpacity="0.18" strokeWidth="0.4" />
          <circle cx={CX} cy={CY} r={113} fill="none" stroke="#cfa45c" strokeOpacity="0.24" strokeWidth="0.5" />
          {Array.from({ length: 36 }, (_, i) => {
            const angle = (i / 36) * 2 * Math.PI - Math.PI / 2;
            const isMajor = i % 4 === 0;
            const outerR = 119;
            const innerR = isMajor ? 112 : 115;
            const color   = isMajor ? "#cfa45c" : "#a07840";
            const opacity = isMajor ? 0.65 : 0.38;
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
          <circle cx={CX} cy={CY} r={100}
            fill="none" stroke="#cfa45c" strokeOpacity="0.14" strokeWidth="0.5" />
        </g>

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
              fill="#cfa45c" fillOpacity="0.52" letterSpacing="1.5">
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
              strokeOpacity="0.32"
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
                stroke="#f97316" strokeOpacity="0.20" strokeWidth="1.5" />
              <line x1={startX} y1={startY} x2={nodePos.x} y2={nodePos.y}
                stroke="#f97316" strokeOpacity="0.60" strokeWidth="0.6"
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

          const tickInnerR = 172;
          const tickOuterR = 194;
          const tx1 = CX + tickInnerR * Math.cos(angle);
          const ty1 = CY + tickInnerR * Math.sin(angle);
          const tx2 = CX + tickOuterR * Math.cos(angle);
          const ty2 = CY + tickOuterR * Math.sin(angle);

          const lx = CX + 155 * Math.cos(angle);
          const ly = CY + 155 * Math.sin(angle);

          const labelR = 199;
          const labelX = CX + labelR * Math.cos(angle);
          const labelY = CY + labelR * Math.sin(angle);
          const labelAngleDeg = (angle * 180) / Math.PI;
          const flip = labelAngleDeg > 90 || labelAngleDeg < -90;
          const textRotation = flip ? labelAngleDeg + 180 : labelAngleDeg;

          let tickColor = "#cfa45c";
          let tickOpacity = isSkipped ? 0.04 : isTraveling ? 0.65 : isIgniting ? 1.0 : 0.22;
          let tickWidth = isActive ? 3.2 : isIgniting ? 3.5 : isTraveling ? 2.2 : isComplete ? 2.0 : 1.4;
          let labelOpacity = isActive ? 0.96 : isComplete ? 0.72 : isTraveling ? 0.80 : isIgniting ? 1.0 : 0.44;

          if (isActive) { tickColor = "#f97316"; tickOpacity = 1.0; }
          if (isError)  { tickColor = "#ff5c5c"; tickOpacity = 0.90; tickWidth = 3.0; }

          return (
            <g key={`phase-${num}`}>
              {isComplete && (
                <circle cx={pos.x} cy={pos.y} r={10}
                  fill="#cfa45c" fillOpacity="0.08"
                  filter="url(#completedNodeGlow)"
                />
              )}
              {isTraveling && (
                <circle cx={pos.x} cy={pos.y} r={11}
                  fill="none" stroke="#cfa45c" strokeOpacity="0.30" strokeWidth="1"
                  className="traveling-node-pulse" />
              )}
              {isIgniting && (
                <circle cx={pos.x} cy={pos.y} r={13}
                  fill="none" stroke="#f97316" strokeOpacity="0.72" strokeWidth="1.5"
                  className="traveling-node-pulse" />
              )}
              {(isActive || isComplete || isError || isIgniting) && (
                <circle cx={pos.x} cy={pos.y}
                  r={isActive || isIgniting ? 4.5 : 3}
                  fill={isError ? "#ff5c5c" : isIgniting ? "#f97316" : isActive ? "#f97316" : "#cfa45c"}
                  fillOpacity={isIgniting ? 0.90 : isComplete ? 0.44 : isActive ? 1.0 : 0.28}
                  className={isActive ? "phase-node-pulse" : ""}
                />
              )}
              {isTraveling && (
                <polygon points={DiamondPoints(pos.x, pos.y, 3.5)}
                  fill="#cfa45c" fillOpacity="0.55" />
              )}
              <line x1={tx1} y1={ty1} x2={tx2} y2={ty2}
                stroke={tickColor}
                strokeOpacity={tickOpacity}
                strokeWidth={tickWidth}
                strokeLinecap="square"
                filter={isActive || isIgniting ? "url(#goldGlow)" : undefined}
              />
              <text x={lx} y={ly}
                textAnchor="middle" dominantBaseline="middle"
                fontSize={isActive ? "13" : "11"}
                fontFamily="'JetBrains Mono', monospace"
                fill={isActive ? "#f97316" : isError ? "#ff5c5c" : "#cfa45c"}
                fillOpacity={labelOpacity}
                fontWeight={isActive ? "700" : "400"}
                letterSpacing="0.5"
              >
                {String(num).padStart(2, "0")}
              </text>
              <text
                x={labelX} y={labelY}
                textAnchor="middle" dominantBaseline="middle"
                fontSize="4.2"
                fontFamily="'JetBrains Mono', monospace"
                fill={isActive ? "#f97316" : isComplete ? "#cfa45c" : isError ? "#ff5c5c" : "#8a7040"}
                fillOpacity={isActive ? 0.85 : isComplete ? 0.55 : 0.35}
                letterSpacing="0.3"
                transform={`rotate(${textRotation}, ${labelX}, ${labelY})`}
              >
                {PHASE_LABELS[num]}
              </text>
            </g>
          );
        })}

        {Array.from({ length: trailPoints }, (_, i) => {
          const trailAngle = indicatorAngle - (i + 1) * trailSpacing;
          const tx = CX + INDICATOR_R * Math.cos(trailAngle);
          const ty = CY + INDICATOR_R * Math.sin(trailAngle);
          const opacity = 0.3 * (1 - (i + 1) / (trailPoints + 1));
          return (
            <circle key={`trail-${i}`}
              cx={tx} cy={ty} r={2.5 - i * 0.3}
              fill={runState === "running" ? "#f97316" : "#cfa45c"}
              fillOpacity={opacity}
            />
          );
        })}
        <circle
          cx={indX} cy={indY} r={4}
          fill={runState === "running" ? "#f97316" : "#cfa45c"}
          fillOpacity="0.90"
          filter="url(#indicatorGlow)"
        />
        <circle
          cx={indX} cy={indY} r={2}
          fill="#fff"
          fillOpacity="0.80"
        />

        {transferParticle && (
          <g>
            <circle
              cx={particleX} cy={particleY} r={10}
              fill="#f97316"
              fillOpacity={0.12}
            />
            <polygon
              points={DiamondPoints(particleX, particleY, 5.5)}
              fill="#f97316"
              fillOpacity="0.94"
              stroke="#ffffff"
              strokeOpacity="0.50"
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
                  fill="#f97316"
                  fillOpacity={flareOpacity * 0.3}
                  stroke="#f97316"
                  strokeOpacity={flareOpacity}
                  strokeWidth="1"
                />
              );
            })()}
          </g>
        )}

        <circle cx={CX} cy={CY} r={SIGIL_RADIUS + 6}
          fill="none"
          stroke={runState === "running" ? "#f97316" : "#cfa45c"}
          strokeOpacity={runState === "running" ? 0.60 : 0.22}
          strokeWidth={runState === "running" ? 1.5 : 0.9}
          strokeDasharray={runState === "running" ? "5 3" : "4 8"}
          className={runState === "running" ? "animate-gold-pulse" : ""}
        />
        <circle cx={CX} cy={CY} r={SIGIL_RADIUS + 14}
          fill="none"
          stroke={runState === "running" ? "#f97316" : "#cfa45c"}
          strokeOpacity={runState === "running" ? 0.18 : 0.07}
          strokeWidth="0.5"
          strokeDasharray="1 6"
        />

        <text x={CX} y={CY + 106}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="8"
          fontFamily="'Orbitron', monospace"
          fill={statusColor}
          fillOpacity="0.92"
          letterSpacing="3">
          {statusLabel}
        </text>

        {runState === "running" && (
          <text
            fontSize="7"
            fontFamily="'Orbitron', monospace"
            fill="#f97316"
            fillOpacity="0.70"
            letterSpacing="2"
          >
            <textPath
              href="#counterArcPath"
              startOffset="50%"
              textAnchor="middle"
            >
              {completedCount} / {TOTAL}
            </textPath>
          </text>
        )}
      </svg>

      <div
        className={`relative z-10 ${sigilFilter}`}
        style={{
          width: SIGIL_RADIUS * 2 * scale,
          height: SIGIL_RADIUS * 2 * scale,
          borderRadius: "50%",
          overflow: "hidden",
          WebkitMaskImage: "radial-gradient(circle, #fff 100%, transparent 100%)",
          maskImage: "radial-gradient(circle, #fff 100%, transparent 100%)",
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
