import type { RunState, DataFlowParticle } from "./wheelTypes";
import { CX, CY, PHASE_RING_OUTER_R } from "./wheelConfig";

interface GearRingProps {
  runState: RunState;
  cogRotation: number;
  energyLevel: number;
  dataFlowParticles: DataFlowParticle[];
}

export function GearRing({ runState, cogRotation, energyLevel, dataFlowParticles }: GearRingProps) {
  const particleCount = Math.floor(3 + energyLevel * 9);

  if (runState !== "running" || energyLevel < 0) return null;

  return (
    <g>
      {dataFlowParticles.slice(0, particleCount).map((p, i) => {
        const speedScale = 0.3 + energyLevel * 0.7;
        const driftAngle = p.baseAngle + cogRotation * p.speed * 50 * speedScale;
        const a = (driftAngle - 90) * Math.PI / 180;
        const px = CX + p.radius * Math.cos(a);
        const py = CY + p.radius * Math.sin(a);
        return (
          <circle key={`dfp-${i}`} cx={px} cy={py} r={p.size}
            fill="#00e5ff" fillOpacity={0.15 + energyLevel * 0.25}
            style={{ filter: "drop-shadow(0 0 2px rgba(0,229,255,0.7))" }} />
        );
      })}
    </g>
  );
}
