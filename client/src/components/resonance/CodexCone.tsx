import { useMemo, useState, useRef, useEffect } from "react";
import type { RunState } from "./wheelTypes";
import type { ConeTier } from "./coneConfig";

// ── Constants ──────────────────────────────────────────────────

export const CONE_CX     = 240;
export const CONE_TOP_Y  = 38;
export const CONE_APEX_Y = 368;   // wolf sigil is centered here (~55% down from top)
const MAX_RX   = 200;
const MIN_RX   = 22;
const PERSP    = 0.285;

// Overlap factor: spacing = (ry_i + ry_{i+1}) * OVERLAP
// 0.52 → rings always overlap, regardless of N
const RING_OVERLAP = 0.52;

// ── Geometry Utilities ─────────────────────────────────────────

function ellipsePerim(rx: number, ry: number): number {
  const h = ((rx - ry) / (rx + ry)) ** 2;
  return Math.PI * (rx + ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

function eP(cx: number, cy: number, rx: number, ry: number, a: number): [number, number] {
  return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
}

function gearPath(
  cx: number, cy: number,
  outerRx: number, outerRy: number,
  n: number, depth: number,
): string {
  const pts    = n * 2;
  const iScale = Math.max(0.74, (outerRx - depth) / outerRx);
  let d = "";
  for (let i = 0; i <= pts; i++) {
    const a     = (i / pts) * 2 * Math.PI - Math.PI / 2;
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
    const a     = (i / n) * 2 * Math.PI - Math.PI / 2;
    const major = i % 6 === 0;
    const f     = major ? 0.82 : 0.90;
    const [x1, y1] = eP(cx, cy, rx, ry, a);
    const [x2, y2] = eP(cx, cy, rx * f, ry * f, a);
    d += `M ${x1.toFixed(2)} ${y1.toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)} `;
  }
  return d;
}

// ── Ring Geometry ──────────────────────────────────────────────

export interface RingGeo {
  rx: number; ry: number; cy: number;
  strokeW: number;
  toothCount: number; toothDepth: number;
  tickCount: number;
  perim: number;
}

/**
 * Computes N ring geometries using cumulative overlap-based cy positioning.
 * Each ring center is placed so it always overlaps with the adjacent ring,
 * regardless of N. Positions are then normalized to fit CONE_TOP_Y → CONE_APEX_Y.
 */
export function computeConeRings(N: number): RingGeo[] {
  if (N <= 0) return [];

  const rxArr = Array.from({ length: N }, (_, i) => {
    const t = N > 1 ? i / (N - 1) : 0;
    return MAX_RX + (MIN_RX - MAX_RX) * t;
  });
  const ryArr = rxArr.map(rx => rx * PERSP);

  if (N === 1) {
    const rx = rxArr[0], ry = ryArr[0];
    const cy = (CONE_TOP_Y + CONE_APEX_Y) / 2;
    const strokeW = Math.max(4.5, rx * 0.178);
    return [{ rx, ry, cy, strokeW, toothCount: 36, toothDepth: 4, tickCount: 24, perim: ellipsePerim(rx, ry) }];
  }

  // Cumulative positions ensuring overlap at every adjacent pair
  const rawPos: number[] = [ryArr[0]];
  for (let i = 1; i < N; i++) {
    rawPos.push(rawPos[i - 1] + (ryArr[i - 1] + ryArr[i]) * RING_OVERLAP);
  }

  // Normalize to fit CONE_TOP_Y → CONE_APEX_Y
  const rawMin   = rawPos[0];
  const rawRange = rawPos[N - 1] - rawMin;

  return rxArr.map((rx, i) => {
    const ry      = ryArr[i];
    const cy      = CONE_TOP_Y + ((rawPos[i] - rawMin) / rawRange) * (CONE_APEX_Y - CONE_TOP_Y);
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
      {/* Soft inner glow (tight, stdDeviation 1–2) */}
      <filter id="coneGlowSoft" x="-80%" y="-80%" width="260%" height="260%">
        <feGaussianBlur stdDeviation="2" result="b" />
        <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
      </filter>
      {/* Active: layered tight (1.5) + wide (6) per spec § 6 */}
      <filter id="coneGlowActive" x="-130%" y="-130%" width="360%" height="360%">
        <feGaussianBlur stdDeviation="1.5" result="tight" />
        <feGaussianBlur stdDeviation="6"   result="wide"  />
        <feMerge>
          <feMergeNode in="wide" />
          <feMergeNode in="tight" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      {/* Hardlock: sharp red seizure glow */}
      <filter id="coneGlowHardlock" x="-100%" y="-100%" width="300%" height="300%">
        <feGaussianBlur stdDeviation="3" result="b" />
        <feComposite in="SourceGraphic" in2="b" operator="over" />
      </filter>
      {/* Synthesis: wider bloom for convergence */}
      <filter id="coneGlowSynth" x="-150%" y="-150%" width="400%" height="400%">
        <feGaussianBlur stdDeviation="2" result="tight" />
        <feGaussianBlur stdDeviation="8" result="wide"  />
        <feMerge>
          <feMergeNode in="wide" />
          <feMergeNode in="tight" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      {/* Completion flare: sharp burst */}
      <filter id="coneGlowFlare" x="-200%" y="-200%" width="500%" height="500%">
        <feGaussianBlur stdDeviation="1" result="tight" />
        <feGaussianBlur stdDeviation="9" result="wide"  />
        <feMerge>
          <feMergeNode in="wide" />
          <feMergeNode in="tight" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      {/* Apex convergence halo */}
      <filter id="coneApexGlow" x="-300%" y="-300%" width="700%" height="700%">
        <feGaussianBlur stdDeviation="10" result="b" />
        <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
      </filter>
      <radialGradient id="apexLock" cx="50%" cy="50%" r="50%">
        <stop offset="0%"   stopColor="rgba(0,229,255,0.55)" />
        <stop offset="40%"  stopColor="rgba(0,229,255,0.18)" />
        <stop offset="100%" stopColor="rgba(0,229,255,0)" />
      </radialGradient>

      {/* Front/back clip for perspective split */}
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

      {/* Blueprint crosshatch */}
      {!isThumbnail && (
        <pattern id="coneHatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45 0 0)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="rgba(255,255,255,1)" strokeWidth="0.35" />
        </pattern>
      )}

      {/* Interior fill gradient */}
      <linearGradient id="coneBg" x1="0.5" y1="0" x2="0.5" y2="1">
        <stop offset="0%"   stopColor="rgba(0,229,255,0.022)" />
        <stop offset="50%"  stopColor="rgba(0,0,0,0)" />
        <stop offset="100%" stopColor="rgba(0,229,255,0.015)" />
      </linearGradient>
    </defs>
  );
}

// ── Single Ring ────────────────────────────────────────────────

interface RingProps {
  geo: RingGeo;
  tier: ConeTier;
  i: number;
  isThumbnail: boolean;
  synthesizing: boolean;
  heartbeat: number;
  retryStutter: boolean;
  flashing: boolean;
  categoryLabel?: string;
}

function ConeRing({
  geo, tier, i, isThumbnail, synthesizing, heartbeat, retryStutter, flashing, categoryLabel,
}: RingProps) {
  const { rx, ry, cy, strokeW, toothCount, toothDepth, tickCount, perim } = geo;
  const { color, state, progress } = tier;

  const isActive   = state === "active";
  const isComplete = state === "complete";
  const isHardlock = state === "hardlock";
  const isPending  = state === "pending";
  const isRetry    = state === "retry";

  const c      = isHardlock ? "#ff3b30" : color;
  const baseOp = isPending ? 0.10 : isComplete ? 0.65 : isHardlock ? 0.90 : 1.0;
  const filt   = isHardlock
    ? "url(#coneGlowHardlock)"
    : (isActive && synthesizing)
    ? "url(#coneGlowSynth)"
    : isActive
    ? "url(#coneGlowActive)"
    : undefined;

  // ── CSS Rotation ──────────────────────────────────────────────
  // Alternating direction; duration = seconds per full rotation (spec § 3: 6–12s)
  const rotClass = i % 2 === 0 ? "cone-ring-cw" : "cone-ring-ccw";
  const paused   = isComplete || isHardlock;
  let rotDur = 72; // pending: barely perceptible drift
  if (!paused) {
    if (isActive)      rotDur = synthesizing ? 4.5 : 9;
    else if (isRetry)  rotDur = 14;
  }

  // ── Retry jitter ─────────────────────────────────────────────
  const jDeg = isRetry && retryStutter
    ? Math.sin(heartbeat * Math.PI * 2 * 10) * 2.5
    : 0;

  // ── Progress arc ─────────────────────────────────────────────
  const clampedProg = Math.max(0, Math.min(1, progress));
  const dashOff     = (perim * (1 - clampedProg)).toFixed(2);

  // ── Memoized gear/tick paths ──────────────────────────────────
  const gearD = useMemo(
    () => !isThumbnail
      ? gearPath(
          CONE_CX, cy,
          rx + strokeW * 0.52,
          ry + strokeW * 0.52 * (ry / rx),
          toothCount, toothDepth,
        )
      : "",
    [cy, rx, ry, strokeW, toothCount, toothDepth, isThumbnail],
  );
  const tickD = useMemo(
    () => !isThumbnail ? ticksPath(CONE_CX, cy, rx, ry, tickCount) : "",
    [cy, rx, ry, tickCount, isThumbnail],
  );

  const origin = `${CONE_CX}px ${cy}px`;

  return (
    <g>
      {/* Floor shadow — 3D depth illusion */}
      <ellipse
        cx={CONE_CX} cy={cy + ry * 0.34}
        rx={rx * 0.88} ry={ry * 0.52}
        fill="rgba(0,0,0,0.42)"
        fillOpacity={isPending ? 0.05 : 0.26}
      />

      {/*
        3-layer motion stack (outermost → innermost):
        1. Jitter wrapper  — ±oscillation for retry state
        2. Breathing group — scale 1.0 → 1.015 for active rings (spec § 4)
        3. Rotation group  — CSS animation, 6–12s per rotation (spec § 3)
      */}
      <g style={{ transformOrigin: origin, transform: jDeg !== 0 ? `rotate(${jDeg.toFixed(3)}deg)` : undefined }}>
        <g
          className={isActive && !isThumbnail ? "cone-ring-breathe" : ""}
          style={{ transformOrigin: origin }}
        >
          <g
            className={rotClass}
            style={{
              transformOrigin: origin,
              animationDuration: `${rotDur}s`,
              animationPlayState: paused ? "paused" : "running",
            } as React.CSSProperties}
            filter={filt}
          >
            {/* Back arc (far face, very dim) */}
            <ellipse cx={CONE_CX} cy={cy} rx={rx} ry={ry}
              fill="none" stroke={c}
              strokeWidth={strokeW * 0.42}
              strokeOpacity={baseOp * 0.12}
              clipPath={`url(#coneB${i})`}
            />

            {/* Ring body — primary mass */}
            <ellipse cx={CONE_CX} cy={cy} rx={rx} ry={ry}
              fill={isPending ? "transparent" : `${c}14`}
              stroke={c}
              strokeWidth={isActive ? strokeW * 1.25 : strokeW}
              strokeOpacity={isActive ? 0.88 : isComplete ? baseOp * 0.75 : baseOp * 0.55}
            />

            {/* Front arc highlight */}
            <ellipse cx={CONE_CX} cy={cy} rx={rx} ry={ry}
              fill="none" stroke={c}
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
                fillOpacity={0.032}
              />
            )}

            {/* Gear teeth (spec § 2: 40–80, 20–40% opacity) */}
            {!isThumbnail && (
              <path d={gearD}
                fill={isPending ? "none" : `${c}1a`}
                stroke={c}
                strokeWidth={isActive ? 0.8 : 0.55}
                strokeOpacity={isActive ? 0.55 : isComplete ? baseOp * 0.38 : baseOp * 0.18}
              />
            )}

            {/* Radial tick marks */}
            {!isThumbnail && (
              <path d={tickD}
                fill="none"
                stroke={isPending ? "rgba(255,255,255,0.10)" : c}
                strokeWidth={0.45}
                strokeOpacity={isPending ? 0.22 : baseOp * 0.20}
              />
            )}
          </g>
        </g>
      </g>

      {/* ── Static progress arc (spec § 2: never rotates, reads top → CW) ── */}
      {progress > 0 && (
        <ellipse
          cx={CONE_CX} cy={cy} rx={rx} ry={ry}
          fill="none" stroke={c}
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

      {/* Active pulse ring (spec § 4: breathing outer ellipse) */}
      {isActive && !isThumbnail && (
        <ellipse
          cx={CONE_CX} cy={cy}
          rx={rx * 1.042} ry={ry * 1.042}
          fill="none" stroke={c}
          strokeWidth={1.2}
          strokeOpacity={0}
          className="cone-active-pulse"
        />
      )}

      {/* ── Completion burst flare (spec § 4: radial flare + shockwave) ── */}
      {/* Rendered OUTSIDE rotation group so it stays static while bursting */}
      {flashing && (
        <>
          {/* Primary shockwave ring — fast radial expand */}
          <ellipse
            cx={CONE_CX} cy={cy}
            rx={rx * 1.06} ry={ry * 1.06}
            fill="none" stroke={c}
            strokeWidth={strokeW * 0.65}
            strokeOpacity={1}
            filter="url(#coneGlowFlare)"
            style={{ transformOrigin: origin } as React.CSSProperties}
            className="cone-completion-flash"
          />
          {/* Secondary micro-shockwave — slightly offset timing */}
          <ellipse
            cx={CONE_CX} cy={cy}
            rx={rx * 1.12} ry={ry * 1.12}
            fill="none" stroke={c}
            strokeWidth={strokeW * 0.35}
            strokeOpacity={0.8}
            style={{ transformOrigin: origin } as React.CSSProperties}
            className="cone-completion-flash-outer"
          />
        </>
      )}

      {/* ── Category label on ring left edge ── */}
      {!isThumbnail && categoryLabel && (
        <text
          x={CONE_CX - rx - 4}
          y={cy + 3}
          textAnchor="end"
          fontFamily="'Orbitron', monospace"
          fontSize="6.5"
          letterSpacing="1.5"
          fill={c}
          fillOpacity={isPending ? 0.22 : isActive ? 1.0 : 0.65}
          filter={isActive ? "url(#coneGlowSoft)" : undefined}
          style={{ transition: "fill-opacity 0.4s ease", pointerEvents: "none" }}
        >
          {categoryLabel}
        </text>
      )}
    </g>
  );
}

// ── Main CodexCone ─────────────────────────────────────────────

export interface CodexConeProps {
  tiers: ConeTier[];
  runState: RunState;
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
  tiers, runState, heartbeat, retryStutter,
  synthesizing, isThumbnail, completedCount, totalPhases,
  statusLabel, statusColor,
}: CodexConeProps) {
  const N     = Math.max(1, tiers.length);
  const rings = useMemo(() => computeConeRings(N), [N]);

  // ── Completion flare tracking (spec § 4: brief burst on tier lock-in) ─
  const prevStates    = useRef<string[]>([]);
  const [flashingRings, setFlashingRings] = useState<Set<number>>(new Set());

  useEffect(() => {
    const newFlash: number[] = [];
    tiers.forEach((tier, i) => {
      const prev = prevStates.current[i];
      if (prev !== undefined && prev !== "complete" && tier.state === "complete") {
        newFlash.push(i);
      }
    });
    prevStates.current = tiers.map(t => t.state);

    if (newFlash.length === 0) return;

    setFlashingRings(prev => {
      const next = new Set(prev);
      newFlash.forEach(i => next.add(i));
      return next;
    });
    const timer = setTimeout(() => {
      setFlashingRings(prev => {
        const next = new Set(prev);
        newFlash.forEach(i => next.delete(i));
        return next;
      });
    }, 460); // flash duration matches CSS animation
    return () => clearTimeout(timer);
  }, [tiers]);

  // ── Silhouette paths that CONVERGE INTO the wolf apex center ──
  // The V-lines don't stop at the last ring — they terminate at CONE_APEX_Y,
  // the wolf center, making the cone a proper machine that "flows into" the wolf.
  const sillL = [
    ...rings.map((r, i) => `${i === 0 ? "M" : "L"} ${(CONE_CX - r.rx).toFixed(2)} ${r.cy.toFixed(2)}`),
    `L ${CONE_CX.toFixed(2)} ${CONE_APEX_Y.toFixed(2)}`,
  ].join(" ");
  const sillR = [
    ...rings.map((r, i) => `${i === 0 ? "M" : "L"} ${(CONE_CX + r.rx).toFixed(2)} ${r.cy.toFixed(2)}`),
    `L ${CONE_CX.toFixed(2)} ${CONE_APEX_Y.toFixed(2)}`,
  ].join(" ");

  // Interior polygon, closed at the apex point (true cone body shape)
  const interior = N >= 2
    ? [
        ...rings.map(r => [CONE_CX - r.rx, r.cy]),
        [CONE_CX, CONE_APEX_Y],
        ...[...rings].reverse().map(r => [CONE_CX + r.rx, r.cy]),
      ]
        .map((p, i) => `${i === 0 ? "M" : "L"} ${(p[0] as number).toFixed(2)} ${(p[1] as number).toFixed(2)}`)
        .join(" ") + " Z"
    : "";

  const isRunning   = runState === "running";
  const isCompleted = runState === "completed" || runState === "completed_with_errors";
  const isHardlocked = runState === "hardlocked" || runState === "hardlocked_reviewable";

  // Synthesis CSS class: drives 3-phase convergence animation (spec § 5)
  const bodyClass = synthesizing ? "cone-synthesizing" : "";

  // Apex lock glow: active during run (pulses more intensely during synthesis)
  const apexGlowOpacity = isRunning ? (synthesizing ? 0.70 : 0.42) : isCompleted ? 0.28 : 0.08;
  const apexColor = isHardlocked ? "#ff3b30" : (statusColor || "rgba(0,229,255,1)");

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
      <g className={bodyClass}>

        {/* Interior fill — fades in when analysis starts */}
        {N >= 2 && (
          <path d={interior} fill="url(#coneBg)" stroke="none"
            fillOpacity={(isRunning || isCompleted || isHardlocked) ? 1 : 0}
            style={{ transition: "fill-opacity 0.4s ease" }}
          />
        )}

        {/* Silhouette edges — near-zero in idle, fade up with run state */}
        {N >= 2 && (
          <>
            <path d={sillL} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={0.6}
              strokeOpacity={(isRunning || isCompleted || isHardlocked) ? 1 : 0.01}
              style={{ transition: "stroke-opacity 0.4s ease" }}
            />
            <path d={sillR} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={0.6}
              strokeOpacity={(isRunning || isCompleted || isHardlocked) ? 1 : 0.01}
              style={{ transition: "stroke-opacity 0.4s ease" }}
            />
          </>
        )}

        {/* Rings — rendered top (wide) → bottom (narrow) */}
        {rings.map((geo, i) => (
          <ConeRing
            key={`cr${i}`}
            geo={geo}
            tier={tiers[i]}
            i={i}
            isThumbnail={isThumbnail}
            synthesizing={synthesizing}
            heartbeat={heartbeat}
            retryStutter={retryStutter}
            flashing={flashingRings.has(i)}
            categoryLabel={tiers[i]?.categoryName}
          />
        ))}

        {/* ── Apex convergence lock — the visual terminal anchor at wolf center ── */}
        {/* This makes the cone "flow into" the wolf, not just float above it.     */}

        {/* Convergence glow halo behind wolf */}
        <ellipse
          cx={CONE_CX} cy={CONE_APEX_Y}
          rx={MIN_RX * 2.8} ry={MIN_RX * 2.8 * PERSP * 1.4}
          fill="url(#apexLock)"
          fillOpacity={apexGlowOpacity}
          filter="url(#coneApexGlow)"
          className={isRunning && !synthesizing ? "cone-apex-pulse" : ""}
          style={{ transition: "fill-opacity 0.6s ease" }}
        />

        {/* Collar rings — mechanical seam rings that transition cone → wolf */}
        {[1.55, 0.95, 0.52].map((s, j) => (
          <ellipse key={`ac${j}`}
            cx={CONE_CX} cy={CONE_APEX_Y + 12 + j * 5}
            rx={(MIN_RX * 0.55) * s}
            ry={((MIN_RX * 0.55) * s) * PERSP * 0.85}
            fill="none"
            stroke={apexColor}
            strokeWidth={0.7}
            strokeOpacity={(0.32 - j * 0.08) * (isRunning || isCompleted ? 1 : 0.4)}
          />
        ))}

        {/* Lock node — the single bright point at the apex center */}
        {!isThumbnail && (
          <ellipse
            cx={CONE_CX} cy={CONE_APEX_Y}
            rx={MIN_RX * 0.22} ry={MIN_RX * 0.22 * PERSP * 1.1}
            fill={apexColor}
            fillOpacity={isRunning ? 0.55 : isCompleted ? 0.40 : 0.18}
            filter={isRunning ? "url(#coneGlowActive)" : undefined}
            style={{ transition: "fill-opacity 0.4s ease" }}
          />
        )}
      </g>
    </>
  );
}
