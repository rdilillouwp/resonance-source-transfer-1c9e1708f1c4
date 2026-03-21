import type { CircularProtocolEngineProps } from "./wheelTypes";
import { CX, CY } from "./wheelConfig";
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

export default function ResonanceWheel({ phaseTimeline, runState, completedCount, size = 480 }: CircularProtocolEngineProps) {
  const scale = size / 480;

  const {
    activePhaseNums, TOTAL, PHASE_LABELS, PHASE_CATEGORIES,
    phaseToIdx, midAngle, categoryRingLayout, outerMostR,
    getState, activePhaseNum, categoryCompletion,
    energyLevel, dataFlowParticles,
  } = useWheelState(phaseTimeline, runState, completedCount);

  const {
    transferParticle, particleProgress, ignitingIdx, handoffBurstIdx,
    cogRotation, torquePulse, activeRadialTicks: activeRadialTicksState,
    retryStutter, hardlockSeize, sigilPulse,
    heartbeat, wheelRotation, wheelGroup1Ref, wheelGroup2Ref,
    validationIntensity, transitionBurst,
  } = useAnimationState(phaseTimeline, runState, completedCount, TOTAL, midAngle, phaseToIdx);

  const { pulseI } = CenterCore({ runState, scale, sigilPulse, torquePulse, heartbeat, energyLevel });

  const statusLabel = runState === "idle" || runState === "error" ? "READY"
    : runState === "running" ? "ANALYZING"
    : runState === "completed" ? "APPROVED" : "NEEDS REVIEW";

  const statusColor = runState === "completed" ? "#00b8d4"
    : runState === "running" ? "#00e5ff"
    : runState === "hardlocked" ? "#8B0000" : "rgba(0,100,120,0.30)";

  const containerClass = runState === "idle" || runState === "error" ? "engine-idle-breathe"
    : runState === "hardlocked" ? "cog-hardlock-glow" : "";

  const wheelRotationDeg = wheelRotation * 180 / Math.PI;

  const viewBoxPadding = Math.max(55, (outerMostR - 240) + 30);
  const viewBoxSize = 480 + viewBoxPadding * 2;

  return (
    <div
      className={`relative flex items-center justify-center select-none ${containerClass}`}
      style={{ width: size, height: size, overflow: "visible" }}
      data-testid="protocol-engine"
    >
      <svg width={size} height={size} viewBox={`${-viewBoxPadding} ${-viewBoxPadding} ${viewBoxSize} ${viewBoxSize}`} xmlns="http://www.w3.org/2000/svg"
        style={{ position: "absolute", inset: 0, overflow: "visible" }}>

        <WheelDefs runState={runState} />

        {/* === ATMOSPHERE === */}
        <AtmosphereLayer runState={runState} outerMostR={outerMostR} />

        {/* === DYNAMIC CATEGORY RINGS === */}
        <OutputRing
          categories={PHASE_CATEGORIES}
          categoryRingLayout={categoryRingLayout}
          categoryCompletion={categoryCompletion}
          cogRotation={cogRotation}
          runState={runState}
          getState={getState}
          phaseLabels={PHASE_LABELS}
          energyLevel={energyLevel}
        />

        {/* === VALIDATION + TRANSITION RINGS === */}
        <AuthorityRing
          runState={runState}
          cogRotation={cogRotation}
          validationIntensity={validationIntensity}
          transitionBurst={transitionBurst}
          retryStutter={retryStutter}
          hardlockSeize={hardlockSeize}
        />

        {/* === DATA FLOW PARTICLES === */}
        <GearRing
          runState={runState}
          cogRotation={cogRotation}
          energyLevel={energyLevel}
          dataFlowParticles={dataFlowParticles}
        />

        {/* === OUTER RING + STATIC TICKS === */}
        <TickRing
          runState={runState}
          activePhaseNum={activePhaseNum}
          activeRadialTicks={activeRadialTicksState}
          midAngle={midAngle}
        />

        {/* === OUTER SMOKE EFFECT === */}
        <OuterSmokeEffect runState={runState} outerMostR={outerMostR} />

        {/* === PHASE CHRONOMETER RING BORDERS (static) === */}
        <ProtocolRingBorders />

        {/* === ROTATING PHASE WHEEL GROUP 1 === */}
        <g ref={wheelGroup1Ref} style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${wheelRotationDeg}deg)`, willChange: "transform" }}>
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
          />
          <ActiveRadialTicks
            activePhaseNum={activePhaseNum}
            activeRadialTicks={activeRadialTicksState}
            midAngle={midAngle}
          />
        </g>

        {/* === PROGRESS ARC === */}
        <ProgressArc completedCount={completedCount} total={TOTAL} runState={runState} />

        {/* === FIXED ARROW INDICATOR === */}
        <FixedArrowIndicator runState={runState} />

        {/* === INNER CORE === */}
        <CenterCoreSVG runState={runState} heartbeat={heartbeat} />

        {/* === OUTWARD PULSE GRADIENT === */}
        <PulseGradient runState={runState} pulseI={pulseI} />

        {/* === ENERGY RING === */}
        <EnergyRing runState={runState} pulseI={pulseI} torquePulse={torquePulse} />

        {/* === ROTATING GROUP 2 === */}
        <g ref={wheelGroup2Ref} style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${wheelRotationDeg}deg)`, willChange: "transform" }}>
          <ProtocolRingOverlay
            activePhaseNum={activePhaseNum}
            midAngle={midAngle}
            phaseTimeline={phaseTimeline}
            phaseToIdx={phaseToIdx}
            activePhaseNums={activePhaseNums}
            transferParticle={transferParticle}
            particleProgress={particleProgress}
            total={TOTAL}
          />
        </g>

        {/* === PHASE COUNTER + STATUS === */}
        <CountRing
          runState={runState}
          completedCount={completedCount}
          total={TOTAL}
          statusLabel={statusLabel}
          statusColor={statusColor}
        />
      </svg>

      {/* === WOLF SIGIL (HTML overlay) === */}
      <CenterCoreHTML
        runState={runState}
        scale={scale}
        sigilPulse={sigilPulse}
        torquePulse={torquePulse}
        heartbeat={heartbeat}
      />
    </div>
  );
}
