import { useMemo, useEffect } from "react";
import type { CircularProtocolEngineProps, PhaseTimelineEntry, PhaseState } from "./wheelTypes";
import type { ConeTier } from "./coneConfig";
import { useWheelState } from "./wheelState";
import { classifyPhase } from "./wheelMath";
import { CenterCoreHTML } from "./CenterCore";

// ── SVG canvas ───────────────────────────────────────────────────────
const VB_W = 480;
const VB_H = 460;
const CX   = 240;

// ── Cone geometry ────────────────────────────────────────────────────
// Rings stack top-to-bottom: top ring is widest (largest rx), bottom ring
// is narrowest (smallest rx). Wolf sigil lives at the apex below all rings.
const TOP_Y  = 62;
const BOT_Y  = 360;
const APEX_Y = 418;
const PERSP  = 0.27;   // ry = rx * PERSP gives 3D perspective foreshortening

// ── Ring definitions (outermost → innermost) ─────────────────────────
const RING_DEFS = [
  { key: "READING",   rx: 198, strokeW: 20, speed: 22, cw: true,  color: "#00e5ff", glow: "rgba(0,229,255,0.65)"   },
  { key: "ANALYSIS",  rx: 153, strokeW: 17, speed: 16, cw: false, color: "#36d7b7", glow: "rgba(54,215,183,0.65)"  },
  { key: "STRUCTURE", rx: 113, strokeW: 14, speed: 11, cw: true,  color: "#818cf8", glow: "rgba(129,140,248,0.65)" },
  { key: "QUALITY",   rx:  78, strokeW: 12, speed:  8, cw: false, color: "#f59e0b", glow: "rgba(245,158,11,0.65)"  },
  { key: "PSYCH",     rx:  48, strokeW:  9, speed:  5, cw: true,  color: "#a855f7", glow: "rgba(168,85,247,0.65)"  },
] as const;

const N_RINGS = RING_DEFS.length;

// Distribute ring centre-y evenly: ring[0] at TOP_Y, ring[N-1] at BOT_Y
const RING_CY = RING_DEFS.map((_, i) =>
  N_RINGS > 1 ? TOP_Y + (i / (N_RINGS - 1)) * (BOT_Y - TOP_Y) : (TOP_Y + BOT_Y) / 2
);

// ── Math helpers ─────────────────────────────────────────────────────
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
  const span  = Math.abs(a2Deg - a1Deg);
  const large = span > 180 ? 1 : 0;
  // sweep=1 draws the shorter (CW) arc between the two points
  return `M ${x1} ${y1} A ${rx} ${ry} 0 ${large} 1 ${x2} ${y2}`;
}

// Approximate ellipse perimeter (Ramanujan)
function ellipPerim(rx: number, ry: number): number {
  const h = ((rx - ry) / (rx + ry)) ** 2;
  return Math.PI * (rx + ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

// ── Per-phase state helpers ───────────────────────────────────────────
function segmentColor(
  phaseState: PhaseState,
  isPhaseActive: boolean,
  ringColor: string,
): { color: string; opacity: number } {
  if (phaseState === "hardlock") return { color: "#dc2626", opacity: 0.90 };
  if (phaseState === "retry")    return { color: "#dc2626", opacity: 0.75 };
  if (isPhaseActive || phaseState === "processing") return { color: ringColor, opacity: 0.95 };
  if (phaseState === "complete") return { color: ringColor, opacity: 0.72 };
  return { color: ringColor, opacity: 0.08 };
}

function labelOpacity(phaseState: PhaseState, isPhaseActive: boolean): number {
  if (isPhaseActive || phaseState === "processing") return 1.0;
  if (phaseState === "complete") return 0.42;
  return 0.10;
}

// ── Ring-level state ──────────────────────────────────────────────────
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
  if (hasHardlock)             state = "hardlock";
  else if (hasRetry)           state = "retry";
  else if (isActive)           state = "active";
  else if (done === phases.length) state = "complete";
  else                         state = "pending";

  return { state, progress, hasPhases: true };
}

// ── Component ─────────────────────────────────────────────────────────
export function ConeEngine({
  phaseTimeline, runState, completedCount, size = 480, onCenterClick,
  synthesizing = false, elapsedSeconds, etaSecs, onTiersChange, onRegisterFocusTier,
}: CircularProtocolEngineProps) {
  const isThumbnail = size <= 120;

  const { TOTAL, getState, activePhaseNum } = useWheelState(phaseTimeline, runState, completedCount);

  const isRunning    = runState === "running";
  const isComplete   = runState === "completed" || runState === "completed_with_errors";
  const isHardlocked = runState === "hardlocked" || runState === "hardlocked_reviewable";

  const ringStates = useMemo(() =>
    RING_DEFS.map(rd => computeRingState(rd.key, phaseTimeline, getState, activePhaseNum, synthesizing)),
    [phaseTimeline, getState, activePhaseNum, synthesizing],
  );

  // Per-ring list of phases for segment rendering
  const ringPhaseData = useMemo(() =>
    RING_DEFS.map(rd =>
      phaseTimeline
        .filter(p => p.state !== "skipped")
        .filter(p => classifyPhase(p.phaseNumber, p.label ?? `P${p.phaseNumber}`, p.phaseId) === rd.key)
    ),
    [phaseTimeline],
  );

  // Synthetic ConeTier array forwarded to the PROCESSING TIERS panel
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

  // Wolf sigil HTML overlay — centred at the cone apex (APEX_Y in SVG coords)
  const SIGIL_RADIUS = 95;
  const wolfScale   = (size * (44 / 480)) / 190;
  const svgHeight   = size * (VB_H / VB_W);
  const wolfTopPx   = (APEX_Y / VB_H) * svgHeight - SIGIL_RADIUS * wolfScale;
  const wolfLeftPx  = (CX    / VB_W) * size        - SIGIL_RADIUS * wolfScale;

  const coreRunState = runState === "completed_with_errors" ? "completed"
    : runState === "hardlocked_reviewable" ? "hardlocked"
    : runState;

  const wolfRingColor   = isHardlocked ? "#dc2626" : "#00e5ff";
  const wolfRingOpacity = isHardlocked ? 0.85 : isComplete ? 0.90 : isRunning ? 0.72 : 0.38;

  return (
    <div
      style={{ position: "relative", width: size, height: size * (VB_H / VB_W), display: "inline-block" }}
      data-testid="cone-engine"
    >
      <svg
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        width={size}
        height={size * (VB_H / VB_W)}
        style={{ overflow: "visible", display: "block", position: "absolute", inset: 0 }}
      >
        <defs>
          <filter id="ce-soft" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="2.5" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="ce-active" x="-70%" y="-70%" width="240%" height="240%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="ce-wolf" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur in="SourceGraphic" stdDeviation={isComplete ? 16 : isRunning ? 10 : 6} result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <filter id="ce-seg-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="3" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
          <radialGradient id="ce-ambient" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#00e5ff" stopOpacity={isRunning ? "0.07" : "0.03"} />
            <stop offset="100%" stopColor="#00e5ff" stopOpacity="0" />
          </radialGradient>
          {/* Front-face clip: only strokes at or below ring centre-y are "front face" */}
          {RING_CY.map((cy, i) => (
            <clipPath key={`ceFront${i}`} id={`ceFront${i}`}>
              <rect x={CX - 500} y={cy} width={1000} height={VB_H} />
            </clipPath>
          ))}
        </defs>

        {/* Ambient fill behind the cone */}
        <ellipse cx={CX} cy={(TOP_Y + APEX_Y) / 2} rx={220} ry={190} fill="url(#ce-ambient)" />

        {/* ── Five perspective rings ── */}
        {RING_DEFS.map((ring, i) => {
          const rs      = ringStates[i];
          const cy      = RING_CY[i];
          const ry      = ring.rx * PERSP;
          const phases  = ringPhaseData[i];
          const N       = phases.length;

          const isActive       = rs.state === "active";
          const isRingComplete = rs.state === "complete";
          const isRingPending  = !rs.hasPhases || rs.state === "pending";
          const isWobble       = rs.state === "retry" || rs.state === "hardlock";
          const isHardlockRing = rs.state === "hardlock";
          const isRetryRing    = rs.state === "retry";

          // Override ring colour on fault states
          const c   = isHardlockRing ? "#dc2626" : isRetryRing ? "#f59e0b" : ring.color;
          const slowing = isActive && rs.progress > 0.75;
          const dur = slowing ? ring.speed * 1.8 : ring.speed;

          const glowFilter  = isActive ? "url(#ce-active)" : isRingComplete ? "url(#ce-soft)" : undefined;
          const bodyOpacity = N > 0 ? 0 : (isRingComplete ? 0.72 : isActive ? 1.0 : isRingPending ? 0.05 : 0.30);

          // Reuse existing cone-ring-cw/ccw keyframes from index.css
          const rotClass = ring.cw ? "cone-ring-cw" : "cone-ring-ccw";
          const pauseClass = isRingComplete || (isRingPending && !isRunning && !isComplete) ? "cone-ring-paused" : "";
          const origin = `${CX}px ${cy}px`;

          const perim   = ellipPerim(ring.rx, ry);
          const dashOff = perim * (1 - Math.min(rs.progress, 1));

          const segSpan = N > 0 ? 360 / N : 360;
          const segGap  = N > 1 ? 1.5 : 0;
          const lblSize = Math.max(3.2, Math.min(5.2, ring.rx * 0.030));

          return (
            <g key={ring.key}>
              {/* ── Rotating group ── */}
              <g
                className={[rotClass, pauseClass].filter(Boolean).join(" ")}
                style={{ animationDuration: `${dur}s`, transformOrigin: origin } as React.CSSProperties}
              >
                {/* Wobble sub-group for retry/hardlock */}
                <g className={isWobble ? "gyro-eng-wobble" : ""}>

                  {/* Shadow depth band */}
                  <ellipse cx={CX} cy={cy} rx={ring.rx} ry={ry}
                    fill="none" stroke={c}
                    strokeWidth={ring.strokeW + 5}
                    strokeOpacity={isActive ? 0.10 : 0.03}
                  />

                  {/* Solid ring body — only rendered when no per-phase segments */}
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
                        strokeOpacity={isRingComplete ? 0.20 : isActive ? 0.32 : 0.06}
                      />
                    </>
                  )}

                  {/* ── Per-phase elliptic arc segments ── */}
                  {N > 0 && phases.map((phase, si) => {
                    const a1 = si * segSpan - 90 + segGap / 2;
                    const a2 = (si + 1) * segSpan - 90 - segGap / 2;
                    const phaseState    = getState(phase.phaseNumber);
                    const isPhaseActive = phase.phaseNumber === activePhaseNum;
                    const { color: sc, opacity: so } = segmentColor(phaseState, isPhaseActive, c);
                    const useGlow = isPhaseActive || phaseState === "processing";
                    return (
                      <path key={phase.phaseNumber}
                        d={ellipticArcPath(CX, cy, ring.rx, ry, a1, a2)}
                        fill="none"
                        stroke={sc}
                        strokeWidth={ring.strokeW}
                        strokeOpacity={so}
                        filter={useGlow ? "url(#ce-seg-glow)" : undefined}
                        className={useGlow ? "gyro-eng-seg-active" : undefined}
                      />
                    );
                  })}

                  {/* Inner bevel + outer edge overlaid on segments */}
                  {N > 0 && (
                    <>
                      <ellipse cx={CX} cy={cy} rx={ring.rx * 0.84} ry={ry * 0.84}
                        fill="none" stroke={c}
                        strokeWidth={0.8}
                        strokeOpacity={isActive ? 0.28 : isRingComplete ? 0.16 : 0.05}
                      />
                      <ellipse cx={CX} cy={cy} rx={ring.rx * 1.05} ry={ry * 1.05}
                        fill="none" stroke={c}
                        strokeWidth={0.6}
                        strokeOpacity={isActive ? 0.20 : isRingComplete ? 0.12 : 0.03}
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
                        stroke="#040609"
                        strokeWidth={1.8}
                        strokeOpacity={0.9}
                      />
                    );
                  })}

                  {/* Generic tick marks when no phases */}
                  {!isThumbnail && N === 0 && Array.from({ length: 12 }, (_, t) => {
                    const aDeg = (t / 12) * 360;
                    const [ix, iy] = ePoint(CX, cy, ring.rx * 1.0,  ry * 1.0,  aDeg);
                    const [ox, oy] = ePoint(CX, cy, ring.rx * 1.08, ry * 1.08, aDeg);
                    return (
                      <line key={t} x1={ix} y1={iy} x2={ox} y2={oy}
                        stroke={c} strokeWidth={1.0}
                        strokeOpacity={isActive ? 0.38 : isRingComplete ? 0.22 : 0.08}
                      />
                    );
                  })}

                  {/* Progress arc (active, no phase segments) */}
                  {isActive && N === 0 && rs.progress > 0 && (
                    <ellipse cx={CX} cy={cy} rx={ring.rx} ry={ry}
                      fill="none" stroke={c}
                      strokeWidth={ring.strokeW * 1.25}
                      strokeOpacity={0.88}
                      strokeDasharray={`${perim.toFixed(2)} ${perim.toFixed(2)}`}
                      strokeDashoffset={dashOff.toFixed(2)}
                      filter="url(#ce-active)"
                      transform={`rotate(-90 ${CX} ${cy})`}
                      style={{ transition: "stroke-dashoffset 0.92s cubic-bezier(0.4,0,0.2,1)" }}
                    />
                  )}

                  {/* Front-face highlight seam (clips to below ring centre-y) */}
                  <ellipse cx={CX} cy={cy} rx={ring.rx} ry={ry}
                    fill="none" stroke={c}
                    strokeWidth={ring.strokeW * 0.22}
                    strokeOpacity={isActive ? 0.42 : isRingComplete ? 0.28 : 0.12}
                    clipPath={`url(#ceFront${i})`}
                  />
                </g>
              </g>

              {/* ── Static phase labels — outside rotation group, always readable ── */}
              {!isThumbnail && N > 0 && phases.map((phase, si) => {
                const midDeg = (si + 0.5) * segSpan - 90;
                const [lx, ly] = ePoint(CX, cy, ring.rx, ry, midDeg);
                const phaseState    = getState(phase.phaseNumber);
                const isPhaseActive = phase.phaseNumber === activePhaseNum;
                const lo  = labelOpacity(phaseState, isPhaseActive);
                const lbl = (phase.label ?? `P${phase.phaseNumber}`).toUpperCase();
                // Tangential rotation so text runs along the elliptic arc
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
              {isRingComplete && (
                <ellipse cx={CX} cy={cy} rx={ring.rx * 1.025} ry={ry * 1.025}
                  fill="none" stroke={c}
                  strokeWidth={1.5}
                  strokeOpacity={0.55}
                  filter="url(#ce-soft)"
                />
              )}
            </g>
          );
        })}

        {/* ── Wolf hub rings at cone apex ── */}
        <ellipse cx={CX} cy={APEX_Y} rx={28} ry={28 * PERSP * 1.4}
          fill="#00e5ff"
          fillOpacity={isComplete ? 0.18 : isRunning ? 0.10 : 0.04}
          filter="url(#ce-wolf)"
        />
        <ellipse cx={CX} cy={APEX_Y} rx={25} ry={25 * PERSP * 1.4}
          fill="none"
          stroke={wolfRingColor}
          strokeWidth={2}
          strokeOpacity={wolfRingOpacity}
          filter="url(#ce-soft)"
        />
        <ellipse cx={CX} cy={APEX_Y} rx={14} ry={14 * PERSP * 1.4}
          fill="none" stroke="#00e5ff"
          strokeWidth={0.8}
          strokeOpacity={isComplete ? 0.48 : 0.18}
        />

        {/* Thumbnail status */}
        {isThumbnail && (
          <text x={CX} y={APEX_Y + 20}
            textAnchor="middle"
            fontFamily="monospace"
            fontSize={7.5}
            fill="#00e5ff"
            fillOpacity={0.55}
          >
            {synthesizing ? "SYNTH"
              : isComplete  ? `${totalPhases}/${totalPhases}`
              : isRunning   ? `${completedCount}/${totalPhases}`
              : "READY"}
          </text>
        )}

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

      {/* ── Wolf sigil — HTML overlay, centred at cone apex ── */}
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
    </div>
  );
}

export default ConeEngine;
