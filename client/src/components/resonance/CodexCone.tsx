import { useMemo, useState, useRef, useEffect } from "react";
import type { RunState } from "./wheelTypes";
import type { ConeTier } from "./coneConfig";

// ── Constants ──────────────────────────────────────────────────

export const CONE_CX     = 240;
export const CONE_TOP_Y  = 38;   // reverted from 68; scroll issue was not SVG clipping
export const CONE_APEX_Y = 368;  // wolf sigil centered here
const MAX_RX   = 200;
const MIN_RX   = 22;
const PERSP    = 0.285;

// Overlap factor: spacing = (ry_i + ry_{i+1}) * OVERLAP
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
 * regardless of N. Positions are normalized to fit CONE_TOP_Y → CONE_APEX_Y.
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

  const rawPos: number[] = [ryArr[0]];
  for (let i = 1; i < N; i++) {
    rawPos.push(rawPos[i - 1] + (ryArr[i - 1] + ryArr[i]) * RING_OVERLAP);
  }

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
      {/* Soft inner glow */}
      <filter id="coneGlowSoft" x="-80%" y="-80%" width="260%" height="260%">
        <feGaussianBlur stdDeviation="2" result="b" />
        <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
      </filter>
      {/* Active: layered tight + wide glow */}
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

      {/* Blueprint crosshatch — active/complete rings only */}
      {!isThumbnail && (
        <pattern id="coneHatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45 0 0)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="rgba(255,255,255,1)" strokeWidth="0.35" />
        </pattern>
      )}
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
}

function ConeRing({
  geo, tier, i, isThumbnail, synthesizing, heartbeat, retryStutter, flashing,
}: RingProps) {
  const { rx, ry, cy, strokeW, toothCount, toothDepth, tickCount, perim } = geo;
  const { color, state, progress } = tier;

  const isActive   = state === "active";
  const isComplete = state === "complete";
  const isHardlock = state === "hardlock";
  const isPending  = state === "pending";
  const isRetry    = state === "retry";

  const c = isHardlock ? "#ff3b30" : color;

  const filt = isHardlock
    ? "url(#coneGlowHardlock)"
    : (isActive && synthesizing)
    ? "url(#coneGlowSynth)"
    : isActive
    ? "url(#coneGlowActive)"
    : undefined;

  // ── CSS Rotation ──────────────────────────────────────────────
  // Pending and complete rings are paused (fully stopped).
  // Hardlock: fast red seizure (3s). Active: 9s normal / 4.5s synth. Retry: 20s.
  const rotClass = i % 2 === 0 ? "cone-ring-cw" : "cone-ring-ccw";
  const paused   = isPending || isComplete;
  let rotDur = 14;
  if (!paused) {
    if (isActive)      rotDur = synthesizing ? 4.5 : 9;
    else if (isRetry)  rotDur = 20;
    else if (isHardlock) rotDur = 3; // fast seizure rotation for hardlock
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
      {/* Floor shadow — only on active and complete rings (spec point 7c) */}
      {(isActive || isComplete) && (
        <ellipse
          cx={CONE_CX} cy={cy + ry * 0.34}
          rx={rx * 0.88} ry={ry * 0.52}
          fill="rgba(0,0,0,0.42)"
          fillOpacity={isActive ? 0.26 : 0.20}
        />
      )}

      {/*
        3-layer motion stack (outermost → innermost):
        1. Jitter wrapper  — ±oscillation for retry state
        2. Breathing group — scale 1.0 → 1.015 for active rings
        3. Rotation group  — CSS animation; paused for pending/complete only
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
            {/* Pending rings: ghost-thin outline only, nothing more */}
            {isPending ? (
              <ellipse cx={CONE_CX} cy={cy} rx={rx} ry={ry}
                fill="transparent"
                stroke={c}
                strokeWidth={strokeW * 0.6}
                strokeOpacity={0.05}
              />
            ) : (
              <>
                {/* Back arc (far face, very dim) */}
                <ellipse cx={CONE_CX} cy={cy} rx={rx} ry={ry}
                  fill="none" stroke={c}
                  strokeWidth={strokeW * 0.42}
                  strokeOpacity={isComplete ? 0.08 : 0.12}
                  clipPath={`url(#coneB${i})`}
                />

                {/* Ring body — primary mass */}
                <ellipse cx={CONE_CX} cy={cy} rx={rx} ry={ry}
                  fill={isComplete ? `${c}1a` : `${c}2e`}
                  stroke={c}
                  strokeWidth={isActive ? strokeW * 1.25 : strokeW}
                  strokeOpacity={isActive ? 1.0 : isComplete ? 0.52 : isHardlock ? 0.90 : 0.72}
                />

                {/* Front arc highlight */}
                <ellipse cx={CONE_CX} cy={cy} rx={rx} ry={ry}
                  fill="none" stroke={c}
                  strokeWidth={strokeW * 0.30}
                  strokeOpacity={isComplete ? 0.18 : 0.42}
                  clipPath={`url(#coneF${i})`}
                />

                {/* Inner bevel seam — front only */}
                <ellipse cx={CONE_CX} cy={cy} rx={rx * 0.83} ry={ry * 0.83}
                  fill="none"
                  stroke="rgba(255,255,255,0.045)"
                  strokeWidth={strokeW * 0.18}
                  strokeOpacity={isComplete ? 0.52 : 1.0}
                  clipPath={`url(#coneF${i})`}
                />

                {/* Blueprint crosshatch texture */}
                {!isThumbnail && (
                  <ellipse cx={CONE_CX} cy={cy} rx={rx} ry={ry}
                    fill="url(#coneHatch)"
                    fillOpacity={isComplete ? 0.018 : 0.032}
                  />
                )}

                {/* Gear teeth */}
                {!isThumbnail && (
                  <path d={gearD}
                    fill={`${c}1a`}
                    stroke={c}
                    strokeWidth={isActive ? 0.8 : 0.55}
                    strokeOpacity={isActive ? 0.55 : isComplete ? 0.25 : 0.38}
                  />
                )}

                {/* Radial tick marks */}
                {!isThumbnail && (
                  <path d={tickD}
                    fill="none"
                    stroke={c}
                    strokeWidth={0.45}
                    strokeOpacity={isActive ? 0.28 : isComplete ? 0.15 : 0.22}
                  />
                )}
              </>
            )}
          </g>
        </g>
      </g>

      {/* Lock seam — static ellipse drawn OUTSIDE the rotation group.
          Appears only on completed rings, never rotates, marks the tier as locked. */}
      {isComplete && (
        <ellipse cx={CONE_CX} cy={cy} rx={rx * 1.01} ry={ry * 1.01}
          fill="none" stroke={c}
          strokeWidth={0.8}
          strokeOpacity={0.35}
        />
      )}

      {/* Static progress arc — never rotates, reads top → CW */}
      {!isPending && progress > 0 && (
        <ellipse
          cx={CONE_CX} cy={cy} rx={rx} ry={ry}
          fill="none" stroke={c}
          strokeWidth={Math.max(2.5, strokeW * 1.20)}
          strokeLinecap="round"
          strokeDasharray={`${perim.toFixed(2)} ${perim.toFixed(2)}`}
          strokeDashoffset={dashOff}
          strokeOpacity={isActive ? 0.95 : 0.70}
          transform={`rotate(-90 ${CONE_CX} ${cy})`}
          filter={isActive ? "url(#coneGlowActive)" : isComplete ? "url(#coneGlowSoft)" : undefined}
          style={{ transition: "stroke-dashoffset 0.92s cubic-bezier(0.4, 0, 0.2, 1)" }}
        />
      )}

      {/* Active pulse ring — outer breathing ellipse */}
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

      {/* Data sweep arc — short bright arc orbiting the active ring independently */}
      {isActive && !isThumbnail && (
        <g
          className="cone-data-sweep"
          style={{ transformOrigin: `${CONE_CX}px ${cy}px` } as React.CSSProperties}
        >
          <ellipse
            cx={CONE_CX} cy={cy} rx={rx} ry={ry}
            fill="none" stroke={c}
            strokeWidth={strokeW * 0.45}
            strokeLinecap="round"
            strokeDasharray={`${(perim * 35 / 360).toFixed(2)} ${perim.toFixed(2)}`}
            strokeOpacity={0.82}
            filter="url(#coneGlowActive)"
          />
        </g>
      )}

      {/* Completion burst flare — rendered outside rotation group */}
      {flashing && (
        <>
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

      {/* Ring face label — category name on front face, never rotates */}
      {!isThumbnail && (
        <text
          x={CONE_CX} y={cy + 2}
          textAnchor="middle"
          fontFamily="'Orbitron', monospace"
          fontSize={7}
          letterSpacing={1.5}
          fill="white"
          fillOpacity={isPending ? 0.10 : isActive ? 0.75 : 0.40}
          clipPath={`url(#coneF${i})`}
          style={{ pointerEvents: "none" }}
        >
          {(tier.categoryName ?? "").slice(0, 9).toUpperCase()}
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

  // ── Completion flare tracking (brief burst on tier lock-in) ───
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
    }, 460);
    return () => clearTimeout(timer);
  }, [tiers]);

  const isRunning    = runState === "running";
  const isCompleted  = runState === "completed" || runState === "completed_with_errors";
  const isHardlocked = runState === "hardlocked" || runState === "hardlocked_reviewable";

  // Synthesis CSS class drives 3-phase convergence animation
  const bodyClass = synthesizing ? "cone-synthesizing" : "";

  // Apex lock glow — intensifies during synthesis (0.85) and run (0.42)
  const apexGlowOpacity = isRunning ? (synthesizing ? 0.85 : 0.42) : isCompleted ? 0.32 : 0.10;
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

      {/* ── Cone body — rings form the cone, no outline or fill overlay ── */}
      <g className={bodyClass}>

        {/* Rings — rendered top (wide) → bottom (narrow).
            The graduated ring sizes (MAX_RX=200 → MIN_RX=22) create the
            cone silhouette. No silhouette lines or interior fill are needed. */}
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
          />
        ))}

        {/* Stack cursor — bright dot on left silhouette edge marking the active tier */}
        {isRunning && !isThumbnail && (() => {
          const activeTierIdx = tiers.findIndex(t => t.state === "active");
          if (activeTierIdx < 0) return null;
          const cursorRing = rings[activeTierIdx];
          return (
            <g style={{
              transform: `translate(${(CONE_CX - cursorRing.rx).toFixed(2)}px, ${cursorRing.cy.toFixed(2)}px)`,
              transition: "transform 0.8s cubic-bezier(0.4, 0, 0.2, 1)",
            }}>
              <ellipse cx={0} cy={0} rx={5} ry={3}
                fill={apexColor} fillOpacity={0.92}
                filter="url(#coneGlowActive)"
              />
            </g>
          );
        })()}

        {/* ── Apex — the visual endpoint the cone funnels into ── */}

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

        {/* Wolf seat ring — permanent frame around the wolf sigil.
            Always visible; brightens when analysis is running or complete.
            This is the visual terminus that the cone feeds into. */}
        <ellipse
          cx={CONE_CX} cy={CONE_APEX_Y}
          rx={108} ry={108 * PERSP * 1.1}
          fill="none"
          stroke={apexColor}
          strokeWidth={1.4}
          strokeOpacity={(isRunning || isCompleted) ? 0.55 : 0.28}
          style={{ transition: "stroke-opacity 0.5s ease" }}
        />

        {/* Collar rings — mechanical seam rings transitioning cone → wolf.
            Always visible (no run-state gating); decreasing opacity per collar. */}
        {[1.55, 0.95, 0.52].map((s, j) => (
          <ellipse key={`ac${j}`}
            cx={CONE_CX} cy={CONE_APEX_Y + 12 + j * 5}
            rx={(MIN_RX * 0.55) * s}
            ry={((MIN_RX * 0.55) * s) * PERSP * 0.85}
            fill="none"
            stroke={apexColor}
            strokeWidth={0.7}
            strokeOpacity={0.45 - j * 0.10}
          />
        ))}

        {/* Lock node — single bright point at apex center */}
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
