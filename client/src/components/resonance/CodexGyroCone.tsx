import { useMemo, useEffect } from "react";
import type { CircularProtocolEngineProps, PhaseTimelineEntry, PhaseState } from "./wheelTypes";
import type { ConeTier } from "./coneConfig";
import { useWheelState } from "./wheelState";
import { classifyPhase } from "./wheelMath";
import { CenterCoreHTML } from "./CenterCore";

// ── SVG canvas ──────────────────────────────────────────────────────────
const VB_W  = 480;
const VB_H  = 460;
const CX    = 240;

// ── Funnel geometry ─────────────────────────────────────────────────────
const TOP_Y  = 60;
const BOT_Y  = 354;
const APEX_Y = 416;
const PERSP  = 0.24; // ry = rx * PERSP (shallow foreshortening)

// ── State colours ────────────────────────────────────────────────────────
// PENDING spec: dim amber/gold — visible as a ghost ring, not the tier color
const PENDING_COLOR  = "#c8922a";   // dim gold (spec: #3d2e0a area, but brighter base)
const HARDLOCK_COLOR = "#dc2626";
const RETRY_COLOR    = "#f59e0b";
const SYNTH_COLOR    = "#c084fc";

// ── Ring definitions (widest top → narrowest bottom) ───────────────────
// Colors match the CODEX spec: blue, violet, teal, amber, purple
const RING_DEFS = [
  { key: "READING",   rx: 200, strokeW: 22, speed: 22, cw: true,  color: "#00e5ff", glow: "rgba(0,229,255,0.65)"   },
  { key: "ANALYSIS",  rx: 156, strokeW: 18, speed: 16, cw: false, color: "#8b5cf6", glow: "rgba(139,92,246,0.65)"  },
  { key: "STRUCTURE", rx: 116, strokeW: 14, speed: 11, cw: true,  color: "#34d399", glow: "rgba(52,211,153,0.65)"  },
  { key: "QUALITY",   rx:  80, strokeW: 12, speed:  8, cw: false, color: "#f59e0b", glow: "rgba(245,158,11,0.65)"  },
  { key: "PSYCH",     rx:  48, strokeW:  9, speed:  5, cw: true,  color: "#a855f7", glow: "rgba(168,85,247,0.65)"  },
] as const;

const N_RINGS = RING_DEFS.length;

// Distribute ring centre-y evenly across funnel
const RING_CY = RING_DEFS.map((_, i) =>
  N_RINGS > 1 ? TOP_Y + (i / (N_RINGS - 1)) * (BOT_Y - TOP_Y) : (TOP_Y + BOT_Y) / 2
);

// ── Math helpers ────────────────────────────────────────────────────────
function ePoint(cx: number, cy: number, rx: number, ry: number, angleDeg: number): [number, number] {
  const a = angleDeg * (Math.PI / 180);
  return [+(cx + rx * Math.cos(a)).toFixed(2), +(cy + ry * Math.sin(a)).toFixed(2)];
}

function ellipticArcPath(
  cx: number, cy: number,
  rx: number, ry: number,
  a1Deg: number, a2Deg: number,
): string {
  const [x1, y1] = ePoint(cx, cy, rx, ry, a1Deg);
  const [x2, y2] = ePoint(cx, cy, rx, ry, a2Deg);
  const span = Math.abs(a2Deg - a1Deg);
  const large = span > 180 ? 1 : 0;
  return `M ${x1} ${y1} A ${rx} ${ry} 0 ${large} 1 ${x2} ${y2}`;
}

function ellipPerim(rx: number, ry: number): number {
  const h = ((rx - ry) / (rx + ry)) ** 2;
  return Math.PI * (rx + ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

// ── Gear teeth ──────────────────────────────────────────────────────────
// 36 teeth per ring (every 4th is a major "key tooth"). Full mode only.
// Thick stroke (4–6px) gives the visual impression of solid rectangular tabs
// protruding from the outer rim — matching the gear-notch look in the reference images.
function GearTeeth({
  cx, cy, rx, ry, color, opacity,
}: { cx: number; cy: number; rx: number; ry: number; color: string; opacity: number }) {
  const N_TEETH = 36;
  const items = Array.from({ length: N_TEETH }, (_, t) => {
    const aDeg = (t / N_TEETH) * 360;
    const major = t % 4 === 0;
    const innerScale = 1.00;
    const outerScale = major ? 1.125 : 1.08;
    const strokeW    = major ? 4.5   : 3.2;
    const [ix, iy] = ePoint(cx, cy, rx * innerScale, ry * innerScale, aDeg);
    const [ox, oy] = ePoint(cx, cy, rx * outerScale, ry * outerScale, aDeg);
    return (
      <line key={t} x1={ix} y1={iy} x2={ox} y2={oy}
        stroke={color} strokeWidth={strokeW} strokeOpacity={opacity} strokeLinecap="square"
      />
    );
  });
  return <>{items}</>;
}

// ── Rotation direction arrows ────────────────────────────────────────────
// 3 small triangular arrowheads at 120° intervals, static (outside rotation group).
// Each points tangentially in the CW or CCW direction of the ring.
function RotationArrows({
  cx, cy, rx, ry, cw, color, opacity,
}: { cx: number; cy: number; rx: number; ry: number; cw: boolean; color: string; opacity: number }) {
  const arrows = [30, 150, 270].map(angleDeg => {
    const θ = angleDeg * (Math.PI / 180);
    const px = cx + rx * 1.13 * Math.cos(θ);
    const py = cy + ry * 1.13 * Math.sin(θ);
    const txRaw = cw ?  Math.sin(θ) : -Math.sin(θ);
    const tyRaw = cw ? -Math.cos(θ) :  Math.cos(θ);
    const tx = txRaw * rx; const ty = tyRaw * ry;
    const tLen = Math.sqrt(tx * tx + ty * ty) || 1;
    const tnx = tx / tLen; const tny = ty / tLen;
    const nnx = -tny; const nny = tnx;
    const tipSize = 5.8; const halfW = 2.5;
    const bx = px - tnx * tipSize; const by = py - tny * tipSize;
    const lx = bx + nnx * halfW; const ly = by + nny * halfW;
    const rx2 = bx - nnx * halfW; const ry2 = by - nny * halfW;
    return (
      <polygon key={angleDeg}
        points={`${px.toFixed(1)},${py.toFixed(1)} ${lx.toFixed(1)},${ly.toFixed(1)} ${rx2.toFixed(1)},${ry2.toFixed(1)}`}
        fill={color} fillOpacity={opacity}
      />
    );
  });
  return <>{arrows}</>;
}

// ── State helpers ────────────────────────────────────────────────────────
// Synthesis overrides ALL arc colors to purple — no red/orange leaks through.
function segmentColor(
  phaseState: PhaseState,
  isPhaseActive: boolean,
  ringColor: string,
  synthesizing: boolean,
): { color: string; opacity: number } {
  if (synthesizing) return { color: SYNTH_COLOR, opacity: 0.88 };
  if (phaseState === "hardlock") return { color: HARDLOCK_COLOR, opacity: 0.90 };
  if (phaseState === "retry")    return { color: RETRY_COLOR, opacity: 0.85 };
  if (isPhaseActive || phaseState === "processing") return { color: ringColor, opacity: 0.95 };
  if (phaseState === "complete") return { color: ringColor, opacity: 0.70 };
  return { color: PENDING_COLOR, opacity: 0.12 };
}

function labelOpacity(phaseState: PhaseState, isPhaseActive: boolean): number {
  if (isPhaseActive || phaseState === "processing") return 1.0;
  if (phaseState === "complete") return 0.38;
  return 0.09;
}

function computeRingState(
  category: string,
  phaseTimeline: PhaseTimelineEntry[],
  getState: (n: number) => PhaseState,
  activePhaseNum: number | null,
  synthesizing: boolean,
): { state: ConeTier["state"]; progress: number; hasPhases: boolean } {
  const phases = phaseTimeline
    .filter(p => p.state !== "skipped")
    .filter(p => classifyPhase(p.phaseNumber, p.label ?? `P${p.phaseNumber}`, p.phaseId) === category)
    .map(p => p.phaseNumber);

  if (phases.length === 0) return { state: "pending", progress: 0, hasPhases: false };

  const done        = phases.filter(n => getState(n) === "complete").length;
  const isActive    = !synthesizing && activePhaseNum !== null && phases.includes(activePhaseNum);
  const hasRetry    = phases.some(n => getState(n) === "retry");
  const hasHardlock = phases.some(n => getState(n) === "hardlock");
  const progress    = done / phases.length;

  let state: ConeTier["state"];
  if (hasHardlock)                 state = "hardlock";
  else if (hasRetry)               state = "retry";
  else if (isActive)               state = "active";
  else if (done === phases.length) state = "complete";
  else                             state = "pending";

  return { state, progress, hasPhases: true };
}

// ── Props ────────────────────────────────────────────────────────────────
interface CodexGyroConeProps {
  phaseTimeline?: PhaseTimelineEntry[];
  runState?: CircularProtocolEngineProps["runState"];
  completedCount?: number;
  size?: number;
  isThumbnail?: boolean;
  onCenterClick?: () => void;
  synthesizing?: boolean;
  elapsedSeconds?: number;
  etaSecs?: number | "calculating" | "imminent" | null;
  onTiersChange?: (tiers: ConeTier[]) => void;
  onRegisterFocusTier?: (fn: (i: number) => void) => void;
}

// ── Component ─────────────────────────────────────────────────────────────
export function CodexGyroCone({
  phaseTimeline = [],
  runState = "idle",
  completedCount = 0,
  size = 320,
  isThumbnail: isThumbnailProp,
  onCenterClick,
  synthesizing = false,
  onTiersChange,
  onRegisterFocusTier,
}: CodexGyroConeProps) {
  const isThumbnail = isThumbnailProp ?? size <= 110;

  const { TOTAL, getState, activePhaseNum } = useWheelState(phaseTimeline, runState, completedCount);

  const isRunning    = runState === "running";
  const isComplete   = runState === "completed" || runState === "completed_with_errors";
  const isHardlocked = runState === "hardlocked" || runState === "hardlocked_reviewable";

  const ringStates = useMemo(() =>
    RING_DEFS.map(rd => computeRingState(rd.key, phaseTimeline, getState, activePhaseNum, synthesizing)),
    [phaseTimeline, getState, activePhaseNum, synthesizing],
  );

  const ringPhaseData = useMemo(() =>
    RING_DEFS.map(rd =>
      phaseTimeline
        .filter(p => p.state !== "skipped")
        .filter(p => classifyPhase(p.phaseNumber, p.label ?? `P${p.phaseNumber}`, p.phaseId) === rd.key)
    ),
    [phaseTimeline],
  );

  const syntheticTiers = useMemo((): ConeTier[] =>
    RING_DEFS.map((rd, i) => {
      const rs = ringStates[i];
      return {
        index: i, total: N_RINGS,
        label: rd.key, categoryName: rd.key,
        color: rd.color, glow: rd.glow,
        dim: rd.glow.replace("0.65", "0.10"),
        progress: rs.progress, state: rs.state, phaseCount: 0,
      };
    }),
    [ringStates],
  );

  useEffect(() => { onTiersChange?.(syntheticTiers); }, [syntheticTiers, onTiersChange]);
  useEffect(() => { onRegisterFocusTier?.(() => {}); }, [onRegisterFocusTier]);

  const totalPhases = TOTAL || 1;

  // Wolf overlay: centred at cone apex
  const SIGIL_RADIUS = 95;
  const wolfScale   = (size * (44 / 480)) / SIGIL_RADIUS;
  const svgHeight   = size * (VB_H / VB_W);
  const wolfTopPx   = (APEX_Y / VB_H) * svgHeight - SIGIL_RADIUS * wolfScale;
  const wolfLeftPx  = (CX    / VB_W) * size        - SIGIL_RADIUS * wolfScale;

  const coreRunState = runState === "completed_with_errors" ? "completed"
    : runState === "hardlocked_reviewable" ? "hardlocked"
    : runState;

  const wolfRingColor   = isHardlocked ? HARDLOCK_COLOR : "#00e5ff";
  const wolfRingOpacity = isHardlocked ? 0.85 : isComplete ? 0.90 : isRunning ? 0.72 : 0.38;

  return (
    <div
      className={`cgc-container${synthesizing ? " cgc--synthesizing" : ""}`}
      style={{ position: "relative", width: size, height: svgHeight, display: "inline-block" }}
      data-testid="codex-gyro-cone"
    >
      <svg
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        width={size}
        height={svgHeight}
        style={{ overflow: "visible", display: "block", position: "absolute", inset: 0 }}
      >
        <defs>
          <filter id="cgc-soft" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="2.5" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="cgc-active" x="-70%" y="-70%" width="240%" height="240%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="cgc-wolf" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur in="SourceGraphic" stdDeviation={isComplete ? 16 : isRunning ? 10 : 6} result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="cgc-seg" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="3" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="cgc-synth-blur" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <radialGradient id="cgc-ambient" cx="50%" cy="50%" r="50%">
            <stop offset="0%"   stopColor="#00e5ff" stopOpacity={isRunning ? "0.07" : "0.03"} />
            <stop offset="100%" stopColor="#00e5ff" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="cgc-synth-grad" cx="50%" cy="50%" r="50%">
            <stop offset="0%"   stopColor={SYNTH_COLOR} stopOpacity="0.15" />
            <stop offset="100%" stopColor={SYNTH_COLOR} stopOpacity="0" />
          </radialGradient>
          {/* Front-face clip: strokes at or below ring centre-y appear as "front face" */}
          {RING_CY.map((cy, i) => (
            <clipPath key={`cgcFront${i}`} id={`cgcFront${i}`}>
              <rect x={CX - 500} y={cy} width={1000} height={VB_H} />
            </clipPath>
          ))}
        </defs>

        {/* Ambient glow behind cone */}
        <ellipse cx={CX} cy={(TOP_Y + APEX_Y) / 2} rx={222} ry={192} fill="url(#cgc-ambient)" />

        {/* Synthesis purple bloom — visible only during synthesis */}
        {synthesizing && (
          <ellipse cx={CX} cy={(TOP_Y + APEX_Y) / 2} rx={222} ry={192}
            fill="url(#cgc-synth-grad)"
            filter="url(#cgc-synth-blur)"
            className="cgc-synth-bloom"
          />
        )}

        {/* ── Five perspective rings ── */}
        {RING_DEFS.map((ring, i) => {
          const rs      = ringStates[i];
          const cy      = RING_CY[i];
          const ry      = ring.rx * PERSP;
          const phases  = ringPhaseData[i];
          const N       = phases.length;

          const isActive       = rs.state === "active";
          const isRingComplete = rs.state === "complete";
          const isRingPending  = rs.state === "pending";
          const isHardlockRing = rs.state === "hardlock";
          const isRetryRing    = rs.state === "retry";
          // Hardlock: frozen (no jitter). Retry only: stutter jitter.
          const isJitter       = isRetryRing && !isHardlockRing;

          // Ring stroke colour — pending uses dim gold; synthesis overrides all to purple
          const c = synthesizing    ? SYNTH_COLOR
            : isHardlockRing        ? HARDLOCK_COLOR
            : isRetryRing           ? RETRY_COLOR
            : isRingPending         ? PENDING_COLOR
            : ring.color;

          const glowFilter = (isActive || synthesizing) ? "url(#cgc-active)"
            : isRingComplete ? "url(#cgc-soft)"
            : undefined;

          // Body rendered only when no per-phase segments
          const bodyOpacity = N > 0 ? 0
            : isRingComplete ? 0.68
            : isActive       ? 1.0
            : isRingPending  ? 0.08   // ghost ring (pending = very faint)
            : 0.28;

          // Idle pending rings spin slowly (90s per revolution) to look like "machine at rest"
          // Active: normal speed; synthesis: fast (0.55x); hardlock: paused; slowing: slower
          const slowing   = isActive && rs.progress > 0.75;
          const baseDur   = ring.speed;
          const idleDur   = baseDur * 4.0; // very slow for pending/idle rings
          const dur       = synthesizing   ? baseDur * 0.55
            : isRingPending               ? idleDur
            : slowing                     ? baseDur * 1.8
            : baseDur;

          // CGC-specific class names
          const rotClass  = ring.cw ? "cgc-ring-cw" : "cgc-ring-ccw";
          // Hardlock: fully paused. Completed rings also pause when not running.
          const pauseClass = !synthesizing && isHardlockRing ? "cgc-ring-paused"
            : !synthesizing && isRingComplete && !isRunning && !isComplete ? "cgc-ring-paused"
            : "";
          const jitterClass  = isJitter ? "cgc-jitter" : "";
          const synthClass   = synthesizing ? "cgc-synthesis-pulse" : "";
          const stateClass   = `cgc-ring--${rs.state}`;
          const origin       = `${CX}px ${cy}px`;

          const perim   = ellipPerim(ring.rx, ry);
          const dashOff = perim * (1 - Math.min(rs.progress, 1));
          const segSpan = N > 0 ? 360 / N : 360;
          const segGap  = N > 1 ? 1.5 : 0;
          const lblSize = Math.max(3.2, Math.min(5.2, ring.rx * 0.030));

          // Gear teeth opacity — pending rings get very faint teeth
          const teethOpacity = isHardlockRing ? 0.42
            : isActive       ? 0.55
            : isRingComplete ? 0.30
            : isRingPending  ? 0.08
            : 0.20;

          // Arrow opacity
          const arrowOpacity = isActive ? 0.65 : isRingComplete ? 0.24 : isRingPending ? 0.06 : 0.14;

          return (
            <g key={ring.key} className={stateClass}>
              {/* ── Rotating ring group ── */}
              <g
                className={[rotClass, pauseClass, synthClass].filter(Boolean).join(" ")}
                style={{ animationDuration: `${dur}s`, transformOrigin: origin } as React.CSSProperties}
              >
                {/* Wobble/jitter sub-group for retry/hardlock */}
                <g className={jitterClass}>

                  {/* Dark outer disk body — "machined disk" appearance */}
                  <ellipse cx={CX} cy={cy} rx={ring.rx * 1.07} ry={ry * 1.07}
                    fill="none" stroke="#0d1117"
                    strokeWidth={ring.strokeW + 8}
                    strokeOpacity={0.90}
                  />

                  {/* Shadow depth band */}
                  <ellipse cx={CX} cy={cy} rx={ring.rx} ry={ry}
                    fill="none" stroke={c}
                    strokeWidth={ring.strokeW + 5}
                    strokeOpacity={isActive ? 0.12 : 0.04}
                  />

                  {/* Solid ring body (no per-phase segments) */}
                  {bodyOpacity > 0 && (
                    <>
                      <ellipse cx={CX} cy={cy} rx={ring.rx} ry={ry}
                        fill="none" stroke={c}
                        strokeWidth={ring.strokeW}
                        strokeOpacity={bodyOpacity}
                        filter={glowFilter}
                      />
                      <ellipse cx={CX} cy={cy} rx={ring.rx * 0.84} ry={ry * 0.84}
                        fill="none" stroke={c}
                        strokeWidth={1.0}
                        strokeOpacity={isRingComplete ? 0.20 : isActive ? 0.32 : 0.05}
                      />
                    </>
                  )}

                  {/* Per-phase elliptic arc segments */}
                  {N > 0 && phases.map((phase, si) => {
                    const a1 = si * segSpan - 90 + segGap / 2;
                    const a2 = (si + 1) * segSpan - 90 - segGap / 2;
                    const phaseState    = getState(phase.phaseNumber);
                    const isPhaseActive = phase.phaseNumber === activePhaseNum;
                    const { color: sc, opacity: so } = segmentColor(phaseState, isPhaseActive, ring.color, synthesizing);
                    const useGlow = isPhaseActive || phaseState === "processing" || synthesizing;
                    return (
                      <path key={phase.phaseNumber}
                        d={ellipticArcPath(CX, cy, ring.rx, ry, a1, a2)}
                        fill="none"
                        stroke={sc}
                        strokeWidth={ring.strokeW}
                        strokeOpacity={so}
                        filter={useGlow ? "url(#cgc-seg)" : undefined}
                        className={useGlow ? "cgc-pulse-active" : undefined}
                      />
                    );
                  })}

                  {/* Inner bevel + outer structural edge overlaid on segments */}
                  {N > 0 && (
                    <>
                      <ellipse cx={CX} cy={cy} rx={ring.rx * 0.84} ry={ry * 0.84}
                        fill="none" stroke={c}
                        strokeWidth={0.8}
                        strokeOpacity={isActive ? 0.28 : isRingComplete ? 0.16 : 0.04}
                      />
                      <ellipse cx={CX} cy={cy} rx={ring.rx * 1.05} ry={ry * 1.05}
                        fill="none" stroke={c}
                        strokeWidth={0.6}
                        strokeOpacity={isActive ? 0.22 : isRingComplete ? 0.12 : 0.03}
                      />
                    </>
                  )}

                  {/* Tick dividers at segment boundaries */}
                  {N > 1 && phases.map((_, si) => {
                    const aDeg = si * segSpan - 90;
                    const [ox1, oy1] = ePoint(CX, cy, ring.rx * 0.84, ry * 0.84, aDeg);
                    const [ox2, oy2] = ePoint(CX, cy, ring.rx * 1.05, ry * 1.05, aDeg);
                    return (
                      <line key={si}
                        x1={ox1} y1={oy1} x2={ox2} y2={oy2}
                        stroke="#040609" strokeWidth={1.8} strokeOpacity={0.9}
                      />
                    );
                  })}

                  {/* Gear teeth — full mode only */}
                  {!isThumbnail && (
                    <GearTeeth cx={CX} cy={cy} rx={ring.rx} ry={ry}
                      color={c} opacity={teethOpacity}
                    />
                  )}

                  {/* Front-face highlight seam */}
                  <ellipse cx={CX} cy={cy} rx={ring.rx} ry={ry}
                    fill="none" stroke={c}
                    strokeWidth={ring.strokeW * 0.20}
                    strokeOpacity={isActive ? 0.44 : isRingComplete ? 0.26 : 0.08}
                    clipPath={`url(#cgcFront${i})`}
                  />
                </g>
              </g>

              {/* ── Static phase labels — outside rotation group ── */}
              {!isThumbnail && N > 0 && phases.map((phase, si) => {
                const midDeg = (si + 0.5) * segSpan - 90;
                const [lx, ly] = ePoint(CX, cy, ring.rx, ry, midDeg);
                const phaseState    = getState(phase.phaseNumber);
                const isPhaseActive = phase.phaseNumber === activePhaseNum;
                const lo  = labelOpacity(phaseState, isPhaseActive);
                const lbl = (phase.label ?? `P${phase.phaseNumber}`).toUpperCase();
                const textRot = midDeg + 90;
                return (
                  <text key={phase.phaseNumber}
                    x={lx} y={ly}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontFamily="'Orbitron', 'JetBrains Mono', monospace"
                    fontSize={lblSize}
                    letterSpacing={0.6}
                    fill={ring.color}
                    fillOpacity={lo}
                    transform={`rotate(${textRot.toFixed(1)}, ${lx}, ${ly})`}
                    style={isPhaseActive ? { filter: `drop-shadow(0 0 2px ${ring.color})` } : undefined}
                  >
                    {lbl}
                  </text>
                );
              })}

              {/* Completion lock seam — static, non-rotating */}
              {isRingComplete && !synthesizing && (
                <ellipse cx={CX} cy={cy} rx={ring.rx * 1.025} ry={ry * 1.025}
                  fill="none" stroke={c}
                  strokeWidth={1.5}
                  strokeOpacity={0.48}
                  filter="url(#cgc-soft)"
                  className="cgc-lock-flash"
                />
              )}

              {/* Rotation direction arrows — full mode, static */}
              {!isThumbnail && (
                <RotationArrows
                  cx={CX} cy={cy} rx={ring.rx} ry={ry}
                  cw={ring.cw} color={c} opacity={arrowOpacity}
                />
              )}
            </g>
          );
        })}

        {/* ── Wolf hub rings at cone apex ── */}
        <ellipse cx={CX} cy={APEX_Y} rx={30} ry={30 * PERSP * 1.4}
          fill={synthesizing ? SYNTH_COLOR : "#00e5ff"}
          fillOpacity={synthesizing ? 0.22 : isComplete ? 0.18 : isRunning ? 0.10 : 0.04}
          filter="url(#cgc-wolf)"
        />
        <ellipse cx={CX} cy={APEX_Y} rx={26} ry={26 * PERSP * 1.4}
          fill="none"
          stroke={synthesizing ? SYNTH_COLOR : wolfRingColor}
          strokeWidth={2}
          strokeOpacity={synthesizing ? 0.90 : wolfRingOpacity}
          filter="url(#cgc-soft)"
        />
        <ellipse cx={CX} cy={APEX_Y} rx={15} ry={15 * PERSP * 1.4}
          fill="none" stroke="#00e5ff"
          strokeWidth={0.8}
          strokeOpacity={isComplete ? 0.48 : 0.18}
        />

        {/* Synthesis lightning bolts toward apex */}
        {synthesizing && (
          <>
            <line x1={CX - 60} y1={TOP_Y + 40} x2={CX} y2={APEX_Y}
              stroke={SYNTH_COLOR} strokeWidth={1.0} strokeOpacity={0.30}
              className="cgc-lightning"
            />
            <line x1={CX + 80} y1={TOP_Y + 60} x2={CX} y2={APEX_Y}
              stroke="#ffffff" strokeWidth={0.8} strokeOpacity={0.18}
              className="cgc-lightning"
              style={{ animationDelay: "0.18s" } as React.CSSProperties}
            />
          </>
        )}

        {/* Thumbnail status badge */}
        {isThumbnail && (
          <text x={CX} y={APEX_Y + 22}
            textAnchor="middle"
            fontFamily="monospace"
            fontSize={7.5}
            fill={synthesizing ? SYNTH_COLOR : "#00e5ff"}
            fillOpacity={0.55}
          >
            {synthesizing ? "SYNTH"
              : isComplete  ? `${totalPhases}/${totalPhases}`
              : isRunning   ? `${completedCount}/${totalPhases}`
              : "READY"}
          </text>
        )}

        {/* Accessibility */}
        <title>
          {synthesizing ? "Synthesizing"
            : isComplete  ? "Analysis complete"
            : isRunning   ? `Step ${completedCount} of ${TOTAL}`
            : "Ready"}
        </title>
        <text x="-9999" y="-9999" aria-live="polite">
          {synthesizing
            ? `Step ${TOTAL + 1} of ${TOTAL + 1}. Synthesizing.`
            : `Step ${isRunning ? Math.min(completedCount + 1, TOTAL) : completedCount} of ${TOTAL}. Status: ${isComplete ? "Complete" : isRunning ? "Running" : "Ready"}.`}
        </text>
      </svg>

      {/* Wolf sigil HTML overlay centred at cone apex */}
      {(!isThumbnail || size >= 90) && (
        <div style={{
          position: "absolute",
          top:  wolfTopPx,
          left: wolfLeftPx,
          zIndex: 10,
          pointerEvents: "none",
        }}>
          <CenterCoreHTML
            runState={coreRunState}
            scale={wolfScale}
            sigilPulse={false}
            torquePulse={false}
            heartbeat={0}
            onCenterClick={onCenterClick}
            isThumbnail={isThumbnail}
          />
        </div>
      )}
    </div>
  );
}

export default CodexGyroCone;
