import type { RunState, PhaseState } from "./wheelTypes";
import { CX, CY, PHASE_RING_OUTER_R, PHASE_RING_INNER_R, INNER_CORE_R, SIGIL_RADIUS, isAnswerCriticalPhase } from "./wheelConfig";
import { getPhaseAngle } from "./wheelMath";

const ARC_COLOR_ANSWER = "#2DD4D8";
const ARC_COLOR_CERT = "#cfa45c";
const ARC_GLOW_ANSWER_RGB = "0,229,255";
const ARC_GLOW_CERT_RGB = "207,164,92";

function arcColorForPhase(phaseNum: number): string {
  return isAnswerCriticalPhase(phaseNum) ? ARC_COLOR_ANSWER : ARC_COLOR_CERT;
}

function arcGlowRgbForPhase(phaseNum: number): string {
  return isAnswerCriticalPhase(phaseNum) ? ARC_GLOW_ANSWER_RGB : ARC_GLOW_CERT_RGB;
}

import { DiamondIndicator } from "./DiamondIndicator";

function svgArc(r: number, startA: number, endA: number): string {
  const x1 = CX + r * Math.cos(startA);
  const y1 = CY + r * Math.sin(startA);
  const x2 = CX + r * Math.cos(endA);
  const y2 = CY + r * Math.sin(endA);
  const span = ((endA - startA) + 2 * Math.PI) % (2 * Math.PI);
  const large = span > Math.PI ? 1 : 0;
  return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
}

export function ProtocolRingBorders() {
  return (
    <>
      <circle cx={CX} cy={CY} r={PHASE_RING_OUTER_R} fill="none"
        stroke="#8B7355" strokeWidth="0.8" strokeOpacity="0.35" />
      <circle cx={CX} cy={CY} r={PHASE_RING_INNER_R} fill="none"
        stroke="#8B7355" strokeWidth="0.6" strokeOpacity="0.25" />
      <circle cx={CX} cy={CY} r={PHASE_RING_OUTER_R - 0.5} fill="#0e0e0e" stroke="none" />
      <circle cx={CX} cy={CY} r={PHASE_RING_INNER_R + 0.5} fill="#0a0a0a" stroke="none" />
    </>
  );
}

interface ProtocolRingSegmentsProps {
  runState: RunState;
  total: number;
  activePhaseNums: number[];
  getState: (n: number) => PhaseState;
  ignitingIdx: number | null;
  handoffBurstIdx: number | null;
  wheelRotation: number;
  hardlockSeize: boolean;
  energyLevel: number;
  heartbeat?: number;
  periodicPulse?: boolean;
}

export function ProtocolRingSegments({
  runState, total, activePhaseNums, getState,
  ignitingIdx, handoffBurstIdx, wheelRotation,
  hardlockSeize, energyLevel, heartbeat = 0, periodicPulse = false,
}: ProtocolRingSegmentsProps) {
  // Stronger heartbeat pulse — more visible breathing on the active segment
  const pulseFactor = 0.65 + Math.sin(heartbeat * 2 * Math.PI) * 0.35;
  // During a periodic validation sweep, boost glow across segments
  const pulseBoost = periodicPulse ? 0.15 : 0;

  // All segments use the full ring band — single unified ring
  const oR = PHASE_RING_OUTER_R - 1;
  const iR = PHASE_RING_INNER_R + 1;
  const arcMidR = (oR + iR) / 2;

  return (
    <>
      {Array.from({ length: total }, (_, i) => {
        const a1 = getPhaseAngle(i, total);
        const a2 = getPhaseAngle(i + 1, total);
        const midA = (a1 + a2) / 2;
        const num = activePhaseNums[i] ?? (i + 1);
        const state = getState(num);
        const isActive = state === "processing" || state === "retry";
        const isRetry = state === "retry";
        const isComplete = state === "complete";
        const isError = state === "hardlock";
        const isIgniting = ignitingIdx === i;
        const isHandoffBurst = handoffBurstIdx === i;

        const handNearThisPhase = (() => {
          let rotatedMid = ((midA + wheelRotation + Math.PI / 2) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
          let diff = rotatedMid;
          if (diff > Math.PI) diff = 2 * Math.PI - diff;
          return diff < (Math.PI / total) * 1.2;
        })();

        const gap = 0.005;
        const sa1 = a1 + gap, sa2 = a2 - gap;

        const segPath = `M ${CX + oR * Math.cos(sa1)} ${CY + oR * Math.sin(sa1)} A ${oR} ${oR} 0 0 1 ${CX + oR * Math.cos(sa2)} ${CY + oR * Math.sin(sa2)} L ${CX + iR * Math.cos(sa2)} ${CY + iR * Math.sin(sa2)} A ${iR} ${iR} 0 0 0 ${CX + iR * Math.cos(sa1)} ${CY + iR * Math.sin(sa1)} Z`;

        const indR = arcMidR - 4;
        const ix = CX + indR * Math.cos(midA), iy = CY + indR * Math.sin(midA);

        let segColor = "transparent", segOp = 0;
        // Active: stronger fill, pronounced heartbeat pulse
        if (isActive) { segColor = "#2DD4D8"; segOp = 0.32 + 0.22 * pulseFactor + pulseBoost; }
        if (isRetry) { segColor = "#F97316"; segOp = 0.25 * pulseFactor + pulseBoost; }
        // Completed: clearly settled but not dead
        if (isComplete) { segColor = "#00b8d4"; segOp = 0.16 + pulseBoost * 0.5; }
        if (isError) { segColor = "#8B0000"; segOp = 0.20; }
        if (isIgniting) { segColor = "#2DD4D8"; segOp = 0.45 * pulseFactor; }
        if (handNearThisPhase && runState === "running" && !isActive && !isComplete && !isError) {
          segColor = "#2DD4D8"; segOp = 0.07 + pulseBoost * 0.5;
        }

        return (
          <g key={`ph${num}`}>
            {segOp > 0 && (
              <path d={segPath} fill={segColor} fillOpacity={segOp}
                style={(isActive || isIgniting)
                  ? { filter: `drop-shadow(0 0 ${isActive ? 7 + pulseFactor * 5 : 4}px rgba(45,212,216,${0.6 + pulseFactor * 0.3}))` }
                  : isError
                  ? { filter: "drop-shadow(0 0 5px rgba(139,0,0,0.6))" }
                  : undefined}
                className={isActive ? "cog-active-segment" : ""} />
            )}

            {isComplete && (
              <path d={segPath} fill="url(#sealedHatch)" className="cog-sealed-segment" />
            )}

            {isActive && (
              <>
                {/* Outer arc surge — wider and brighter with stronger heartbeat */}
                <path
                  d={`M ${CX + oR * Math.cos(sa1)} ${CY + oR * Math.sin(sa1)} A ${oR} ${oR} 0 0 1 ${CX + oR * Math.cos(sa2)} ${CY + oR * Math.sin(sa2)}`}
                  fill="none" stroke="#2DD4D8"
                  strokeWidth={2.5 + pulseFactor * 1.5}
                  strokeOpacity={0.65 + pulseFactor * 0.30}
                  style={{ filter: `drop-shadow(0 0 ${6 + pulseFactor * 6}px rgba(45,212,216,${0.6 + pulseFactor * 0.4}))` }}
                  className="cog-active-arc" />
                {/* Inner arc — visible echo */}
                <path
                  d={`M ${CX + iR * Math.cos(sa1)} ${CY + iR * Math.sin(sa1)} A ${iR} ${iR} 0 0 1 ${CX + iR * Math.cos(sa2)} ${CY + iR * Math.sin(sa2)}`}
                  fill="none" stroke="#2DD4D8" strokeWidth="2" strokeOpacity={0.12 + pulseFactor * 0.12}
                  style={{ filter: "drop-shadow(0 0 3px rgba(45,212,216,0.5))" }} className="cog-active-arc-inner" />
                {/* Mid-band fill glow line */}
                <path
                  d={`M ${CX + arcMidR * Math.cos(sa1)} ${CY + arcMidR * Math.sin(sa1)} A ${arcMidR} ${arcMidR} 0 0 1 ${CX + arcMidR * Math.cos(sa2)} ${CY + arcMidR * Math.sin(sa2)}`}
                  fill="none" stroke="#2DD4D8"
                  strokeWidth={3 + pulseFactor * 2}
                  strokeOpacity={0.18 + pulseFactor * 0.22}
                  style={{ filter: `drop-shadow(0 0 8px rgba(45,212,216,0.7))` }} />
              </>
            )}

            {isError && hardlockSeize && (
              <>
                <path
                  d={`M ${CX + oR * Math.cos(sa1)} ${CY + oR * Math.sin(sa1)} A ${oR} ${oR} 0 0 1 ${CX + oR * Math.cos(sa2)} ${CY + oR * Math.sin(sa2)}`}
                  fill="none" stroke="#8B0000" strokeWidth="3" strokeOpacity="0.6"
                  style={{ filter: "drop-shadow(0 0 8px rgba(139,0,0,0.8))" }}
                  className={hardlockSeize ? "engine-desync-flicker" : ""} />
                <line
                  x1={CX + oR * Math.cos(midA - 0.04)} y1={CY + oR * Math.sin(midA - 0.04)}
                  x2={CX + iR * Math.cos(midA + 0.02)} y2={CY + iR * Math.sin(midA + 0.02)}
                  stroke="#FF2020" strokeWidth="0.8"
                  className="cog-fracture-line" />
                <line
                  x1={CX + (arcMidR + 8) * Math.cos(midA + 0.03)} y1={CY + (arcMidR + 8) * Math.sin(midA + 0.03)}
                  x2={CX + (arcMidR - 12) * Math.cos(midA - 0.01)} y2={CY + (arcMidR - 12) * Math.sin(midA - 0.01)}
                  stroke="#FF2020" strokeWidth="0.5" strokeOpacity="0.4"
                  className="cog-fracture-line" style={{ animationDelay: "0.15s" }} />
              </>
            )}

            {isHandoffBurst && (
              <circle cx={CX + arcMidR * Math.cos(midA)} cy={CY + arcMidR * Math.sin(midA)}
                r="4" fill="none" stroke="#2DD4D8"
                className="cog-handoff-ripple" />
            )}

            {isComplete && (
              <DiamondIndicator cx={ix} cy={iy} size={3.5}
                fill="#00b8d4" fillOpacity={0.65}
                stroke="#2DD4D8" strokeOpacity="0.3" strokeWidth="0.5" />
            )}
            {isActive && (
              <>
                <DiamondIndicator cx={ix} cy={iy} size={6.5}
                  fill="#2DD4D8" fillOpacity={0.85 + pulseFactor * 0.12}
                  filter={`drop-shadow(0 0 ${8 + pulseFactor * 4}px rgba(45,212,216,0.95))`} className="cog-active-indicator" />
                <DiamondIndicator cx={ix} cy={iy} size={2.8}
                  fill="#fff" fillOpacity={0.98} />
              </>
            )}
            {isError && (
              <DiamondIndicator cx={ix} cy={iy} size={5}
                fill="#8B0000" fillOpacity={0.8}
                filter="drop-shadow(0 0 8px rgba(139,0,0,0.9))" />
            )}
            {isIgniting && (
              <DiamondIndicator cx={ix} cy={iy} size={10}
                fill="#2DD4D8" fillOpacity={0.55}
                filter="drop-shadow(0 0 8px rgba(45,212,216,0.95))" className="cog-ignite-flash" />
            )}

            {(() => {
              const labelR = arcMidR;
              const lx = CX + labelR * Math.cos(midA);
              const ly = CY + labelR * Math.sin(midA);
              const counterRotDeg = (-wheelRotation * 180) / Math.PI;
              const labelColor = isActive ? "#2DD4D8" : isComplete ? "#e0f7fa" : isError ? "#8B0000" : "#8B7355";
              const labelOpacity = isActive ? 0.92 : isComplete ? 0.95 : isError ? 0.7 : 0.25;
              return (
                <text
                  x={lx} y={ly}
                  textAnchor="middle" dominantBaseline="central"
                  fontSize="10" fontFamily="'Orbitron', monospace" fontWeight="600"
                  fill={labelColor} fillOpacity={labelOpacity}
                  transform={`rotate(${counterRotDeg}, ${lx}, ${ly})`}
                  style={{ pointerEvents: "none" }}
                >
                  {num}
                </text>
              );
            })()}
          </g>
        );
      })}
    </>
  );
}

export function ProtocolRingOverlay({
  activePhaseNum, midAngle, phaseTimeline, phaseToIdx, activePhaseNums,
  heartbeat = 0, transitionBurst = false, getState, runState, leadingArcAngle,
}: {
  activePhaseNum: number | null;
  midAngle: (n: number) => number;
  phaseTimeline: { phaseNumber: number; state: string }[];
  phaseToIdx: Record<number, number>;
  activePhaseNums: number[];
  heartbeat?: number;
  transitionBurst?: boolean;
  getState?: (n: number) => PhaseState;
  runState?: RunState;
  leadingArcAngle?: number | null;
}) {
  const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
  const total = activePhaseNums.length || 1;

  const arcR = PHASE_RING_INNER_R + 8;

  const pulseFactor = 0.65 + Math.sin(heartbeat * 2 * Math.PI) * 0.35;
  const burstBoost = transitionBurst ? 0.35 : 0;

  const leadingArcEl = (() => {
    if (!getState || !runState || (runState !== "running" && runState !== "completed" && runState !== "completed_with_errors")) return null;

    let leadingIdx = -1;
    for (let i = 0; i < activePhaseNums.length; i++) {
      const st = getState(activePhaseNums[i]);
      if (st === "complete" || st === "processing" || st === "retry") {
        leadingIdx = i;
      } else {
        break;
      }
    }
    if (leadingIdx < 0) return null;

    const lastNum = activePhaseNums[leadingIdx];
    const lastState = getState(lastNum);

    const trailOp = runState === "running"
      ? 0.10 + burstBoost * 0.06
      : 0.07;
    const edgeOp = runState === "running"
      ? 0.50 + pulseFactor * 0.28 + burstBoost
      : 0.30;
    const glowSize = 3 + pulseFactor * 3 + (transitionBurst ? 4 : 0);

    // Discrete (snapped) end angle for the leading sweep; an externally
    // supplied `leadingArcAngle` may override this to smoothly interpolate
    // between phases.
    const discreteEndA = lastState === "complete"
      ? getPhaseAngle(leadingIdx + 1, total)
      : midAngle(lastNum);
    const lastSegEnd = leadingArcAngle != null ? leadingArcAngle : discreteEndA;

    // Build per-phase trail segments so the trail colour shifts based on
    // whether each swept phase is answer-critical or certification.
    const trailSegments: { path: string; color: string; key: string }[] = [];
    for (let i = 0; i <= leadingIdx; i++) {
      const num = activePhaseNums[i];
      const segStart = getPhaseAngle(i, total);
      const isLast = i === leadingIdx;
      const segEnd = isLast ? lastSegEnd : getPhaseAngle(i + 1, total);
      const span = ((segEnd - segStart) + 2 * Math.PI) % (2 * Math.PI);
      if (span < 0.001) continue;
      trailSegments.push({
        path: svgArc(arcR, segStart, segEnd),
        color: arcColorForPhase(num),
        key: `arc-trail-${num}`,
      });
    }

    // Leading edge inherits the hue of the current leading phase.
    const edgeColor = arcColorForPhase(lastNum);
    const edgeGlowRgb = arcGlowRgbForPhase(lastNum);

    const startA = getPhaseAngle(0, total);
    const endA = lastSegEnd;
    const arcSpan = ((endA - startA) + 2 * Math.PI) % (2 * Math.PI);
    const isFullCircle = arcSpan < 0.02;

    const edgeEndA = isFullCircle ? startA + 2 * Math.PI : endA;
    const edgeSpan = isFullCircle ? 0.30 : Math.min(0.30, arcSpan * 0.18);
    const edgeStartA = edgeEndA - edgeSpan;
    const edgePath = svgArc(arcR, edgeStartA, edgeEndA);

    return (
      <>
        {trailSegments.map(seg => (
          <path
            key={seg.key}
            d={seg.path}
            fill="none"
            stroke={seg.color}
            strokeOpacity={trailOp}
            strokeWidth="2"
            strokeLinecap="butt" />
        ))}
        <path
          d={edgePath}
          fill="none"
          stroke={edgeColor}
          strokeOpacity={edgeOp}
          strokeWidth={3 + pulseFactor * 1.5}
          strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 ${glowSize}px rgba(${edgeGlowRgb},${0.75 + burstBoost}))` }} />
      </>
    );
  })();

  return (
    <>
      {leadingArcEl}

      {activePhaseNum !== null && (() => {
        const ma = midAngle(activePhaseNum);
        return (
          <line
            x1={CX + PHASE_RING_INNER_R * Math.cos(ma)} y1={CY + PHASE_RING_INNER_R * Math.sin(ma)}
            x2={CX + INNER_CORE_R * Math.cos(ma)} y2={CY + INNER_CORE_R * Math.sin(ma)}
            stroke="#2DD4D8" strokeOpacity="0.25" strokeWidth="0.8"
            strokeDasharray="2 3" className="cog-active-link" />
        );
      })()}

      {phaseTimeline.filter(p => p.state === "complete").map(p => {
        const curIdx = phaseToIdx[p.phaseNumber];
        if (curIdx == null || curIdx >= activePhaseNums.length - 1) return null;
        const nextNum = activePhaseNums[curIdx + 1];
        if (!phaseTimeline.find(e => e.phaseNumber === nextNum)) return null;
        const a1 = midAngle(p.phaseNumber);
        const a2 = midAngle(nextNum);
        return (
          <path key={`ca${p.phaseNumber}`}
            d={`M ${CX + midR * Math.cos(a1)} ${CY + midR * Math.sin(a1)} A ${midR} ${midR} 0 0 1 ${CX + midR * Math.cos(a2)} ${CY + midR * Math.sin(a2)}`}
            fill="none" stroke="#00b8d4" strokeOpacity="0.25" strokeWidth="1.2" />
        );
      })}
    </>
  );
}

export function ProgressArc({ completedCount, total, runState, synthesizing }: { completedCount: number; total: number; runState: RunState; synthesizing?: boolean }) {
  if (completedCount <= 0) return null;
  const r = PHASE_RING_OUTER_R + 3;
  const startA = -Math.PI / 2;
  const progressFraction = runState === "running"
    ? Math.min((completedCount + 0.5) / Math.max(total, 1), 1)
    : Math.min(completedCount / Math.max(total, 1), 1);
  const endA = startA + progressFraction * 2 * Math.PI;
  const large = progressFraction > 0.5 ? 1 : 0;
  const isHardlockedState = runState === "hardlocked" || runState === "hardlocked_reviewable";
  const isCompletedState = runState === "completed" || runState === "completed_with_errors";
  const strokeColor = synthesizing ? "#cfa45c"
    : isCompletedState ? "#00b8d4"
    : isHardlockedState ? "#8B0000"
    : runState === "failed" || runState === "knowledge_gap" ? "#dc2626"
    : "#2DD4D8";
  const strokeOp = synthesizing ? 0.90
    : isCompletedState ? 0.70
    : isHardlockedState ? 0.65
    : runState === "failed" || runState === "knowledge_gap" ? 0.55
    : 0.60;
  const strokeW = synthesizing ? 4 : isCompletedState ? 3.5 : 3;
  const filterVal = synthesizing
    ? "drop-shadow(0 0 6px rgba(207,164,92,0.95))"
    : isCompletedState
    ? "drop-shadow(0 0 4px rgba(0,184,212,0.85))"
    : isHardlockedState
    ? "drop-shadow(0 0 5px rgba(139,0,0,0.9))"
    : "drop-shadow(0 0 5px rgba(45,212,216,0.90))";
  return (
    <path
      d={`M ${CX + r * Math.cos(startA)} ${CY + r * Math.sin(startA)} A ${r} ${r} 0 ${large} 1 ${CX + r * Math.cos(endA)} ${CY + r * Math.sin(endA)}`}
      fill="none"
      stroke={strokeColor}
      strokeOpacity={strokeOp}
      strokeWidth={strokeW}
      strokeLinecap="round"
      style={{ filter: filterVal }} />
  );
}

export function FixedArrowIndicator({ runState }: { runState: RunState }) {
  const fixedArrowAngle = -Math.PI / 2;
  const handTipR = PHASE_RING_OUTER_R - 8;
  const handBaseR = SIGIL_RADIUS + 12;
  const handTipX = CX + handTipR * Math.cos(fixedArrowAngle);
  const handTipY = CY + handTipR * Math.sin(fixedArrowAngle);
  const handBaseX = CX + handBaseR * Math.cos(fixedArrowAngle);
  const handBaseY = CY + handBaseR * Math.sin(fixedArrowAngle);

  const arrowSize = 6;
  const arrowPerp = fixedArrowAngle + Math.PI / 2;
  const arrowBack = fixedArrowAngle + Math.PI;
  const arrowLeftX = handTipX + arrowSize * 0.5 * Math.cos(arrowPerp) + arrowSize * Math.cos(arrowBack);
  const arrowLeftY = handTipY + arrowSize * 0.5 * Math.sin(arrowPerp) + arrowSize * Math.sin(arrowBack);
  const arrowRightX = handTipX - arrowSize * 0.5 * Math.cos(arrowPerp) + arrowSize * Math.cos(arrowBack);
  const arrowRightY = handTipY - arrowSize * 0.5 * Math.sin(arrowPerp) + arrowSize * Math.sin(arrowBack);

  return (
    <g style={{ filter: "drop-shadow(0 0 3px rgba(45,212,216,0.6))" }}>
      <line x1={handBaseX} y1={handBaseY} x2={handTipX} y2={handTipY}
        stroke={runState === "running" ? "#2DD4D8" : runState === "completed" ? "#00b8d4" : "#8B7355"}
        strokeWidth="1.5"
        strokeOpacity={runState === "running" ? 0.75 : runState === "completed" ? 0.5 : 0.2}
        strokeLinecap="round" />
      <polygon
        points={`${handTipX},${handTipY} ${arrowLeftX},${arrowLeftY} ${arrowRightX},${arrowRightY}`}
        fill={runState === "running" ? "#2DD4D8" : runState === "completed" ? "#00b8d4" : "#8B7355"}
        fillOpacity={runState === "running" ? 0.9 : runState === "completed" ? 0.5 : 0.2} />
      <circle cx={CX} cy={CY} r={handBaseR - 4}
        fill="none"
        stroke={runState === "running" ? "#2DD4D8" : "#8B7355"}
        strokeWidth="0.8"
        strokeOpacity={runState === "running" ? 0.3 : 0.12} />
    </g>
  );
}
