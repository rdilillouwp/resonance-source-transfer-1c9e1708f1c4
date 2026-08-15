import type { RunState, DataFlowParticle } from "./wheelTypes";
import { CX, CY, PHASE_RING_OUTER_R, PHASE_RING_INNER_R } from "./wheelConfig";

interface GearRingProps {
  runState: RunState;
  cogRotation: number;
  energyLevel: number;
  dataFlowParticles: DataFlowParticle[];
  periodicPulse?: boolean;
}

export function GearRing({ runState, cogRotation, energyLevel, dataFlowParticles, periodicPulse = false }: GearRingProps) {
  // More particles, always at least a few visible during running
  const baseCount = runState === "running" ? 6 : 3;
  const particleCount = Math.floor(baseCount + energyLevel * 14);

  if (runState !== "running" || energyLevel < 0) return null;

  // Two layers: outer ring particles (clockwise answer path) and inner ring particles
  const outerParticles = dataFlowParticles.slice(0, Math.ceil(particleCount * 0.65));
  const innerParticles = dataFlowParticles.slice(Math.ceil(particleCount * 0.65), particleCount);

  const speedScale = 0.5 + energyLevel * 0.8;
  const baseFillOp = 0.28 + energyLevel * 0.35 + (periodicPulse ? 0.18 : 0);

  return (
    <g>
      {/* Outer ring particles — clockwise, answer-building path */}
      {outerParticles.map((p, i) => {
        const driftAngle = p.baseAngle + cogRotation * p.speed * 50 * speedScale;
        const a = (driftAngle - 90) * Math.PI / 180;
        const r = PHASE_RING_OUTER_R - 3 - (i % 3) * 4;
        const px = CX + r * Math.cos(a);
        const py = CY + r * Math.sin(a);
        const size = p.size * (periodicPulse ? 1.4 : 1.0);
        return (
          <circle key={`dfp-out-${i}`} cx={px} cy={py} r={size}
            fill="#2DD4D8" fillOpacity={baseFillOp}
            style={{ filter: `drop-shadow(0 0 ${periodicPulse ? 4 : 2}px rgba(45,212,216,0.85))` }} />
        );
      })}

      {/* Inner ring particles — slightly faster, closer to the core */}
      {innerParticles.map((p, i) => {
        const driftAngle = p.baseAngle + cogRotation * p.speed * 65 * speedScale;
        const a = (driftAngle - 90) * Math.PI / 180;
        const r = PHASE_RING_INNER_R + 3 + (i % 3) * 3;
        const px = CX + r * Math.cos(a);
        const py = CY + r * Math.sin(a);
        return (
          <circle key={`dfp-in-${i}`} cx={px} cy={py} r={p.size * 0.75}
            fill="#2DD4D8" fillOpacity={(baseFillOp - 0.08)}
            style={{ filter: "drop-shadow(0 0 2px rgba(45,212,216,0.6))" }} />
        );
      })}
    </g>
  );
}
