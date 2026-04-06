import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import type { CircularProtocolEngineProps } from "./wheelTypes";
import { CX, SIGIL_RADIUS, PHASE_DESCRIPTIONS } from "./wheelConfig";
import { useWheelState, useAnimationState } from "./wheelState";
import { CenterCoreHTML } from "./CenterCore";
import { WheelTooltip } from "./WheelTooltip";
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

  const [tooltipInfo, setTooltipInfo] = useState<{
    visible: boolean; x: number; y: number; label: string; description?: string;
  }>({ visible: false, x: 0, y: 0, label: "" });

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
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const geo = rings[i];
      const px  = (CX / 480) * size;
      const py  = (geo.cy / 480) * size - (geo.ry / 480) * size - 8;
      setTooltipInfo({
        visible: true, x: px, y: py,
        label: tiers[i].label,
        description: `Status: ${tiers[i].state} · ${Math.round(tiers[i].progress * 100)}% complete`,
      });
      setTimeout(() => setTooltipInfo(prev => ({ ...prev, visible: false })), 3000);
    } else if (e.key === "Escape") {
      setTooltipInfo(prev => ({ ...prev, visible: false }));
    }
  }, [tiers, rings, size]);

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

        {/* ── Wolf telemetry halo — thin arc ring + textPath labels ── */}
        {!isThumbnail && isRunning && (
          <g style={{ opacity: 1, transition: "opacity 0.6s ease" }}>
            {/* Full halo ring — very dim structural guide */}
            <circle
              cx={HALO_CX} cy={HALO_CY} r={HALO_R}
              fill="none"
              stroke="rgba(0,229,255,0.10)"
              strokeWidth={0.8}
            />

            {/* Overall progress arc — bright, grows as phases complete */}
            {overallProgress > 0.01 && (
              <circle
                cx={HALO_CX} cy={HALO_CY} r={PROGRESS_R}
                fill="none"
                stroke="#00e5ff"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeDasharray={`${(PROG_CIRC * overallProgress).toFixed(2)} ${PROG_CIRC.toFixed(2)}`}
                strokeOpacity={0.55}
                transform={`rotate(-90 ${HALO_CX} ${HALO_CY})`}
              />
            )}

            {/* ELAPSED arc label — lower-left (8 o'clock) */}
            {elapsedLabel && (
              <text
                fontFamily="'JetBrains Mono', monospace"
                fontSize="8.5"
                letterSpacing="0.8"
                fill="#00e5ff"
                fillOpacity={0.82}
                data-testid="text-elapsed-in-cone"
              >
                <textPath
                  href="#wolf-halo-elapsed"
                  startOffset="50%"
                  textAnchor="middle"
                >
                  {`ELAPSED · ${elapsedLabel}`}
                </textPath>
              </text>
            )}

            {/* ETA arc label — lower-right (4 o'clock) */}
            {etaLabel && (
              <text
                fontFamily="'JetBrains Mono', monospace"
                fontSize="8.5"
                letterSpacing="0.8"
                fill="#00e5ff"
                fillOpacity={0.68}
                data-testid="text-eta-in-cone"
              >
                <textPath
                  href="#wolf-halo-eta"
                  startOffset="50%"
                  textAnchor="middle"
                >
                  {`ETA · ${etaLabel}`}
                </textPath>
              </text>
            )}
          </g>
        )}

        {/* ── Current step description — below wolf ── */}
        {!isThumbnail && isRunning && currentStepDesc && (
          <text
            x={CX}
            y={CONE_APEX_Y + SIGIL_RADIUS + 22}
            textAnchor="middle"
            fontFamily="'JetBrains Mono', monospace"
            fontSize="8"
            letterSpacing="0.5"
            fill="#00e5ff"
            fillOpacity={0.75}
            style={{ transition: "opacity 0.5s ease" }}
            data-testid="text-step-description"
          >
            {currentStepDesc.length > 44 ? currentStepDesc.slice(0, 44) + "…" : currentStepDesc}
          </text>
        )}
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

      <WheelTooltip
        visible={tooltipInfo.visible}
        x={tooltipInfo.x}
        y={tooltipInfo.y}
        label={tooltipInfo.label}
        description={tooltipInfo.description}
      />
    </div>
  );
}
