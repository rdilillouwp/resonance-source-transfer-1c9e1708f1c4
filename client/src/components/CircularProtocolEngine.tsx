import wolfSigilPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773037466864.png";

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
const NODE_RADIUS = 172;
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

function buildArcPath(fromIdx: number, toIdx: number): string {
  const from = getNodePos(fromIdx);
  const to = getNodePos(toIdx);
  const mx = CX + (NODE_RADIUS + 16) * Math.cos(((fromIdx + 0.5) / TOTAL) * 2 * Math.PI - Math.PI / 2);
  const my = CY + (NODE_RADIUS + 16) * Math.sin(((fromIdx + 0.5) / TOTAL) * 2 * Math.PI - Math.PI / 2);
  return `M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`;
}

export default function CircularProtocolEngine({ phaseTimeline, runState, completedCount }: CircularProtocolEngineProps) {
  const getPhaseState = (num: number): PhaseState => {
    const entry = phaseTimeline.find(p => p.phaseNumber === num);
    return entry?.state ?? "pending";
  };

  const sigilFilter = runState === "running"
    ? "sigil-running"
    : runState === "completed"
    ? ""
    : runState === "hardlocked"
    ? ""
    : "";

  const sigilStyle: React.CSSProperties = runState === "running"
    ? { filter: "brightness(1.0) saturate(1.1)" }
    : runState === "completed"
    ? { filter: "brightness(0.9) saturate(1.0) drop-shadow(0 0 10px rgba(207,164,92,0.4))" }
    : runState === "hardlocked"
    ? { filter: "brightness(0.5) saturate(0.2) drop-shadow(0 0 10px rgba(255,92,92,0.5))" }
    : { filter: "brightness(0.6) saturate(0.7)" };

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
    : "rgba(229,233,240,0.25)";

  const activePhaseIdx = phaseTimeline.findIndex(p => p.state === "processing" || p.state === "retry");
  const activePhaseNum = activePhaseIdx >= 0 ? phaseTimeline[activePhaseIdx].phaseNumber : null;

  return (
    <div className="relative flex items-center justify-center select-none" style={{ width: 480, height: 480 }}>
      <svg
        width="480"
        height="480"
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
          <radialGradient id="centerGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#cfa45c" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#0b0f14" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="runningGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f5d27a" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#0b0f14" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Background center glow */}
        <circle cx={CX} cy={CY} r={160}
          fill={runState === "running" ? "url(#runningGrad)" : "url(#centerGrad)"} />

        {/* Outermost ring decorative */}
        <circle cx={CX} cy={CY} r={222} fill="none" stroke="#cfa45c" strokeOpacity="0.08" strokeWidth="0.5" />
        <circle cx={CX} cy={CY} r={218} fill="none" stroke="#cfa45c" strokeOpacity="0.12" strokeWidth="1" strokeDasharray="1 3" />

        {/* Tick marks — engraved dial look */}
        {Array.from({ length: 42 }, (_, i) => {
          const inner = getTickPos(i, 210);
          const outer = getTickPos(i, i % 7 === 0 ? 222 : 216);
          const isLong = i % 7 === 0;
          return (
            <line key={`tick-${i}`}
              x1={inner.x} y1={inner.y}
              x2={outer.x} y2={outer.y}
              stroke="#cfa45c"
              strokeOpacity={isLong ? 0.35 : 0.15}
              strokeWidth={isLong ? 1.2 : 0.6}
            />
          );
        })}

        {/* Cardinal point diamonds */}
        {[0, 90, 180, 270].map((deg, i) => {
          const rad = (deg - 90) * (Math.PI / 180);
          const x = CX + 197 * Math.cos(rad);
          const y = CY + 197 * Math.sin(rad);
          const s = 5;
          return (
            <polygon key={`diamond-${i}`}
              points={`${x},${y - s} ${x + s},${y} ${x},${y + s} ${x - s},${y}`}
              fill="#cfa45c"
              fillOpacity="0.5"
              stroke="#f5d27a"
              strokeOpacity="0.6"
              strokeWidth="0.5"
            />
          );
        })}

        {/* Node ring */}
        <circle cx={CX} cy={CY} r={NODE_RADIUS} fill="none" stroke="#cfa45c" strokeOpacity="0.12" strokeWidth="0.5" strokeDasharray="2 6" />

        {/* Completed arc segments between consecutive done phases */}
        {phaseTimeline.filter(p => p.state === "complete").map(p => {
          const nextNum = p.phaseNumber + 1;
          const nextEntry = phaseTimeline.find(e => e.phaseNumber === nextNum);
          if (!nextEntry) return null;
          return (
            <path key={`arc-${p.phaseNumber}`}
              d={buildArcPath(p.phaseNumber - 1, nextNum - 1)}
              fill="none"
              stroke="#cfa45c"
              strokeOpacity="0.28"
              strokeWidth="1"
            />
          );
        })}

        {/* Active tracer lines from sigil to active node */}
        {activePhaseNum !== null && (() => {
          const nodePos = getNodePos(activePhaseNum - 1);
          const angle = ((activePhaseNum - 1) / TOTAL) * 2 * Math.PI - Math.PI / 2;
          const startX = CX + SIGIL_RADIUS * Math.cos(angle);
          const startY = CY + SIGIL_RADIUS * Math.sin(angle);
          return (
            <>
              <line x1={startX} y1={startY} x2={nodePos.x} y2={nodePos.y}
                stroke="#f5d27a" strokeOpacity="0.15" strokeWidth="1.5" />
              <line x1={startX} y1={startY} x2={nodePos.x} y2={nodePos.y}
                stroke="#f5d27a" strokeOpacity="0.5" strokeWidth="0.5"
                strokeDasharray="3 4" className="animate-gold-pulse" />
            </>
          );
        })()}

        {/* Quadrant labels */}
        {[
          { label: "SYMBOLIC", angle: -135 },
          { label: "STRUCTURAL", angle: -45 },
          { label: "IDENTITY", angle: 45 },
          { label: "AUDIT", angle: 135 },
        ].map(({ label, angle }) => {
          const rad = (angle - 90) * (Math.PI / 180);
          const x = CX + 235 * Math.cos(rad);
          const y = CY + 235 * Math.sin(rad);
          return (
            <text key={label} x={x} y={y}
              textAnchor="middle" dominantBaseline="middle"
              fontSize="6" fontFamily="'JetBrains Mono', monospace"
              fill="#cfa45c" fillOpacity="0.22" letterSpacing="1.5">
              {label}
            </text>
          );
        })}

        {/* Phase nodes */}
        {Array.from({ length: TOTAL }, (_, i) => {
          const num = i + 1;
          const pos = getNodePos(i);
          const state = getPhaseState(num);
          const isActive = state === "processing" || state === "retry";
          const isComplete = state === "complete";
          const isError = state === "hardlock";
          const isSkipped = state === "skipped";

          let hexStroke = "#cfa45c";
          let hexStrokeOpacity = 0.18;
          let hexFill = "#0f1520";
          let innerFill = "none";
          let innerOpacity = 0;

          if (isActive) {
            hexStroke = "#f5d27a";
            hexStrokeOpacity = 0.9;
            hexFill = "#1a1200";
            innerFill = "#cfa45c";
            innerOpacity = 1;
          } else if (isComplete) {
            hexStroke = "#cfa45c";
            hexStrokeOpacity = 0.45;
            hexFill = "#0f1520";
            innerFill = "#cfa45c";
            innerOpacity = 0.4;
          } else if (isError) {
            hexStroke = "#ff5c5c";
            hexStrokeOpacity = 0.8;
            hexFill = "#1a0000";
            innerFill = "#ff5c5c";
            innerOpacity = 1;
          } else if (isSkipped) {
            hexStroke = "#ffffff";
            hexStrokeOpacity = 0.05;
            hexFill = "#0b0e14";
          }

          return (
            <g key={`phase-${num}`} className={isActive ? "phase-node-pulse" : ""}>
              <polygon
                points={HexagonPoints(pos.x, pos.y, 11)}
                fill={hexFill}
                stroke={hexStroke}
                strokeOpacity={hexStrokeOpacity}
                strokeWidth={isActive ? 1.5 : 1}
              />
              {(isActive || isComplete || isError) && (
                <circle
                  cx={pos.x} cy={pos.y} r={4.5}
                  fill={innerFill}
                  fillOpacity={innerOpacity}
                />
              )}
              <text
                x={pos.x}
                y={pos.y + 19}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize="6.5"
                fontFamily="'JetBrains Mono', monospace"
                fill={isActive ? "#f5d27a" : isComplete ? "#cfa45c" : isError ? "#ff5c5c" : "#cfa45c"}
                fillOpacity={isActive ? 0.9 : isComplete ? 0.5 : isError ? 0.8 : 0.22}
                fontWeight={isActive ? "700" : "400"}
              >
                {String(num).padStart(2, "0")}
              </text>
            </g>
          );
        })}

        {/* Inner ring around sigil */}
        <circle cx={CX} cy={CY} r={SIGIL_RADIUS + 6}
          fill="none"
          stroke="#cfa45c"
          strokeOpacity={runState === "running" ? 0.45 : 0.18}
          strokeWidth={runState === "running" ? 1.5 : 0.8}
          strokeDasharray={runState === "running" ? "none" : "4 8"}
          className={runState === "running" ? "animate-gold-pulse" : ""}
        />

        {/* Status label below sigil */}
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

        {/* Phase counter */}
        {runState === "running" && (
          <text x={CX} y={CY + 118}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize="6"
            fontFamily="'JetBrains Mono', monospace"
            fill="#cfa45c"
            fillOpacity="0.45"
            letterSpacing="1">
            {completedCount} / {TOTAL}
          </text>
        )}
      </svg>

      {/* Wolf sigil image — centered */}
      <div
        className={`relative z-10 overflow-hidden ${sigilFilter}`}
        style={{
          width: SIGIL_RADIUS * 2,
          height: SIGIL_RADIUS * 2,
          borderRadius: "50%",
          border: runState === "running"
            ? "2px solid rgba(245,210,122,0.5)"
            : runState === "completed"
            ? "2px solid rgba(207,164,92,0.4)"
            : runState === "hardlocked"
            ? "2px solid rgba(255,92,92,0.4)"
            : "2px solid rgba(207,164,92,0.2)",
          boxShadow: runState === "running"
            ? "0 0 20px rgba(207,164,92,0.3), inset 0 0 20px rgba(0,0,0,0.5)"
            : runState === "completed"
            ? "0 0 14px rgba(207,164,92,0.25), inset 0 0 16px rgba(0,0,0,0.5)"
            : runState === "hardlocked"
            ? "0 0 16px rgba(255,92,92,0.3), inset 0 0 16px rgba(0,0,0,0.5)"
            : "inset 0 0 20px rgba(0,0,0,0.6)",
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
            objectPosition: "center top",
            ...sigilStyle,
            transition: "filter 0.8s ease",
          }}
        />
        {/* Inner overlay for depth */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "50%",
            background: runState === "running"
              ? "radial-gradient(circle at 50% 50%, transparent 50%, rgba(11,15,20,0.4) 100%)"
              : "radial-gradient(circle at 50% 50%, transparent 40%, rgba(11,15,20,0.55) 100%)",
            pointerEvents: "none",
          }}
        />
      </div>
    </div>
  );
}
