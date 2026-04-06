import { useState, useCallback, useRef, useMemo } from "react";
import type { CircularProtocolEngineProps } from "./wheelTypes";
import { CX, SIGIL_RADIUS, PHASE_DESCRIPTIONS } from "./wheelConfig";
import { useWheelState, useAnimationState } from "./wheelState";
import { CenterCoreHTML } from "./CenterCore";
import { WheelTooltip } from "./WheelTooltip";
import { CodexCone, CONE_APEX_Y, computeConeRings } from "./CodexCone";
import { buildConeTiers } from "./coneConfig";

export default function ResonanceWheel({
  phaseTimeline, runState, completedCount, size = 480, onCenterClick, synthesizing,
  elapsedSeconds, etaSecs,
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
  const etaLabel = etaSecs === "imminent" ? "Any moment…"
    : etaSecs === "calculating" ? "Calculating…"
    : (typeof etaSecs === "number" && etaSecs > 0) ? `~${fmtTime(etaSecs)}`
    : null;

  const [focusedTier, setFocusedTier]     = useState(0);
  const [tooltipInfo, setTooltipInfo]     = useState<{
    visible: boolean; x: number; y: number; label: string; description?: string;
  }>({ visible: false, x: 0, y: 0, label: "" });
  const tierBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);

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

        {/* ── Current step description — below wolf ── */}
        {!isThumbnail && isRunning && currentStepDesc && (
          <text
            x={CX}
            y={CONE_APEX_Y + SIGIL_RADIUS + 18}
            textAnchor="middle"
            fontFamily="'JetBrains Mono', monospace"
            fontSize="8"
            letterSpacing="0.5"
            fill="#00e5ff"
            fillOpacity={0.80}
            style={{ transition: "opacity 0.5s ease" }}
            data-testid="text-step-description"
          >
            {currentStepDesc.length > 42 ? currentStepDesc.slice(0, 42) + "…" : currentStepDesc}
          </text>
        )}

        {/* ── Elapsed / ETA floating labels — 8 o'clock / 4 o'clock of wolf ── */}
        {!isThumbnail && isRunning && elapsedLabel && (
          <>
            <text
              x={CX - SIGIL_RADIUS - 10}
              y={CONE_APEX_Y + 4}
              textAnchor="end"
              fontFamily="'JetBrains Mono', monospace"
              fontSize="7.5"
              letterSpacing="0.5"
              fill="#00e5ff"
              fillOpacity={0.70}
              data-testid="text-elapsed-in-cone"
            >
              {elapsedLabel}
            </text>
            <text
              x={CX - SIGIL_RADIUS - 10}
              y={CONE_APEX_Y - 5}
              textAnchor="end"
              fontFamily="'Orbitron', monospace"
              fontSize="5.5"
              letterSpacing="1"
              fill="#00e5ff"
              fillOpacity={0.45}
            >
              ELAPSED
            </text>
          </>
        )}

        {!isThumbnail && isRunning && etaLabel && (
          <>
            <text
              x={CX + SIGIL_RADIUS + 10}
              y={CONE_APEX_Y + 4}
              textAnchor="start"
              fontFamily="'JetBrains Mono', monospace"
              fontSize="7.5"
              letterSpacing="0.5"
              fill="#00e5ff"
              fillOpacity={0.70}
              data-testid="text-eta-in-cone"
            >
              {etaLabel}
            </text>
            <text
              x={CX + SIGIL_RADIUS + 10}
              y={CONE_APEX_Y - 5}
              textAnchor="start"
              fontFamily="'Orbitron', monospace"
              fontSize="5.5"
              letterSpacing="1"
              fill="#00e5ff"
              fillOpacity={0.45}
            >
              ETA
            </text>
          </>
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
                onClick={() => {
                  setTooltipInfo({
                    visible: true,
                    x: (CX / 480) * size,
                    y: pxCY - pxRY - 8,
                    label: tier.label,
                    description: `Status: ${tier.state} · ${Math.round(tier.progress * 100)}% complete`,
                  });
                  setTimeout(() => setTooltipInfo(prev => ({ ...prev, visible: false })), 3000);
                }}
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
