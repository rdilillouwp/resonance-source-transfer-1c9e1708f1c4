import { useState, useCallback, useRef, useEffect } from "react";
import type { CircularProtocolEngineProps } from "./wheelTypes";
import { CX, CY, PHASE_INTERNAL_SUBTEXT, FRONT_FACING_PHASE_LABELS, PHASE_STATUS_PHRASES, SIGIL_RADIUS, getPublicStageLabel } from "./wheelConfig";
import { useWheelState, useAnimationState } from "./wheelState";
import { WheelDefs } from "./WheelDefs";
import { AtmosphereLayer, OuterSmokeEffect, PulseGradient, EnergyRing } from "./StateHalo";
import { OutputRing } from "./OutputRing";
import { AuthorityRing } from "./AuthorityRing";
import { GearRing } from "./GearRing";
import { TickRing, PhaseTickMarks, ActiveRadialTicks } from "./TickRing";
import { ProtocolRingBorders, ProtocolRingSegments, ProtocolRingOverlay, ProgressArc, FixedArrowIndicator } from "./ProtocolRing";
import { CenterCore, CenterCoreSVG, CenterCoreHTML } from "./CenterCore";
import { CountRing } from "./CountRing";
import { WheelTooltip } from "./WheelTooltip";
import { getPhaseAngle } from "./wheelMath";
import { RING_START_R, RING_THICKNESS } from "./wheelConfig";

export default function ResonanceWheel({ phaseTimeline, runState, completedCount, size = 480, onCenterClick, synthesizing, lockRotation, elapsedSeconds, etaSecs, isAdmin = false }: CircularProtocolEngineProps) {
  // Returns the tooltip label text for a given phase segment.
  // Admin users see the internal technical phase label (FRONT_FACING_PHASE_LABELS).
  // Non-admin users see the public-safe stage label (getPublicStageLabel with optional
  // live publicLabel from the timeline entry taking precedence over the static map).
  function getTooltipLabel(num: number, fallback: string): string {
    if (isAdmin) return FRONT_FACING_PHASE_LABELS[num] ?? fallback;
    const entry = phaseTimeline.find(e => e.phaseNumber === num);
    return getPublicStageLabel(num, entry?.publicLabel);
  }
  const scale = size / 480;
  const isThumbnail = size <= 110;

  const {
    activePhaseNums, TOTAL, PHASE_LABELS, PHASE_IDS, PHASE_CATEGORIES,
    phaseToIdx, midAngle, categoryRingLayout, outerMostR,
    getState, activePhaseNum, categoryCompletion,
    energyLevel, dataFlowParticles,
  } = useWheelState(phaseTimeline, runState, completedCount, isAdmin);

  const {
    ignitingIdx, handoffBurstIdx,
    cogRotation, torquePulse, activeRadialTicks: activeRadialTicksState,
    retryStutter, hardlockSeize, sigilPulse,
    heartbeat, wheelRotation, wheelGroup1Ref, wheelGroup2Ref,
    validationIntensity, transitionBurst, periodicPulse, leadingArcAngle,
  } = useAnimationState(phaseTimeline, runState, completedCount, TOTAL, midAngle, phaseToIdx, lockRotation, elapsedSeconds, etaSecs, activePhaseNums, getState);

  const { pulseI } = CenterCore({ runState, scale, sigilPulse, torquePulse, heartbeat, energyLevel });

  const statusLabel = runState === "idle" || runState === "error" ? "READY"
    : runState === "running" ? (synthesizing ? "SYNTHESIZING" : "EXECUTING")
    : runState === "failed" ? "INTERRUPTED"
    : runState === "completed_with_errors" ? "COMPLETE"
    : runState === "completed" ? "COMPLETE"
    : runState === "hardlocked" || runState === "hardlocked_reviewable" ? "BREACH"
    : "INTERRUPTED";

  const statusColor = runState === "completed" || runState === "completed_with_errors" ? "#00b8d4"
    : runState === "running" ? "#2DD4D8"
    : runState === "failed" || runState === "knowledge_gap" ? "#dc2626"
    : runState === "hardlocked" || runState === "hardlocked_reviewable" ? "#8B0000" : "rgba(0,100,120,0.30)";

  const containerClass = runState === "idle" || runState === "error" || runState === "failed" || runState === "knowledge_gap" ? "engine-idle-breathe"
    : runState === "hardlocked" || runState === "hardlocked_reviewable" ? "cog-hardlock-glow" : "";

  const viewBoxPadding = Math.max(55, (outerMostR - 240) + 30);
  const viewBoxSize = 480 + viewBoxPadding * 2;

  const activePhrase = runState === "running" && activePhaseNum !== null
    ? (PHASE_STATUS_PHRASES[activePhaseNum] ?? null)
    : null;

  const [displayedPhrase, setDisplayedPhrase] = useState<string | null>(activePhrase);
  const [phraseOpacity, setPhraseOpacity] = useState(activePhrase ? 1 : 0);
  const phraseFadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (activePhrase === displayedPhrase) return;
    if (phraseFadeTimerRef.current) clearTimeout(phraseFadeTimerRef.current);
    if (activePhrase === null) {
      setPhraseOpacity(0);
      phraseFadeTimerRef.current = setTimeout(() => setDisplayedPhrase(null), 300);
    } else {
      setPhraseOpacity(0);
      phraseFadeTimerRef.current = setTimeout(() => {
        setDisplayedPhrase(activePhrase);
        setPhraseOpacity(1);
      }, 180);
    }
    return () => { if (phraseFadeTimerRef.current) clearTimeout(phraseFadeTimerRef.current); };
  }, [activePhrase]);

  const [focusedSegment, setFocusedSegment] = useState<number>(0);
  const [tooltipInfo, setTooltipInfo] = useState<{ visible: boolean; x: number; y: number; label: string; description?: string }>({ visible: false, x: 0, y: 0, label: "" });
  const segmentRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleSegmentKeyDown = useCallback((e: React.KeyboardEvent, currentIdx: number) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      const next = (currentIdx + 1) % TOTAL;
      setFocusedSegment(next);
      segmentRefs.current[next]?.focus();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      const prev = (currentIdx - 1 + TOTAL) % TOTAL;
      setFocusedSegment(prev);
      segmentRefs.current[prev]?.focus();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const num = activePhaseNums[currentIdx] ?? (currentIdx + 1);
      const label = PHASE_LABELS[num] ?? `Phase ${num}`;
      const state = getState(num);
      const stateLabel = state === "complete" ? "Complete" : state === "processing" ? "Processing" : state === "retry" ? "Retrying" : state === "hardlock" ? "Blocked" : state === "skipped" ? "Skipped" : "Pending";
      const ma = midAngle(num);
      const midR = RING_START_R + RING_THICKNESS / 2;
      const px = ((CX + midR * Math.cos(ma) + viewBoxPadding) / viewBoxSize) * size;
      const py = ((CY + midR * Math.sin(ma) + viewBoxPadding) / viewBoxSize) * size;
      setTooltipInfo({ visible: true, x: px, y: py - 20, label: `${getTooltipLabel(num, label)}: ${stateLabel}`, description: isAdmin ? (PHASE_INTERNAL_SUBTEXT[num] ?? `Step ${num} of ${TOTAL}`) : undefined });
      setTimeout(() => setTooltipInfo(prev => ({ ...prev, visible: false })), 3000);
    } else if (e.key === "Escape") {
      setTooltipInfo(prev => ({ ...prev, visible: false }));
    }
  }, [TOTAL, activePhaseNums, PHASE_LABELS, getState, midAngle, size, viewBoxPadding, viewBoxSize]);

  const segmentAriaLabel = useCallback((idx: number) => {
    const num = activePhaseNums[idx] ?? (idx + 1);
    const state = getState(num);
    const stateLabel = state === "complete" ? "complete" : state === "processing" ? "processing" : state === "retry" ? "retrying" : state === "hardlock" ? "blocked" : state === "skipped" ? "skipped" : "pending";
    // Non-admin users see public stage names; admin users see the step number.
    const stepDesc = isAdmin ? `Analysis step ${num}` : (PHASE_LABELS[num] ?? "Analysis stage");
    return `${stepDesc}, status ${stateLabel}`;
  }, [activePhaseNums, PHASE_LABELS, getState, isAdmin]);

  const handleWheelClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!onCenterClick) return;
    const target = e.target as HTMLElement;
    if (target.closest("[data-wheel-segment]") || target.closest("[data-testid='engine-sigil']")) return;
    onCenterClick();
  }, [onCenterClick]);

  return (
    <div
      className={`relative flex items-center justify-center select-none ${containerClass}`}
      style={{ width: size, height: size, overflow: "hidden", cursor: onCenterClick ? "pointer" : undefined, touchAction: "pan-y" }}
      onClick={handleWheelClick}
      data-testid="protocol-engine"
      aria-label={`Resonance analysis engine. Status: ${statusLabel}. ${completedCount} of ${TOTAL} steps completed.`}
    >
      <svg width={size} height={size} viewBox={`${-viewBoxPadding} ${-viewBoxPadding} ${viewBoxSize} ${viewBoxSize}`} xmlns="http://www.w3.org/2000/svg"
        style={{ position: "absolute", inset: 0, overflow: "visible", touchAction: "pan-y" }}
        aria-hidden="true">

        <WheelDefs runState={runState} />

        {!isThumbnail && <AtmosphereLayer runState={runState} outerMostR={outerMostR} />}

        {!isThumbnail && (
          <OutputRing
            categories={PHASE_CATEGORIES}
            categoryRingLayout={categoryRingLayout}
            categoryCompletion={categoryCompletion}
            cogRotation={cogRotation}
            runState={runState}
            getState={getState}
            phaseLabels={PHASE_LABELS}
            energyLevel={energyLevel}
            pixelScale={size / viewBoxSize}
          />
        )}

        <AuthorityRing
          runState={runState}
          cogRotation={cogRotation}
          validationIntensity={validationIntensity}
          transitionBurst={transitionBurst}
          retryStutter={retryStutter}
          hardlockSeize={hardlockSeize}
          periodicPulse={periodicPulse}
        />

        <GearRing
          runState={runState}
          cogRotation={cogRotation}
          energyLevel={energyLevel}
          dataFlowParticles={dataFlowParticles}
          periodicPulse={periodicPulse}
        />

        {!isThumbnail && (
          <TickRing
            runState={runState}
            activePhaseNum={activePhaseNum}
            activeRadialTicks={activeRadialTicksState}
            midAngle={midAngle}
            outerMostR={outerMostR}
          />
        )}

        {!isThumbnail && <OuterSmokeEffect runState={runState} outerMostR={outerMostR} periodicPulse={periodicPulse} />}

        {!isThumbnail && <ProtocolRingBorders />}

        {!isThumbnail && (
          <g ref={wheelGroup1Ref}>
            <PhaseTickMarks />
            <ProtocolRingSegments
              runState={runState}
              total={TOTAL}
              activePhaseNums={activePhaseNums}
              getState={getState}
              ignitingIdx={ignitingIdx}
              handoffBurstIdx={handoffBurstIdx}
              wheelRotation={wheelRotation}
              hardlockSeize={hardlockSeize}
              energyLevel={energyLevel}
              heartbeat={heartbeat}
              periodicPulse={periodicPulse}
            />
            <ActiveRadialTicks
              activePhaseNum={activePhaseNum}
              activeRadialTicks={activeRadialTicksState}
              midAngle={midAngle}
            />
          </g>
        )}

        {!isThumbnail && <ProgressArc completedCount={completedCount} total={TOTAL} runState={runState} synthesizing={synthesizing} />}

        {!isThumbnail && <FixedArrowIndicator runState={runState} />}

        <CenterCoreSVG runState={runState} heartbeat={heartbeat} />

        <PulseGradient runState={runState} pulseI={pulseI} />

        <EnergyRing runState={runState} pulseI={pulseI} torquePulse={torquePulse} />

        {!isThumbnail && (
          <g ref={wheelGroup2Ref}>
            <ProtocolRingOverlay
              activePhaseNum={activePhaseNum}
              midAngle={midAngle}
              phaseTimeline={phaseTimeline}
              phaseToIdx={phaseToIdx}
              activePhaseNums={activePhaseNums}
              heartbeat={heartbeat}
              transitionBurst={transitionBurst}
              getState={getState}
              runState={runState}
              leadingArcAngle={leadingArcAngle}
            />
          </g>
        )}

        <CountRing
          runState={runState}
          completedCount={completedCount}
          total={TOTAL}
          statusLabel={statusLabel}
          statusColor={statusColor}
        />

      </svg>

      {!isThumbnail && (
      <div
        role="toolbar"
        aria-label="Analysis steps"
        className="absolute inset-0 pointer-events-none"
        style={{ zIndex: 10, touchAction: "none" }}
      >
        {Array.from({ length: TOTAL }, (_, i) => {
          const a1 = getPhaseAngle(i, TOTAL);
          const a2 = getPhaseAngle(i + 1, TOTAL);
          const ma = (a1 + a2) / 2;
          const innerR = RING_START_R - 4;
          const outerR = RING_START_R + RING_THICKNESS + 4;
          const toPixel = (r: number, angle: number) => ({
            x: ((CX + r * Math.cos(angle) + viewBoxPadding) / viewBoxSize) * size,
            y: ((CY + r * Math.sin(angle) + viewBoxPadding) / viewBoxSize) * size,
          });
          const p1 = toPixel(innerR, a1);
          const p2 = toPixel(outerR, a1);
          const p3 = toPixel(outerR, a2);
          const p4 = toPixel(innerR, a2);
          const corners = [p1, p2, p3, p4];
          const minX = Math.min(...corners.map(p => p.x));
          const minY = Math.min(...corners.map(p => p.y));
          const maxX = Math.max(...corners.map(p => p.x));
          const maxY = Math.max(...corners.map(p => p.y));
          const bw = maxX - minX || 1;
          const bh = maxY - minY || 1;
          const clipPoints = corners.map(p =>
            `${((p.x - minX) / bw) * 100}% ${((p.y - minY) / bh) * 100}%`
          ).join(", ");
          const midPx = toPixel(RING_START_R + RING_THICKNESS / 2, ma);
          const isFocused = focusedSegment === i;
          const num = activePhaseNums[i] ?? (i + 1);
          const state = getState(num);
          const isActive = state === "processing";
          return (
            <button
              key={`kbd-${i}`}
              ref={(el) => { segmentRefs.current[i] = el; }}
              type="button"
              tabIndex={focusedSegment === i ? 0 : -1}
              aria-label={segmentAriaLabel(i)}
              aria-pressed={isActive}
              data-wheel-segment={i}
              data-testid={`wheel-segment-${i}`}
              className="wheel-segment-focus pointer-events-auto absolute"
              onKeyDown={(e) => handleSegmentKeyDown(e, i)}
              onFocus={() => setFocusedSegment(i)}
              onClick={() => {
                const label = PHASE_LABELS[num] ?? `Phase ${num}`;
                const stateLabel = state === "complete" ? "Complete" : state === "processing" ? "Processing" : state === "retry" ? "Retrying" : state === "hardlock" ? "Blocked" : state === "skipped" ? "Skipped" : "Pending";
                setTooltipInfo({ visible: true, x: midPx.x, y: midPx.y - 20, label: `${getTooltipLabel(num, label)}: ${stateLabel}`, description: isAdmin ? (PHASE_INTERNAL_SUBTEXT[num] ?? `Step ${num} of ${TOTAL}`) : undefined });
                setTimeout(() => setTooltipInfo(prev => ({ ...prev, visible: false })), 3000);
              }}
              style={{
                left: minX,
                top: minY,
                width: bw,
                height: bh,
                clipPath: `polygon(${clipPoints})`,
                cursor: "pointer",
                background: "transparent",
                border: "none",
                padding: 0,
                outline: "none",
                boxShadow: isFocused ? "0 0 0 2px rgba(45,212,216,0.8), 0 0 8px rgba(45,212,216,0.4)" : "none",
              }}
            />
          );
        })}
      </div>
      )}

      <div role="status" aria-live="polite" className="sr-only">
        {`Step ${runState === "running" ? Math.min(completedCount + 1, TOTAL) : completedCount} of ${TOTAL}`}. Status: {statusLabel}.
      </div>

      <CenterCoreHTML
        runState={runState}
        scale={scale}
        sigilPulse={sigilPulse}
        torquePulse={torquePulse}
        heartbeat={heartbeat}
        onCenterClick={onCenterClick}
      />

      {!isThumbnail && displayedPhrase && (
        <div
          data-testid="wheel-status-phrase"
          aria-live="polite"
          style={{
            position: "absolute",
            left: "50%",
            top: `calc(50% + ${(SIGIL_RADIUS + 14) * scale}px)`,
            transform: "translateX(-50%)",
            opacity: phraseOpacity,
            transition: "opacity 0.25s ease-in-out",
            pointerEvents: "none",
            whiteSpace: "nowrap",
            zIndex: 20,
            fontFamily: "'JetBrains Mono', 'Fira Code', 'Courier New', monospace",
            fontSize: `${Math.max(8, 10 * scale)}px`,
            letterSpacing: "0.08em",
            textTransform: "uppercase" as const,
            color: "rgba(45,212,216,0.70)",
            textShadow: "0 0 8px rgba(45,212,216,0.35)",
          }}
        >
          {displayedPhrase}
        </div>
      )}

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
