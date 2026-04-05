import { useMemo, useCallback } from "react";
import type { RunState } from "./wheelTypes";
import type { ConeTier } from "./coneConfig";

// ── Constants ──────────────────────────────────────────────────

export const CONE_CX    = 240;
export const CONE_TOP_Y = 52;
export const CONE_APEX_Y = 393;
const MAX_RX = 185;
const MIN_RX  = 22;
const PERSP   = 0.28;

// ── Geometry Utilities ─────────────────────────────────────────

function ellipsePerim(rx: number, ry: number): number {
  const h = ((rx - ry) / (rx + ry)) ** 2;
  return Math.PI * (rx + ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

function eP(cx: number, cy: number, rx: number, ry: number, a: number): [number, number] {
  return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
}

function gearPath(cx: number, cy: number, outerRx: number, outerRy: number, n: number, depth: number): string {
  const pts = n * 2;
  const iScale = Math.max(0.74, (outerRx - depth) / outerRx);
  let d = "";
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * 2 * Math.PI - Math.PI / 2;
    const outer = i % 2 === 0;
    const px = cx + (outer ? outerRx : outerRx * iScale) * Math.cos(a);
    const py = cy + (outer ? outerRy : outerRy * iScale) * Math.sin(a);
    d += `${i === 0 ? "M" : "L"} ${px.toFixed(2)} ${py.toFixed(2)} `;
  }
  return d + "Z";
}

function ticksPath(cx: number, cy: number, rx: number, ry: number, n: number): string {
  let d = "";
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI - Math.PI / 2;
    const major = i % 6 === 0;
    const f = major ? 0.82 : 0.90;
    const [x1, y1] = eP(cx, cy, rx, ry, a);
    const [x2, y2] = eP(cx, cy, rx * f, ry * f, a);
    d += `M ${x1.toFixed(2)} ${y1.toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)} `;
  }
  return d;
}

export interface RingGeo {
  rx: number; ry: number; cy: number;
  strokeW: number;
  toothCount: number; toothDepth: number;
  tickCount: number;
  perim: number;
}

export function computeConeRings(N: number): RingGeo[] {
  return Array.from({ length: N }, (_, i) => {
    const t = N > 1 ? i / (N - 1) : 0;
    const rx     = MAX_RX + (MIN_RX - MAX_RX) * t;
    const ry     = rx * PERSP;
    const cy     = CONE_TOP_Y + t * (CONE_APEX_Y - CONE_TOP_Y);
    const strokeW = Math.max(4.5, rx * 0.178);
    const toothCount = Math.round(24 + (rx / MAX_RX) * 36);
    const toothDepth = Math.max(2.2, rx * 0.058);
    const tickCount  = Math.round(18 + (rx / MAX_RX) * 24);
    const perim = ellipsePerim(rx, ry);
    return { rx, ry, cy, strokeW, toothCount, toothDepth, tickCount, perim };
  });
}

// ── SVG Defs ───────────────────────────────────────────────────

function ConeDefs({ rings, isThumbnail }: { rings: RingGeo[]; isThumbnail: boolean }) {
  return (
    <defs>
      <filter id="coneGlowSoft" x="-80%" y="-80%" width="260%" height="260%">
        <feGaussianBlur stdDeviation="2.5" result="b" />
        <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
      </filter>
      <filter id="coneGlowActive" x="-130%" y="-130%" width="360%" height="360%">
        <feGaussianBlur stdDeviation="1.5" result="tight" />
        <feGaussianBlur stdDeviation="7"   result="wide"  />
        <feMerge>
          <feMergeNode in="wide" />
          <feMergeNode in="tight" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <filter id="coneGlowHardlock" x="-100%" y="-100%" width="300%" height="300%">
        <feGaussianBlur stdDeviation="4.5" result="b" />
        <feComposite in="SourceGraphic" in2="b" operator="over" />
      </filter>
      {rings.map((r, i) => (
        <clipPath key={`cf${i}`} id={`coneF${i}`}>
          <rect x={CONE_CX - 400} y={r.cy} width={800} height={600} />
        </clipPath>
      ))}
      {rings.map((r, i) => (
        <clipPath key={`cb${i}`} id={`coneB${i}`}>
          <rect x={CONE_CX - 400} y={r.cy - 600} width={800} height={600} />
        </clipPath>
      ))}
      {!isThumbnail && (
        <pattern id="coneHatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45 0 0)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="rgba(255,255,255,1)" strokeWidth="0.35" />
        </pattern>
      )}
      <linearGradient id="coneBg" x1="0.5" y1="0" x2="0.5" y2="1">
        <stop offset="0%"   stopColor="rgba(0,229,255,0.018)" />
        <stop offset="50%"  stopColor="rgba(0,0,0,0)" />
        <stop offset="100%" stopColor="rgba(0,229,255,0.012)" />
      </linearGradient>
    </defs>
  );
}

// ── Single Ring ────────────────────────────────────────────────

interface RingProps {
  geo: RingGeo;
  tier: ConeTier;
  rotDeg: number;
  isThumbnail: boolean;
  synthesizing: boolean;
  i: number;
}

function ConeRing({ geo, tier, rotDeg, isThumbnail, synthesizing, i }: RingProps) {
  const { rx, ry, cy, strokeW, toothCount, toothDepth, tickCount, perim } = geo;
  const { color, state, progress } = tier;

  const isActive   = state === "active";
  const isComplete = state === "complete";
  const isHardlock = state === "hardlock";
  const isPending  = state === "pending";

  const c      = isHardlock ? "#ff3b30" : color;
  const baseOp = isPending ? 0.20 : isComplete ? 0.50 : isHardlock ? 0.90 : 1.0;
  const filt   = isHardlock
    ? "url(#coneGlowHardlock)"
    : isActive
    ? "url(#coneGlowActive)"
    : undefined;

  // Progress arc — strokeDasharray trick: visible length = perim - dashoffset
  const dashOff = (perim * (1 - Math.max(0, Math.min(1, progress)))).toFixed(2);

  const gearD = useMemo(
    () => !isThumbnail
      ? gearPath(CONE_CX, cy, rx + strokeW * 0.52, ry + strokeW * 0.52 * (ry / rx), toothCount, toothDepth)
      : "",
    [cy, rx, ry, strokeW, toothCount, toothDepth, isThumbnail],
  );

  const tickD = useMemo(
    () => !isThumbnail ? ticksPath(CONE_CX, cy, rx, ry, tickCount) : "",
    [cy, rx, ry, tickCount, isThumbnail],
  );

  return (
    <g>
      {/* Floor shadow — gives 3D depth illusion */}
      <ellipse
        cx={CONE_CX} cy={cy + ry * 0.34} rx={rx * 0.88} ry={ry * 0.55}
        fill="rgba(0,0,0,0.45)"
        fillOpacity={isPending ? 0.06 : 0.30}
      />

      {/* ── Rotating mechanical core ── */}
      <g
        style={{ transformOrigin: `${CONE_CX}px ${cy}px`, transform: `rotate(${rotDeg.toFixed(3)}deg)` }}
        filter={filt}
      >
        {/* Back arc (far face of ring — very dim) */}
        <ellipse cx={CONE_CX} cy={cy} rx={rx} ry={ry}
          fill="none"
          stroke={c}
          strokeWidth={strokeW * 0.42}
          strokeOpacity={baseOp * 0.12}
          clipPath={`url(#coneB${i})`}
        />

        {/* Ring body — primary mass */}
        <ellipse cx={CONE_CX} cy={cy} rx={rx} ry={ry}
          fill={isPending ? "transparent" : `${c}14`}
          stroke={c}
          strokeWidth={strokeW}
          strokeOpacity={baseOp * 0.60}
        />

        {/* Front arc highlight — brighter facing-side edge */}
        <ellipse cx={CONE_CX} cy={cy} rx={rx} ry={ry}
          fill="none"
          stroke={c}
          strokeWidth={strokeW * 0.30}
          strokeOpacity={baseOp * 0.42}
          clipPath={`url(#coneF${i})`}
        />

        {/* Inner bevel seam — front only */}
        <ellipse cx={CONE_CX} cy={cy} rx={rx * 0.83} ry={ry * 0.83}
          fill="none"
          stroke="rgba(255,255,255,0.045)"
          strokeWidth={strokeW * 0.18}
          strokeOpacity={baseOp}
          clipPath={`url(#coneF${i})`}
        />

        {/* Blueprint crosshatch texture */}
        {!isThumbnail && !isPending && (
          <ellipse cx={CONE_CX} cy={cy} rx={rx} ry={ry}
            fill="url(#coneHatch)"
            stroke="none"
            fillOpacity={0.032}
          />
        )}

        {/* Gear teeth */}
        {!isThumbnail && (
          <path
            d={gearD}
            fill={isPending ? "none" : `${c}1a`}
            stroke={c}
            strokeWidth={0.55}
            strokeOpacity={baseOp * 0.24}
          />
        )}

        {/* Radial tick marks */}
        {!isThumbnail && (
          <path
            d={tickD}
            fill="none"
            stroke={isPending ? "rgba(255,255,255,0.10)" : c}
            strokeWidth={0.45}
            strokeOpacity={isPending ? 0.22 : baseOp * 0.20}
          />
        )}
      </g>

      {/* ── Static progress arc (never rotates — always reads from top CW) ── */}
      {progress > 0 && (
        <ellipse
          cx={CONE_CX} cy={cy} rx={rx} ry={ry}
          fill="none"
          stroke={c}
          strokeWidth={Math.max(2.5, strokeW * 1.20)}
          strokeLinecap="round"
          strokeDasharray={`${perim.toFixed(2)} ${perim.toFixed(2)}`}
          strokeDashoffset={dashOff}
          strokeOpacity={isPending ? 0.45 : isActive ? 0.95 : 0.70}
          transform={`rotate(-90 ${CONE_CX} ${cy})`}
          filter={isActive ? "url(#coneGlowActive)" : isComplete ? "url(#coneGlowSoft)" : undefined}
          style={{ transition: "stroke-dashoffset 0.92s cubic-bezier(0.4, 0, 0.2, 1)" }}
        />
      )}

      {/* Outer pulse ring on active tier */}
      {isActive && !isThumbnail && (
        <ellipse
          cx={CONE_CX} cy={cy} rx={rx * 1.042} ry={ry * 1.042}
          fill="none"
          stroke={c}
          strokeWidth={1.2}
          strokeOpacity={0}
          className="cone-active-pulse"
          style={{ ["--cone-pulse-color" as string]: c }}
        />
      )}
    </g>
  );
}

// ── Main CodexCone ─────────────────────────────────────────────

export interface CodexConeProps {
  tiers: ConeTier[];
  runState: RunState;
  cogRotation: number;
  heartbeat: number;
  retryStutter: boolean;
  synthesizing: boolean;
  isThumbnail: boolean;
  completedCount: number;
  totalPhases: number;
  statusLabel: string;
  statusColor: string;
}

export function CodexCone({
  tiers, runState, cogRotation, heartbeat, retryStutter,
  synthesizing, isThumbnail, completedCount, totalPhases,
  statusLabel, statusColor,
}: CodexConeProps) {
  const N = Math.max(1, tiers.length);
  const rings = useMemo(() => computeConeRings(N), [N]);

  const getRingRot = useCallback((i: number, tier: ConeTier): number => {
    const dir = i % 2 === 0 ? 1 : -1;
    let spd = 0;
    if (tier.state === "complete" || tier.state === "hardlock") {
      spd = 0;
    } else if (tier.state === "active") {
      spd = synthesizing ? 2.4 : 1.78;
    } else if (tier.state === "retry") {
      spd = 0.55;
    } else if (tier.state === "pending") {
      spd = 0.06;
    } else {
      spd = 0.18;
    }
    let rot = cogRotation * dir * spd * 0.1;
    if (tier.state === "retry" && retryStutter) {
      rot += Math.sin(heartbeat * Math.PI * 2 * 8) * 2.8;
    }
    return rot;
  }, [cogRotation, heartbeat, retryStutter, synthesizing]);

  // Cone silhouette edge lines (structural connective tissue)
  const sillL = rings.map((r, i) => `${i === 0 ? "M" : "L"} ${(CONE_CX - r.rx).toFixed(2)} ${r.cy.toFixed(2)}`).join(" ");
  const sillR = rings.map((r, i) => `${i === 0 ? "M" : "L"} ${(CONE_CX + r.rx).toFixed(2)} ${r.cy.toFixed(2)}`).join(" ");

  // Interior fill polygon (connects ring edges into one body)
  const interior = N >= 2
    ? [
        ...rings.map(r => [CONE_CX - r.rx, r.cy]),
        ...[...rings].reverse().map(r => [CONE_CX + r.rx, r.cy]),
      ]
        .map((p, i) => `${i === 0 ? "M" : "L"} ${(p[0] as number).toFixed(2)} ${(p[1] as number).toFixed(2)}`)
        .join(" ") + " Z"
    : "";

  const isRunning   = runState === "running";
  const isCompleted = runState === "completed" || runState === "completed_with_errors";

  return (
    <>
      <ConeDefs rings={rings} isThumbnail={isThumbnail} />

      {/* Status text — above the cone */}
      {!isThumbnail && (
        <>
          <text x={CONE_CX} y={21} textAnchor="middle"
            fontFamily="'Orbitron', monospace" fontSize="8.5" letterSpacing="3"
            fill={statusColor} fillOpacity={0.80}
            data-testid="engine-status">
            {statusLabel}
          </text>
          <text x={CONE_CX} y={36} textAnchor="middle"
            fontFamily="'Orbitron', monospace" fontSize="7.5" letterSpacing="2.5"
            fill={isRunning ? "#00e5ff" : isCompleted ? "#00b8d4" : "#8B7355"}
            fillOpacity={isRunning ? 0.72 : 0.48}>
            STEP {completedCount} OF {totalPhases}
          </text>
        </>
      )}

      {/* ── Cone body ── */}
      <g className={synthesizing ? "cone-synthesizing" : ""}>

        {/* Interior fill — structural body */}
        {N >= 2 && (
          <path d={interior} fill="url(#coneBg)" stroke="none" />
        )}

        {/* Silhouette edges — connect the rings visually */}
        {N >= 2 && (
          <>
            <path d={sillL} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={0.55} />
            <path d={sillR} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={0.55} />
          </>
        )}

        {/* Rings — rendered top to bottom */}
        {rings.map((geo, i) => (
          <ConeRing
            key={`cr${i}`}
            geo={geo}
            tier={tiers[i]}
            rotDeg={getRingRot(i, tiers[i])}
            isThumbnail={isThumbnail}
            synthesizing={synthesizing}
            i={i}
          />
        ))}

        {/* Apex collar rings — transition to sigil */}
        {!isThumbnail && N >= 2 && [1.55, 0.95, 0.52].map((s, j) => (
          <ellipse key={`ac${j}`}
            cx={CONE_CX} cy={CONE_APEX_Y + 14 + j * 6}
            rx={(MIN_RX * 0.52) * s}
            ry={((MIN_RX * 0.52) * s) * PERSP * 0.8}
            fill="none"
            stroke={statusColor || "rgba(0,229,255,0.4)"}
            strokeWidth={0.65}
            strokeOpacity={0.28 - j * 0.07}
          />
        ))}
      </g>
    </>
  );
}
