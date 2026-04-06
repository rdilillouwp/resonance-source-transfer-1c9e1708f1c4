import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import type { CircularProtocolEngineProps } from "./wheelTypes";
import { CX, SIGIL_RADIUS, PHASE_DESCRIPTIONS } from "./wheelConfig";
import { useWheelState, useAnimationState } from "./wheelState";
import { CenterCoreHTML } from "./CenterCore";
import { CodexCone, CONE_APEX_Y, computeConeRings } from "./CodexCone";
import { buildConeTiers } from "./coneConfig";

// ── Wolf telemetry halo geometry ────────────────────────────────
// Wolf center: (CX=240, CONE_APEX_Y=368) in 480×480 viewBox
// Halo radius: SIGIL_RADIUS + 16 = 111 SVG units
//
// Arc angles (SVG convention: 0°=right, 90°=down, 180°=left, 270°=up):
//   8 o'clock = 150° (lower-left)  → ELAPSED arc centered at 150° (span 125°→175°)
//   4 o'clock = 30°  (lower-right) → ETA arc centered at 30°  (span 5°→55°)
//
// For readable text: arcs run counter-clockwise (sweep-flag=0)
//   going from larger angle to smaller → path direction has positive x-component at midpoint

const HALO_R       = SIGIL_RADIUS + 16;          // 111
const HALO_CX      = CX;                         // 240
const HALO_CY      = CONE_APEX_Y;                // 368
const PROGRESS_R   = SIGIL_RADIUS + 6;           // 101
const HALO_CIRC    = 2 * Math.PI * HALO_R;       // full halo circumference
const PROG_CIRC    = 2 * Math.PI * PROGRESS_R;   // progress ring circumference

// Arc endpoint helpers (angles in degrees)
function arcPt(angleDeg: number, r: number): [number, number] {
  const rad = angleDeg * (Math.PI / 180);
  return [
    parseFloat((HALO_CX + r * Math.cos(rad)).toFixed(2)),
    parseFloat((HALO_CY + r * Math.sin(rad)).toFixed(2)),
  ];
}

// ELAPSED arc: 175° → 125°, sweep=0 (CCW)
const [ex1, ey1] = arcPt(175, HALO_R);
const [ex2, ey2] = arcPt(125, HALO_R);
const ELAPSED_PATH = `M ${ex1} ${ey1} A ${HALO_R} ${HALO_R} 0 0 0 ${ex2} ${ey2}`;

// ETA arc: 55° → 5°, sweep=0 (CCW)
const [etax1, etay1] = arcPt(55, HALO_R);
const [etax2, etay2] = arcPt(5, HALO_R);
const ETA_PATH = `M ${etax1} ${etay1} A ${HALO_R} ${HALO_R} 0 0 0 ${etax2} ${etay2}`;

// ── Component ───────────────────────────────────────────────────

export default function ResonanceWheel({
  phaseTimeline, runState, completedCount, size = 480, onCenterClick, synthesizing,
  elapsedSeconds, etaSecs, onTiersChange, onRegisterFocusTier,
}: CircularProtocolEngineProps) {
  const scale      = size / 480;
  const isThumbnail = size <= 110;

  const {
    TOTAL, PHASE_CATEGORIES, getState, activePhaseNum,
    midAngle, phaseToIdx,
  } = useWheelState(phaseTimeline, runState, completedCount);

  const {
    torquePulse, retryStutter, sigilPulse, heartbeat,
  } = useAnimationState(phaseTimeline, runState, completedCount, TOTAL, midAngle, phaseToIdx);

  const statusLabel = runState === "idle" || runState === "error" ? "READY"
    : runState === "running" ? (synthesizing ? "SYNTHESIZING" : "ANALYZING")
    : runState === "failed" ? "FAILED"
    : runState === "completed_with_errors" ? "COMPLETE"
    : runState === "completed" ? "COMPLETE" : "NEEDS REVIEW";

  const statusColor = runState === "completed" || runState === "completed_with_errors" ? "#00b8d4"
    : runState === "running" ? "#00e5ff"
    : runState === "failed" ? "#dc2626"
    : runState === "hardlocked" ? "#8B0000" : "rgba(0,100,120,0.30)";

  const containerClass = runState === "idle" || runState === "error" || runState === "failed"
    ? "engine-idle-breathe"
    : runState === "hardlocked" ? "cog-hardlock-glow" : "";

  const synthesisPassed = runState === "completed" || runState === "completed_with_errors";

  const tiers = useMemo(
    () => buildConeTiers(PHASE_CATEGORIES, getState, activePhaseNum, synthesizing, synthesisPassed),
    [PHASE_CATEGORIES, getState, activePhaseNum, synthesizing, synthesisPassed],
  );

  const rings = useMemo(() => computeConeRings(tiers.length), [tiers.length]);

  const sigilTopPx  = (CONE_APEX_Y / 480) * size - SIGIL_RADIUS * scale;
  const sigilLeftPx = (CX / 480) * size - SIGIL_RADIUS * scale;

  const isRunning = runState === "running";

  // Emit tiers to parent for ConeLegend
  useEffect(() => {
    onTiersChange?.(tiers);
  }, [tiers, onTiersChange]);

  // Register focus function for ConeLegend tier-click cross-linking
  const [focusedTier, setFocusedTier] = useState(0);
  const tierBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!onRegisterFocusTier) return;
    onRegisterFocusTier((i: number) => {
      setFocusedTier(i);
      tierBtnRefs.current[i]?.focus();
    });
  }, [onRegisterFocusTier]);

  const activePhaseEntry = useMemo(
    () => phaseTimeline.find(p => p.state === "processing" || p.state === "retry"),
    [phaseTimeline],
  );

  const currentStepDesc = useMemo(() => {
    if (synthesizing) return "Synthesising all phase outputs";
    if (!activePhaseEntry) return null;
    return activePhaseEntry.label ?? PHASE_DESCRIPTIONS[activePhaseEntry.phaseNumber] ?? null;
  }, [activePhaseEntry, synthesizing]);

  const fmtTime = (s: number) => {
    if (!Number.isFinite(s) || s < 0) return "--:--";
    const r = Math.round(s);
    return `${String(Math.floor(r / 60)).padStart(2, "0")}:${String(r % 60).padStart(2, "0")}`;
  };

  const elapsedLabel = (elapsedSeconds !== undefined && elapsedSeconds > 0) ? fmtTime(elapsedSeconds) : null;
  const etaLabel = etaSecs === "imminent" ? "~0:15"
    : etaSecs === "calculating" ? "…"
    : (typeof etaSecs === "number" && etaSecs > 0) ? `~${fmtTime(etaSecs)}`
    : null;

  // Progress ring fraction (overall phases completed)
  const overallProgress = useMemo(() => {
    if (synthesizing) return 1.0;
    if (TOTAL <= 0) return 0;
    return Math.min(completedCount / TOTAL, 1.0);
  }, [synthesizing, completedCount, TOTAL]);

  const handleTierKeyDown = useCallback((e: React.KeyboardEvent, i: number) => {
    const last = tiers.length - 1;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      const n = Math.min(last, i + 1);
      setFocusedTier(n);
      tierBtnRefs.current[n]?.focus();
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      const n = Math.max(0, i - 1);
      setFocusedTier(n);
      tierBtnRefs.current[n]?.focus();
    }
  }, [tiers]);

  const handleWheelClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!onCenterClick) return;
    const target = e.target as HTMLElement;
    if (target.closest("[data-wheel-segment]") || target.closest("[data-testid='engine-sigil']")) return;
    onCenterClick();
  }, [onCenterClick]);

  return (
    <div
      className={`relative flex items-center justify-center select-none ${containerClass}`}
      style={{ width: size, height: size, overflow: "visible", cursor: onCenterClick ? "pointer" : undefined }}
      onClick={handleWheelClick}
      data-testid="protocol-engine"
      aria-label={`Resonance analysis engine. Status: ${statusLabel}. ${synthesizing ? `${TOTAL + 1} of ${TOTAL + 1}` : `${completedCount} of ${TOTAL}`} steps completed.`}
    >
      {/* ── Cone SVG ── */}
      <svg
        width={size} height={size}
        viewBox="0 0 480 480"
        xmlns="http://www.w3.org/2000/svg"
        style={{ position: "absolute", inset: 0, overflow: "visible" }}
        aria-hidden="true"
      >
        {/* Wolf halo arc path definitions */}
        {!isThumbnail && (
          <defs>
            <path id="wolf-halo-elapsed" d={ELAPSED_PATH} />
            <path id="wolf-halo-eta"     d={ETA_PATH} />
          </defs>
        )}

        <CodexCone
          tiers={tiers}
          runState={runState}
          heartbeat={heartbeat}
          retryStutter={retryStutter}
          synthesizing={synthesizing}
          isThumbnail={isThumbnail}
          completedCount={synthesizing ? TOTAL + 1 : completedCount}
          totalPhases={synthesizing ? TOTAL + 1 : TOTAL}
          statusLabel={statusLabel}
          statusColor={statusColor}
        />

        {/* ── Telemetry halo ring — arc sections around wolf ── */}
        {!isThumbnail && isRunning && (() => {
          const R = SIGIL_RADIUS + 16; // 111 SVG units from wolf center
          const cx = CX;
          const cy = CONE_APEX_Y;
          const toRad = (d: number) => (d * Math.PI) / 180;

          // Compute a point on the ring at math angle deg (0=right, CCW positive)
          const pt = (deg: number) => ({
            x: cx + R * Math.cos(toRad(deg)),
            y: cy - R * Math.sin(toRad(deg)),
          });

          // Build SVG arc path. sweep=1 means CW in SVG (text flows left-to-right along bottom arcs).
          // largeArc=1 if the arc spans > 180°.
          const arcSeg = (startDeg: number, endDeg: number, sweepFlag: 0 | 1, spanDeg: number) => {
            const s = pt(startDeg);
            const e = pt(endDeg);
            const large = spanDeg > 180 ? 1 : 0;
            return `M ${s.x} ${s.y} A ${R} ${R} 0 ${large} ${sweepFlag} ${e.x} ${e.y}`;
          };

          // TOP ARC: step X/Y — spans 30°–150° (upper portion), text flows left to right
          // In SVG, going from 150°→30° with sweep=0 (CCW) draws the upper arc, text reads normally.
          const topPath = arcSeg(150, 30, 0, 120);

          // Step progress arc: filled portion from 150° going CW (decreasing angle) by stepProgress
          const totalPhases = (synthesizing ? TOTAL + 1 : TOTAL) || 1;
          const stepProgress = synthesizing ? 1 : Math.min(completedCount / totalPhases, 1);
          const progressFilled = 120 * stepProgress;
          const progressFilledPath = stepProgress > 0.01
            ? arcSeg(150, Math.max(30, 150 - progressFilled), 0, progressFilled)
            : null;

          const stepNum = synthesizing ? TOTAL + 1 : Math.min(completedCount + 1, TOTAL);
          const stepLabel = `${stepNum} / ${TOTAL}`;

          // LEFT ARC: ELAPSED — spans 195°–285° (lower-left quadrant)
          // sweep=1 (CW in SVG screen) traces the short lower-left arc from 195° to 285°
          // textPath flows from 195°(outer-left) through 240°(bottom-left) to 285°: readable along lower-left
          const elapsedPath = arcSeg(195, 285, 1, 90);

          // RIGHT ARC: ETA — spans 255°–345° (lower-right quadrant)
          // sweep=1 (CW in SVG screen) traces the short lower-right arc from 255° to 345°
          // textPath flows from 255°(bottom-left-area) through 300°(bottom-right) to 345°(outer-right)
          const etaPath = arcSeg(255, 345, 1, 90);

          // Tick marks: short radial lines at section boundaries
          // Section boundaries: 30°, 150° (top arc ends), 195°, 285° (elapsed arc), 255°, 345° (eta arc)
          const tickAngles = [30, 150, 195, 285, 255, 345];
          const tickInner = R - 4;
          const tickOuter = R + 4;
          const tickLines = tickAngles.map(deg => {
            const inner = {
              x: cx + tickInner * Math.cos(toRad(deg)),
              y: cy - tickInner * Math.sin(toRad(deg)),
            };
            const outer = {
              x: cx + tickOuter * Math.cos(toRad(deg)),
              y: cy - tickOuter * Math.sin(toRad(deg)),
            };
            return { inner, outer, deg };
          });

          return (
            <g>
              <defs>
                <filter id="ring-glow" x="-25%" y="-25%" width="150%" height="150%">
                  <feGaussianBlur in="SourceGraphic" stdDeviation="1.5" result="blur" />
                  <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
                </filter>
                <path id="arc-elapsed" d={elapsedPath} />
                <path id="arc-eta" d={etaPath} />
                <path id="arc-step" d={topPath} />
              </defs>

              {/* Thin base ring — full circle, very subtle */}
              <circle
                cx={cx} cy={cy} r={R}
                fill="none"
                stroke="rgba(0,229,255,0.13)"
                strokeWidth="0.5"
                filter="url(#ring-glow)"
              />

              {/* Section divider ticks at arc boundaries */}
              {tickLines.map(({ inner, outer, deg }) => (
                <line
                  key={`tick-${deg}`}
                  x1={inner.x} y1={inner.y}
                  x2={outer.x} y2={outer.y}
                  stroke="rgba(0,229,255,0.30)"
                  strokeWidth="0.8"
                  strokeLinecap="round"
                />
              ))}

              {/* Top progress arc track */}
              <path d={topPath} fill="none" stroke="rgba(0,229,255,0.10)" strokeWidth="2.5" strokeLinecap="round" />
              {/* Top progress arc filled */}
              {progressFilledPath && (
                <path
                  d={progressFilledPath}
                  fill="none"
                  stroke="rgba(0,229,255,0.58)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              )}
              {/* Step count label on top arc */}
              <text fontFamily="'Orbitron', monospace" fontSize="6.5" letterSpacing="1.5" fill="#00e5ff" fillOpacity={0.55} data-testid="text-step-arc">
                <textPath href="#arc-step" startOffset="50%" textAnchor="middle">{stepLabel}</textPath>
              </text>

              {/* Left arc: ELAPSED — fades in when elapsed > 0 */}
              <g style={{ opacity: elapsedLabel ? 1 : 0, transition: "opacity 0.6s ease" }}>
                <path d={elapsedPath} fill="none" stroke="rgba(0,229,255,0.18)" strokeWidth="1.5" strokeLinecap="round" />
                <text fontFamily="'Orbitron', monospace" fontSize="5" letterSpacing="1.2" fill="#00e5ff" fillOpacity={0.42}>
                  <textPath href="#arc-elapsed" startOffset="25%" textAnchor="middle">ELAPSED</textPath>
                </text>
                <text fontFamily="'JetBrains Mono', monospace" fontSize="8" letterSpacing="0.5" fill="#00e5ff" fillOpacity={0.80} data-testid="text-elapsed-in-cone">
                  <textPath href="#arc-elapsed" startOffset="72%" textAnchor="middle">{elapsedLabel ?? ""}</textPath>
                </text>
              </g>

              {/* Right arc: ETA — fades in when ETA exists */}
              <g style={{ opacity: etaLabel ? 1 : 0, transition: "opacity 0.6s ease" }}>
                <path d={etaPath} fill="none" stroke="rgba(0,229,255,0.18)" strokeWidth="1.5" strokeLinecap="round" />
                <text fontFamily="'Orbitron', monospace" fontSize="5" letterSpacing="1.2" fill="#00e5ff" fillOpacity={0.42}>
                  <textPath href="#arc-eta" startOffset="75%" textAnchor="middle">ETA</textPath>
                </text>
                <text fontFamily="'JetBrains Mono', monospace" fontSize="8" letterSpacing="0.5" fill="#00e5ff" fillOpacity={0.80} data-testid="text-eta-in-cone">
                  <textPath href="#arc-eta" startOffset="28%" textAnchor="middle">{etaLabel ?? ""}</textPath>
                </text>
              </g>
            </g>
          );
        })()}
      </svg>

      {/* ── Wolf Sigil — positioned at cone apex ── */}
      <div
        style={{
          position: "absolute",
          top:  sigilTopPx,
          left: sigilLeftPx,
          zIndex: 10,
          pointerEvents: "none",
        }}
      >
        <CenterCoreHTML
          runState={runState}
          scale={scale}
          sigilPulse={sigilPulse}
          torquePulse={torquePulse}
          heartbeat={heartbeat}
          onCenterClick={onCenterClick}
          isThumbnail={isThumbnail}
        />
      </div>

      {/* ── Tier accessibility buttons ── */}
      {!isThumbnail && (
        <div
          role="toolbar"
          aria-label="Processing layers"
          className="absolute inset-0 pointer-events-none"
          style={{ zIndex: 12 }}
        >
          {tiers.map((tier, i) => {
            const geo      = rings[i];
            const pxCY     = (geo.cy / 480) * size;
            const pxRX     = (geo.rx / 480) * size;
            const pxRY     = ((geo.ry + geo.strokeW * 0.5) / 480) * size;
            const isFocused = focusedTier === i;
            return (
              <button
                key={`tb${i}`}
                ref={el => { tierBtnRefs.current[i] = el; }}
                type="button"
                tabIndex={isFocused ? 0 : -1}
                aria-label={`${tier.label}. Status: ${tier.state}`}
                aria-pressed={tier.state === "active"}
                data-wheel-segment={i}
                data-testid={`wheel-segment-${i}`}
                className="wheel-segment-focus pointer-events-auto absolute"
                onKeyDown={e => handleTierKeyDown(e, i)}
                onFocus={() => setFocusedTier(i)}
                style={{
                  left:   (CX / 480) * size - pxRX,
                  top:    pxCY - pxRY,
                  width:  pxRX * 2,
                  height: pxRY * 2,
                  borderRadius: "50%",
                  background: "transparent",
                  border: "none",
                  padding: 0,
                  outline: "none",
                  cursor: "pointer",
                  boxShadow: isFocused
                    ? `0 0 0 2px ${tier.color}, 0 0 8px ${tier.glow}`
                    : "none",
                }}
              />
            );
          })}
        </div>
      )}

      {/* Screen reader live region */}
      <div role="status" aria-live="polite" className="sr-only">
        {synthesizing
          ? `Step ${TOTAL + 1} of ${TOTAL + 1}`
          : `Step ${runState === "running" ? Math.min(completedCount + 1, TOTAL) : completedCount} of ${TOTAL}`
        }. Status: {statusLabel}.
      </div>

    </div>
  );
}
