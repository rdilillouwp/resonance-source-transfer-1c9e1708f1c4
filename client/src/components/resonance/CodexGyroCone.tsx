import { useMemo, useEffect } from "react";
import type { CircularProtocolEngineProps, PhaseTimelineEntry, PhaseState } from "./wheelTypes";
import type { ConeTier } from "./coneConfig";
import { useWheelState } from "./wheelState";
import { classifyPhase } from "./wheelMath";
import { CenterCoreHTML } from "./CenterCore";

// ── SVG canvas ──────────────────────────────────────────────────────────
const VB_W   = 480;
const VB_H   = 510;
const CX     = 240;

// ── Cone geometry ───────────────────────────────────────────────────────
// Rings span from TOP_Y (widest) to BOT_Y (narrowest) then wolf at APEX_Y.
const TOP_Y  = 52;
const BOT_Y  = 358;
const APEX_Y = 440;
// Perspective ratio: ry = rx * PERSP — 0.18 matches the flat disc look in reference
const PERSP  = 0.18;

// ── State colours ────────────────────────────────────────────────────────
const PENDING_COLOR  = "#c8922a";
const HARDLOCK_COLOR = "#dc2626";
const RETRY_COLOR    = "#f59e0b";
const SYNTH_COLOR    = "#c084fc";

// ── Metallic body colours (dark bronze — always visible regardless of state) ──
const BODY_FILL    = "#1c1209";   // very dark bronze main body
const RIM_OUTER    = "#3d2a0e";   // bronze outer rim trim
const RIM_INNER    = "#2d1e08";   // bronze inner rim trim
const FACE_SHINE   = "#5a3c14";   // front-face highlight
const DEPTH_SHADOW = "#000000";   // depth shadow below disc

// ── Ring definitions: 6 rings matching the 6 cognitive tier categories ──
// rx = outer radius of disc; bodyW = width of the metallic band (outer→inner hollow)
// The reference shows 6 tiers: INPUT ANALYSIS, PATTERN RECOGNITION,
// PSYCH I, PSYCH II, CONSTRAINT AUTHORITY, SYNTHESIS → mapped to our 6 categories.
const RING_DEFS = [
  { key: "READING",   rx: 195, bodyW: 65, speed: 22, cw: true,  color: "#00e5ff", glow: "rgba(0,229,255,0.70)"  },
  { key: "ANALYSIS",  rx: 167, bodyW: 55, speed: 16, cw: false, color: "#8b5cf6", glow: "rgba(139,92,246,0.70)" },
  { key: "STRUCTURE", rx: 139, bodyW: 46, speed: 11, cw: true,  color: "#34d399", glow: "rgba(52,211,153,0.70)" },
  { key: "REVIEW",    rx: 111, bodyW: 37, speed:  9, cw: false, color: "#4dd0e1", glow: "rgba(77,208,225,0.70)" },
  { key: "QUALITY",   rx:  83, bodyW: 28, speed:  7, cw: true,  color: "#f59e0b", glow: "rgba(245,158,11,0.70)" },
  { key: "PSYCH",     rx:  55, bodyW: 20, speed:  5, cw: false, color: "#a855f7", glow: "rgba(168,85,247,0.70)" },
] as const;

const N_RINGS = RING_DEFS.length;

// Ring centre-y: evenly distributed between TOP_Y and BOT_Y
const RING_CY = RING_DEFS.map((_, i) =>
  N_RINGS > 1 ? Math.round(TOP_Y + (i / (N_RINGS - 1)) * (BOT_Y - TOP_Y)) : (TOP_Y + BOT_Y) / 2
);

// ── Math helpers ────────────────────────────────────────────────────────
function ePoint(cx: number, cy: number, rx: number, ry: number, angleDeg: number): [number, number] {
  const a = angleDeg * (Math.PI / 180);
  return [+(cx + rx * Math.cos(a)).toFixed(2), +(cy + ry * Math.sin(a)).toFixed(2)];
}

function ellipPerim(rx: number, ry: number): number {
  const h = ((rx - ry) / (rx + ry)) ** 2;
  return Math.PI * (rx + ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

// ── Gear teeth ──────────────────────────────────────────────────────────
// 36 teeth on the outer rim — every 4th is a "major key tooth" (taller, wider).
// strokeLinecap="square" + thick width creates solid rectangular tab appearance.
function GearTeeth({
  cx, cy, rx, ry, opacity,
}: { cx: number; cy: number; rx: number; ry: number; opacity: number }) {
  const N_TEETH = 36;
  const items = Array.from({ length: N_TEETH }, (_, t) => {
    const aDeg = (t / N_TEETH) * 360;
    const major = t % 4 === 0;
    const outerScale = major ? 1.115 : 1.075;
    const strokeW    = major ? 4.0   : 2.8;
    const [ix, iy] = ePoint(cx, cy, rx,              ry,              aDeg);
    const [ox, oy] = ePoint(cx, cy, rx * outerScale, ry * outerScale, aDeg);
    return (
      <line key={t} x1={ix} y1={iy} x2={ox} y2={oy}
        stroke={RIM_OUTER} strokeWidth={strokeW} strokeOpacity={opacity} strokeLinecap="square"
      />
    );
  });
  return <>{items}</>;
}

// ── Rotation direction arrows ────────────────────────────────────────────
// 3 triangular arrowheads at 120° intervals, static (outside rotation group).
function RotationArrows({
  cx, cy, rx, ry, cw, color, opacity,
}: { cx: number; cy: number; rx: number; ry: number; cw: boolean; color: string; opacity: number }) {
  const arrows = [40, 160, 280].map(angleDeg => {
    const θ = angleDeg * (Math.PI / 180);
    const px = cx + rx * 1.14 * Math.cos(θ);
    const py = cy + ry * 1.14 * Math.sin(θ);
    const txRaw = cw ?  Math.sin(θ) : -Math.sin(θ);
    const tyRaw = cw ? -Math.cos(θ) :  Math.cos(θ);
    const tx = txRaw * rx; const ty = tyRaw * ry;
    const tLen = Math.sqrt(tx * tx + ty * ty) || 1;
    const tnx = tx / tLen; const tny = ty / tLen;
    const nnx = -tny; const nny = tnx;
    const tipSize = 6; const halfW = 2.6;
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

// ── Ring state helpers ───────────────────────────────────────────────────
function computeRingState(
  category: string,
  phaseTimeline: PhaseTimelineEntry[],
  getState: (n: number) => PhaseState,
  activePhaseNum: number | null,
  synthesizing: boolean,
): { state: ConeTier["state"]; progress: number; hasPhases: boolean } {
  const phases = phaseTimeline
    .filter(p => p.state !== "skipped")
    .filter(p => classifyPhase(
      typeof p.phaseNumber === "number" ? p.phaseNumber : parseInt(String(p.phaseNumber), 10) || 0,
      p.label ?? `P${p.phaseNumber}`, p.phaseId
    ) === category)
    .map(p => typeof p.phaseNumber === "number" ? p.phaseNumber : parseInt(String(p.phaseNumber), 10) || 0);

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

  const syntheticTiers = useMemo((): ConeTier[] =>
    RING_DEFS.map((rd, i) => {
      const rs = ringStates[i];
      return {
        index: i, total: N_RINGS,
        label: rd.key, categoryName: rd.key,
        color: rd.color, glow: rd.glow,
        dim: rd.glow.replace("0.70", "0.10"),
        progress: rs.progress, state: rs.state, phaseCount: 0,
      };
    }),
    [ringStates],
  );

  useEffect(() => { onTiersChange?.(syntheticTiers); }, [syntheticTiers, onTiersChange]);
  useEffect(() => { onRegisterFocusTier?.(() => {}); }, [onRegisterFocusTier]);

  const totalPhases = TOTAL || 1;

  // Wolf overlay positioned at cone apex
  const SIGIL_RADIUS = 95;
  const wolfScale    = (size * (44 / 480)) / SIGIL_RADIUS;
  const svgHeight    = size * (VB_H / VB_W);
  const wolfTopPx    = (APEX_Y / VB_H) * svgHeight - SIGIL_RADIUS * wolfScale;
  const wolfLeftPx   = (CX     / VB_W) * size        - SIGIL_RADIUS * wolfScale;

  const coreRunState   = runState === "completed_with_errors" ? "completed"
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
          {/* Glow filters */}
          <filter id="cgc-soft" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="2.5" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="cgc-active" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="cgc-glow-strong" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="9" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="cgc-wolf" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur in="SourceGraphic" stdDeviation={isComplete ? 16 : isRunning ? 10 : 6} result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="cgc-synth-blur" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="8" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          {/* Radial gradients */}
          <radialGradient id="cgc-ambient" cx="50%" cy="50%" r="50%">
            <stop offset="0%"   stopColor="#00e5ff" stopOpacity={isRunning ? "0.06" : "0.02"} />
            <stop offset="100%" stopColor="#00e5ff" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="cgc-synth-grad" cx="50%" cy="50%" r="50%">
            <stop offset="0%"   stopColor={SYNTH_COLOR} stopOpacity="0.18" />
            <stop offset="100%" stopColor={SYNTH_COLOR} stopOpacity="0" />
          </radialGradient>
          {/* Front-face clips: show only the front (bottom half) of each ring for 3D highlight */}
          {RING_CY.map((cy, i) => (
            <clipPath key={`cgcFront${i}`} id={`cgcFront${i}`}>
              <rect x={CX - 500} y={cy} width={1000} height={VB_H} />
            </clipPath>
          ))}
          {/* Back-face clips: show only the back (top half) for shadow */}
          {RING_CY.map((cy, i) => (
            <clipPath key={`cgcBack${i}`} id={`cgcBack${i}`}>
              <rect x={CX - 500} y={0} width={1000} height={cy} />
            </clipPath>
          ))}
        </defs>

        {/* ── Radial ambient glow (behind all rings) ── */}
        <ellipse cx={CX} cy={(TOP_Y + APEX_Y) / 2} rx={225} ry={195} fill="url(#cgc-ambient)" />

        {/* ── Synthesis purple bloom ── */}
        {synthesizing && (
          <ellipse cx={CX} cy={(TOP_Y + APEX_Y) / 2} rx={225} ry={195}
            fill="url(#cgc-synth-grad)"
            filter="url(#cgc-synth-blur)"
            className="cgc-synth-bloom"
          />
        )}

        {/* ── Cone silhouette lines (subtle guide lines tapering to apex) ── */}
        {!isThumbnail && (
          <>
            <line
              x1={CX - RING_DEFS[0].rx} y1={RING_CY[0]}
              x2={CX} y2={APEX_Y}
              stroke="rgba(207,164,92,0.06)" strokeWidth={1}
            />
            <line
              x1={CX + RING_DEFS[0].rx} y1={RING_CY[0]}
              x2={CX} y2={APEX_Y}
              stroke="rgba(207,164,92,0.06)" strokeWidth={1}
            />
          </>
        )}

        {/* ── Six mechanical disc rings ── */}
        {RING_DEFS.map((ring, i) => {
          const rs  = ringStates[i];
          const cy  = RING_CY[i];

          // Derived radii for each disc layer
          const rxO = ring.rx;                       // outer rim of disc
          const rxI = ring.rx - ring.bodyW;          // inner hollow edge (where glow lives)
          const rxM = (rxO + rxI) / 2;              // body centre for stroke-based fill
          const ryO = rxO * PERSP;
          const ryI = rxI * PERSP;
          const ryM = rxM * PERSP;

          // 3D depth: shadow disc drawn below the main disc face
          const diskDepth = Math.max(2, ring.rx * 0.028);

          // Ring state booleans
          const isActive       = rs.state === "active";
          const isRingComplete = rs.state === "complete";
          const isRingPending  = rs.state === "pending";
          const isHardlockRing = rs.state === "hardlock";
          const isRetryRing    = rs.state === "retry";
          const isJitter       = isRetryRing;

          // Inner glow color (state indicator — the ONLY place state color appears)
          const glowColor = synthesizing    ? SYNTH_COLOR
            : isHardlockRing              ? HARDLOCK_COLOR
            : isRetryRing                 ? RETRY_COLOR
            : isRingPending               ? PENDING_COLOR
            : ring.color;

          const glowOpacity = isRingPending ? 0.10
            : isRingComplete              ? 0.55
            : isActive                    ? 0.92
            : isHardlockRing              ? 0.90
            : isRetryRing                 ? 0.85
            : synthesizing                ? 0.88
            : 0.18;

          const glowWidth = isActive ? 7.5 : isRingComplete ? 5 : isRingPending ? 3 : 6;

          // Body opacity — always visible (metallic disc, not state-dependent)
          const bodyOpacity   = isRingPending ? 0.62 : 0.92;
          const rimOpacity    = isRingPending ? 0.28 : 0.80;
          const teethOpacity  = isRingPending ? 0.06 : isHardlockRing ? 0.38 : isActive ? 0.48 : isRingComplete ? 0.26 : 0.16;
          const faceOpacity   = isRingPending ? 0.04 : 0.28;
          const arrowOpacity  = isActive ? 0.55 : isRingComplete ? 0.20 : isRingPending ? 0.04 : 0.10;

          // Glow filter — active gets strong bloom, complete gets soft
          const glowFilter = synthesizing ? "url(#cgc-glow-strong)"
            : isActive      ? "url(#cgc-active)"
            : isRingComplete ? "url(#cgc-soft)"
            : undefined;

          // Animation speed and CSS classes
          const slowing   = isActive && rs.progress > 0.75;
          const baseDur   = ring.speed;
          const dur       = synthesizing   ? baseDur * 0.50
            : isRingPending              ? baseDur * 4.5
            : slowing                    ? baseDur * 1.9
            : baseDur;

          const rotClass   = ring.cw ? "cgc-ring-cw" : "cgc-ring-ccw";
          const pauseClass = (!synthesizing && isHardlockRing) ? "cgc-ring-paused"
            : (!synthesizing && isRingComplete && !isRunning && !isComplete) ? "cgc-ring-paused"
            : "";
          const jitterClass = isJitter ? "cgc-jitter" : "";
          const synthClass  = synthesizing ? "cgc-synthesis-pulse" : "";
          const stateClass  = `cgc-ring--${rs.state}`;
          const origin      = `${CX}px ${cy}px`;

          return (
            <g key={ring.key} className={stateClass}>

              {/* ── Static: rotation direction arrows (outside rotation group) ── */}
              {!isThumbnail && (
                <RotationArrows
                  cx={CX} cy={cy} rx={rxO} ry={ryO}
                  cw={ring.cw} color={ring.color} opacity={arrowOpacity}
                />
              )}

              {/* ── Rotating disc group ── */}
              <g
                className={[rotClass, pauseClass, synthClass].filter(Boolean).join(" ")}
                style={{ animationDuration: `${dur}s`, transformOrigin: origin } as React.CSSProperties}
              >
                <g className={jitterClass}>

                  {/* ──── 1. DEPTH SHADOW — back face of disc (3D illusion) ──── */}
                  <ellipse
                    cx={CX} cy={cy + diskDepth}
                    rx={rxM} ry={ryM + diskDepth * 0.18}
                    fill="none"
                    stroke={DEPTH_SHADOW}
                    strokeWidth={ring.bodyW + 8}
                    strokeOpacity={0.75}
                  />

                  {/* ──── 2. MAIN DISC BODY — dark metallic bronze ──── */}
                  <ellipse
                    cx={CX} cy={cy}
                    rx={rxM} ry={ryM}
                    fill="none"
                    stroke={BODY_FILL}
                    strokeWidth={ring.bodyW}
                    strokeOpacity={bodyOpacity}
                  />

                  {/* ──── 3. OUTER RIM EDGE — dark bronze border ──── */}
                  <ellipse
                    cx={CX} cy={cy}
                    rx={rxO} ry={ryO}
                    fill="none"
                    stroke={RIM_OUTER}
                    strokeWidth={2.8}
                    strokeOpacity={rimOpacity}
                  />

                  {/* ──── 4. INNER RIM EDGE — dark bronze trim ──── */}
                  <ellipse
                    cx={CX} cy={cy}
                    rx={rxI} ry={ryI}
                    fill="none"
                    stroke={RIM_INNER}
                    strokeWidth={2.0}
                    strokeOpacity={rimOpacity * 0.80}
                  />

                  {/* ──── 5. FRONT FACE HIGHLIGHT — visible bottom half, bronze sheen ──── */}
                  <ellipse
                    cx={CX} cy={cy}
                    rx={rxM} ry={ryM}
                    fill="none"
                    stroke={FACE_SHINE}
                    strokeWidth={ring.bodyW * 0.24}
                    strokeOpacity={faceOpacity}
                    clipPath={`url(#cgcFront${i})`}
                  />

                  {/* ──── 6. INNER GLOW STRIP — state color at inner hollow edge ──── */}
                  <ellipse
                    cx={CX} cy={cy}
                    rx={rxI} ry={ryI}
                    fill="none"
                    stroke={glowColor}
                    strokeWidth={glowWidth}
                    strokeOpacity={glowOpacity}
                    filter={glowFilter}
                    className={isActive && !synthesizing ? "cgc-pulse-active" : undefined}
                  />

                  {/* ──── 7. COMPLETION PROGRESS ARC — dash overlay for partial rings ──── */}
                  {rs.progress > 0 && rs.progress < 0.99 && isRingComplete && (() => {
                    const perim = ellipPerim(rxI, ryI);
                    const dashOn  = perim * rs.progress;
                    const dashOff = perim * (1 - rs.progress);
                    return (
                      <ellipse
                        cx={CX} cy={cy} rx={rxI} ry={ryI}
                        fill="none"
                        stroke={ring.color}
                        strokeWidth={4}
                        strokeOpacity={0.30}
                        strokeDasharray={`${dashOn} ${dashOff}`}
                        strokeDashoffset={perim * 0.25}
                      />
                    );
                  })()}

                  {/* ──── 8. SYNTHESIS RING BLOOM — all rings get additional purple corona ──── */}
                  {synthesizing && (
                    <ellipse
                      cx={CX} cy={cy}
                      rx={rxI * 1.05} ry={ryI * 1.05}
                      fill="none"
                      stroke={SYNTH_COLOR}
                      strokeWidth={12}
                      strokeOpacity={0.12}
                      filter="url(#cgc-synth-blur)"
                    />
                  )}

                  {/* ──── 9. COMPLETION SEAM — static outer lock ring ──── */}
                  {isRingComplete && !synthesizing && (
                    <ellipse
                      cx={CX} cy={cy}
                      rx={rxO * 1.015} ry={ryO * 1.015}
                      fill="none"
                      stroke={ring.color}
                      strokeWidth={1.2}
                      strokeOpacity={0.35}
                      className="cgc-lock-flash"
                    />
                  )}

                  {/* ──── 10. GEAR TEETH — outer rim, full mode only ──── */}
                  {!isThumbnail && (
                    <GearTeeth
                      cx={CX} cy={cy}
                      rx={rxO} ry={ryO}
                      opacity={teethOpacity}
                    />
                  )}

                </g>
              </g>

            </g>
          );
        })}

        {/* ── Wolf apex hub — glow ring at cone tip ── */}
        <ellipse cx={CX} cy={APEX_Y} rx={34} ry={34 * PERSP * 1.6}
          fill={synthesizing ? SYNTH_COLOR : "#00e5ff"}
          fillOpacity={synthesizing ? 0.22 : isComplete ? 0.16 : isRunning ? 0.09 : 0.03}
          filter="url(#cgc-wolf)"
        />
        <ellipse cx={CX} cy={APEX_Y} rx={30} ry={30 * PERSP * 1.6}
          fill="none"
          stroke={synthesizing ? SYNTH_COLOR : wolfRingColor}
          strokeWidth={2.2}
          strokeOpacity={synthesizing ? 0.95 : wolfRingOpacity}
          filter="url(#cgc-soft)"
        />
        <ellipse cx={CX} cy={APEX_Y} rx={18} ry={18 * PERSP * 1.6}
          fill="none" stroke={synthesizing ? SYNTH_COLOR : "#00e5ff"}
          strokeWidth={0.9}
          strokeOpacity={isComplete ? 0.55 : isRunning ? 0.28 : 0.10}
        />

        {/* ── Synthesis lightning discharge lines ── */}
        {synthesizing && (
          <>
            <line x1={CX - 65} y1={RING_CY[0] + 30} x2={CX - 8} y2={APEX_Y}
              stroke={SYNTH_COLOR} strokeWidth={1.0} strokeOpacity={0.32}
              className="cgc-lightning"
            />
            <line x1={CX + 85} y1={RING_CY[0] + 50} x2={CX + 6} y2={APEX_Y}
              stroke="#ffffff" strokeWidth={0.7} strokeOpacity={0.18}
              className="cgc-lightning"
              style={{ animationDelay: "0.22s" } as React.CSSProperties}
            />
            <line x1={CX - 30} y1={RING_CY[1] + 20} x2={CX - 3} y2={APEX_Y}
              stroke={SYNTH_COLOR} strokeWidth={0.6} strokeOpacity={0.20}
              className="cgc-lightning"
              style={{ animationDelay: "0.44s" } as React.CSSProperties}
            />
          </>
        )}

        {/* ── Thumbnail status badge ── */}
        {isThumbnail && (
          <text x={CX} y={APEX_Y + 24}
            textAnchor="middle" fontFamily="monospace" fontSize={8}
            fill={synthesizing ? SYNTH_COLOR : "#00e5ff"}
            fillOpacity={0.55}
          >
            {synthesizing ? "SYNTH"
              : isComplete  ? `${totalPhases}/${totalPhases}`
              : isRunning   ? `${completedCount}/${totalPhases}`
              : "READY"}
          </text>
        )}

        {/* ── Accessibility ── */}
        <title>
          {synthesizing ? "Synthesizing"
            : isComplete  ? "Analysis complete"
            : isRunning   ? `Step ${completedCount} of ${TOTAL}`
            : "Ready"}
        </title>
        <text x="-9999" y="-9999" aria-live="polite">
          {synthesizing
            ? `Synthesizing. Step ${TOTAL + 1} of ${TOTAL + 1}.`
            : `Step ${isRunning ? Math.min(completedCount + 1, TOTAL) : completedCount} of ${TOTAL}. ${isComplete ? "Complete" : isRunning ? "Running" : "Ready"}.`}
        </text>
      </svg>

      {/* ── Wolf sigil HTML overlay centred at cone apex ── */}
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
