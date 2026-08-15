import type { RunState } from "./wheelTypes";
import { CX, CY, PHASE_RING_OUTER_R, FINE_TICK_COUNT } from "./wheelConfig";

interface TickRingProps {
  runState: RunState;
  activePhaseNum: number | null;
  activeRadialTicks: boolean;
  midAngle: (n: number) => number;
  outerMostR: number;
}

export function TickRing({ runState, activePhaseNum, activeRadialTicks, midAngle, outerMostR }: TickRingProps) {
  const bezelR = outerMostR + 6;
  const bezelInnerR = outerMostR + 2;
  return (
    <>
      <circle cx={CX} cy={CY} r={bezelR} fill="none"
        stroke="#8B7355" strokeWidth="0.6" strokeOpacity="0.25" />
      <circle cx={CX} cy={CY} r={bezelInnerR} fill="none"
        stroke="#6B5B45" strokeWidth="0.3" strokeOpacity="0.12" />

      {Array.from({ length: 4 }, (_, i) => {
        const a = (i / 4) * 2 * Math.PI - Math.PI / 2;
        return (
          <line key={`ot${i}`}
            x1={CX + bezelR * Math.cos(a)} y1={CY + bezelR * Math.sin(a)}
            x2={CX + (bezelInnerR) * Math.cos(a)} y2={CY + (bezelInnerR) * Math.sin(a)}
            stroke="#8B7355" strokeWidth={0.6} strokeOpacity={0.3} />
        );
      })}
    </>
  );
}

export function PhaseTickMarks() {
  return (
    <>
      {Array.from({ length: FINE_TICK_COUNT }, (_, i) => {
        const a = (i / FINE_TICK_COUNT) * 2 * Math.PI - Math.PI / 2;
        const major = i % 3 === 0;
        return (
          <line key={`ptk${i}`}
            x1={CX + PHASE_RING_OUTER_R * Math.cos(a)}
            y1={CY + PHASE_RING_OUTER_R * Math.sin(a)}
            x2={CX + (PHASE_RING_OUTER_R - (major ? 6 : 3)) * Math.cos(a)}
            y2={CY + (PHASE_RING_OUTER_R - (major ? 6 : 3)) * Math.sin(a)}
            stroke="#8B7355" strokeWidth={major ? 0.4 : 0.2}
            strokeOpacity={major ? 0.25 : 0.1} />
        );
      })}
    </>
  );
}

export function ActiveRadialTicks({ activePhaseNum, activeRadialTicks, midAngle }: {
  activePhaseNum: number | null; activeRadialTicks: boolean; midAngle: (n: number) => number;
}) {
  if (activePhaseNum === null || !activeRadialTicks) return null;
  const phMidAngle = midAngle(activePhaseNum);
  return (
    <>
      {Array.from({ length: 5 }, (_, i) => {
        const spread = ((i - 2) / 4) * 0.06;
        const a = phMidAngle + spread;
        const r1 = PHASE_RING_OUTER_R + 2;
        const r2 = PHASE_RING_OUTER_R + 8 + i * 2;
        return (
          <line key={`rt${i}`}
            x1={CX + r1 * Math.cos(a)} y1={CY + r1 * Math.sin(a)}
            x2={CX + r2 * Math.cos(a)} y2={CY + r2 * Math.sin(a)}
            stroke="#2DD4D8" strokeOpacity={0.4 - i * 0.06} strokeWidth="0.6"
            className="cog-radial-tick"
            style={{ animationDelay: `${i * 40}ms` }} />
        );
      })}
    </>
  );
}
