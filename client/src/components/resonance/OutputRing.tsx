import type { RunState, PhaseState, CategoryDef, CategoryCompletion, CategoryRingLayout } from "./wheelTypes";
import { CX, CY, CATEGORY_RING_COLORS, VALIDATION_RING_COLOR, DEFAULT_PHASE_LABELS } from "./wheelConfig";

import { DiamondIndicator } from "./DiamondIndicator";

interface OutputRingProps {
  categories: CategoryDef[];
  categoryRingLayout: CategoryRingLayout[];
  categoryCompletion: CategoryCompletion[];
  cogRotation: number;
  runState: RunState;
  getState: (n: number) => PhaseState;
  phaseLabels: Record<number, string>;
  energyLevel: number;
}

export function OutputRing({
  categories, categoryRingLayout, categoryCompletion,
  cogRotation, runState, getState, phaseLabels, energyLevel,
}: OutputRingProps) {
  return (
    <>
      {(() => {
        const maxPhases = Math.max(...categories.map(c => c.phases.length), 1);
        const uniformSlots = maxPhases;
        const uniformAngle = (2 * Math.PI) / uniformSlots;

        return categories.map((cat, catIdx) => {
        if (catIdx >= categoryRingLayout.length) return null;
        const ring = categoryRingLayout[catIdx];
        const catColor = CATEGORY_RING_COLORS[catIdx % CATEGORY_RING_COLORS.length];
        const cc = categoryCompletion[catIdx];
        const phases = cat.phases;
        const segGap = 0.04;
        const ringSpeed = 0.12 + catIdx * 0.03;
        const ringRotationDeg = cogRotation * ringSpeed;

        return (
          <g key={`catring-${catIdx}`} style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${ringRotationDeg}deg)` }}>
            <circle cx={CX} cy={CY} r={ring.outerR}
              fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={0.5} />
            <circle cx={CX} cy={CY} r={ring.innerR}
              fill="none" stroke="rgba(0,0,0,0.4)" strokeWidth={0.5} />
            <circle cx={CX} cy={CY} r={ring.midR}
              fill="none" stroke={catColor.color}
              strokeWidth={ring.outerR - ring.innerR}
              strokeOpacity={0.03} />

            {Array.from({ length: uniformSlots }, (_, slotIdx) => {
              const sa1 = -Math.PI / 2 + slotIdx * uniformAngle + segGap;
              const sa2 = -Math.PI / 2 + (slotIdx + 1) * uniformAngle - segGap;
              const pi = slotIdx < phases.length ? slotIdx : -1;
              const phaseNum = pi >= 0 ? phases[pi] : null;
              const arcSpan = sa2 - sa1;
              const largeArc = arcSpan > Math.PI ? 1 : 0;
              const oR = ring.outerR - 1;
              const iR = ring.innerR + 1;
              const segPath = `M ${CX + oR * Math.cos(sa1)} ${CY + oR * Math.sin(sa1)} A ${oR} ${oR} 0 ${largeArc} 1 ${CX + oR * Math.cos(sa2)} ${CY + oR * Math.sin(sa2)} L ${CX + iR * Math.cos(sa2)} ${CY + iR * Math.sin(sa2)} A ${iR} ${iR} 0 ${largeArc} 0 ${CX + iR * Math.cos(sa1)} ${CY + iR * Math.sin(sa1)} Z`;

              if (phaseNum === null) {
                return (
                  <g key={`catseg-${catIdx}-empty-${slotIdx}`}>
                    <path d={segPath}
                      fill={catColor.color} fillOpacity={0.02}
                      stroke="rgba(255,255,255,0.03)" strokeWidth={0.3} />
                  </g>
                );
              }

              const state = getState(phaseNum);
              const isComplete = state === "complete";
              const isProcessing = state === "processing" || state === "retry";
              const isRetry = state === "retry";
              const isError = state === "hardlock";

              let fillColor = catColor.color;
              let fillOp = 0.08;
              if (isComplete) { fillOp = 0.55 + energyLevel * 0.2; }
              else if (isProcessing) { fillOp = 0.4 + energyLevel * 0.15; }
              else if (isRetry) { fillColor = VALIDATION_RING_COLOR.color; fillOp = 0.4; }
              else if (isError) { fillColor = "#8B0000"; fillOp = 0.45; }

              const midA = (sa1 + sa2) / 2;
              const phaseName = phaseLabels[phaseNum] ?? `P${phaseNum}`;
              const arcR = ring.midR;
              const arcLength = arcSpan * arcR;
              const ringThickness = ring.outerR - ring.innerR;
              const maxByArc = arcLength / (phaseName.length * 0.52);
              const maxByHeight = ringThickness * 0.80;
              const fontSize = Math.max(6.5, Math.min(maxByArc, maxByHeight, 18));

              const catArcId = `catArc-${catIdx}-${slotIdx}`;
              const ringRotationRad = ringRotationDeg * Math.PI / 180;
              const visualCatMidA = midA + ringRotationRad;
              const needsFlip = Math.sin(visualCatMidA) > 0;
              const catArcPath = needsFlip
                ? `M ${CX + arcR * Math.cos(sa2)} ${CY + arcR * Math.sin(sa2)} A ${arcR} ${arcR} 0 0 0 ${CX + arcR * Math.cos(sa1)} ${CY + arcR * Math.sin(sa1)}`
                : `M ${CX + arcR * Math.cos(sa1)} ${CY + arcR * Math.sin(sa1)} A ${arcR} ${arcR} 0 0 1 ${CX + arcR * Math.cos(sa2)} ${CY + arcR * Math.sin(sa2)}`;

              return (
                <g key={`catseg-${catIdx}-${slotIdx}`}>
                  <defs>
                    <path id={catArcId} d={catArcPath} fill="none" />
                  </defs>
                  <path d={segPath}
                    fill={fillColor} fillOpacity={fillOp}
                    stroke={isProcessing ? catColor.color : "rgba(255,255,255,0.06)"}
                    strokeWidth={isProcessing ? 1.5 : 0.3}
                    strokeOpacity={isProcessing ? 0.8 : 1}
                    className={isProcessing ? "cog-active-segment" : isComplete ? "analysis-ring-locked" : ""}
                    style={isProcessing ? { filter: `drop-shadow(0 0 6px ${catColor.glow})` } : isError ? { filter: "drop-shadow(0 0 4px rgba(139,0,0,0.4))" } : undefined} />

                  {isComplete && (
                    <path d={segPath} fill="url(#sealedHatch)" fillOpacity={0.3} />
                  )}

                  <text
                    fontSize={fontSize}
                    fontFamily="'JetBrains Mono', monospace"
                    fontWeight={isProcessing ? "700" : isComplete ? "600" : "500"}
                    fill={isProcessing ? "#fff" : isComplete ? catColor.color : isError ? "#CC2020" : catColor.color}
                    fillOpacity={isProcessing ? 0.95 : isComplete ? 0.90 : 0.72}
                    letterSpacing="0.5"
                    style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,0.75)", strokeWidth: 2 }}>
                    <textPath href={`#${catArcId}`} startOffset="50%" textAnchor="middle" dominantBaseline="central">
                      {phaseName}
                    </textPath>
                  </text>

                  {isComplete && (
                    <DiamondIndicator
                      cx={CX + (ring.innerR + 4) * Math.cos(midA)}
                      cy={CY + (ring.innerR + 4) * Math.sin(midA)}
                      size={2.5} fill={catColor.color} fillOpacity={0.5}
                      stroke={catColor.color} strokeOpacity="0.3" strokeWidth="0.3" />
                  )}

                  {isProcessing && (
                    <DiamondIndicator
                      cx={CX + (ring.innerR + 4) * Math.cos(midA)}
                      cy={CY + (ring.innerR + 4) * Math.sin(midA)}
                      size={3.5} fill="#00e5ff" fillOpacity={0.85}
                      filter="url(#amberGlow)" className="cog-active-indicator" />
                  )}

                  {isError && (
                    <DiamondIndicator
                      cx={CX + (ring.innerR + 4) * Math.cos(midA)}
                      cy={CY + (ring.innerR + 4) * Math.sin(midA)}
                      size={3} fill="#8B0000" fillOpacity={0.7}
                      filter="url(#intenseCrimson)" />
                  )}
                </g>
              );
            })}

            {(() => {
              const totalCats = categories.length || 1;
              const labelAngle = -Math.PI / 2 + catIdx * (2 * Math.PI / totalCats);
              const labelDist = ring.outerR + 5;
              const lx = CX + labelDist * Math.cos(labelAngle);
              const ly = CY + labelDist * Math.sin(labelAngle);
              const isActive = cc?.active && runState === "running";
              return (
                <g style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${-ringRotationDeg}deg)` }}>
                  <text x={lx} y={ly}
                    textAnchor="middle" dominantBaseline="middle"
                    fontSize="5.5" fontFamily="'Orbitron', monospace"
                    fontWeight="700"
                    fill={isActive ? catColor.color : cc?.ratio >= 1 ? catColor.color : "#8a9aaa"}
                    fillOpacity={isActive ? 0.95 : cc?.ratio >= 1 ? 0.80 : 0.55}
                    letterSpacing="1.2"
                    filter={isActive ? "url(#subtleGlow)" : undefined}
                    style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,0.85)", strokeWidth: 2.5 }}
                    data-testid={`category-ring-label-${cat.name.toLowerCase()}`}>
                    {cat.name} {cc ? `${cc.done}/${cc.total}` : ""}
                  </text>
                </g>
              );
            })()}

            {cc && cc.done > 0 && (() => {
              const arcR = ring.outerR + 1;
              const startA = -Math.PI / 2;
              const endA = startA + cc.ratio * 2 * Math.PI;
              const large = cc.ratio > 0.5 ? 1 : 0;
              return (
                <path
                  d={`M ${CX + arcR * Math.cos(startA)} ${CY + arcR * Math.sin(startA)} A ${arcR} ${arcR} 0 ${large} 1 ${CX + arcR * Math.cos(endA)} ${CY + arcR * Math.sin(endA)}`}
                  fill="none" stroke={catColor.color}
                  strokeOpacity={cc.ratio >= 1 ? 0.6 : 0.35}
                  strokeWidth="1.5" strokeLinecap="round"
                  filter="url(#subtleGlow)" />
              );
            })()}
          </g>
        );
      });
      })()}
    </>
  );
}
