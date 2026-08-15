import type { RunState } from "./wheelTypes";
import { CX, CY, OUTER_RING_R, PHASE_RING_OUTER_R, VALIDATION_RING_COLOR } from "./wheelConfig";

interface AuthorityRingProps {
  runState: RunState;
  cogRotation: number;
  validationIntensity: number;
  transitionBurst: boolean;
  retryStutter: boolean;
  hardlockSeize: boolean;
  periodicPulse?: boolean;
}

export function AuthorityRing({
  runState, cogRotation, validationIntensity,
  transitionBurst, retryStutter, hardlockSeize, periodicPulse = false,
}: AuthorityRingProps) {
  const isRunning = runState === "running";

  // Effective intensity: baseline when running, boosted during periodic pulses, maxed during retries
  const effectiveIntensity = periodicPulse
    ? Math.min(1, validationIntensity + 0.45)
    : validationIntensity;

  return (
    <>
      {(effectiveIntensity > 0 || isRunning) && (() => {
        const valR = PHASE_RING_OUTER_R + 1;
        const segments = 24;
        const segAngle = (2 * Math.PI) / segments;
        // Counter-rotate: more noticeable speed (0.38 of cog) so it reads as opposing motion
        const rotation = (-cogRotation * 0.38) % 360;
        const intensity = Math.max(effectiveIntensity, isRunning ? 0.28 : 0);
        return (
          <g style={{ transformBox: "fill-box", transformOrigin: "center" }} transform={`rotate(${rotation}, ${CX}, ${CY})`}>
            {Array.from({ length: segments }, (_, i) => {
              const a1 = -Math.PI / 2 + i * segAngle + 0.02;
              const a2 = -Math.PI / 2 + (i + 1) * segAngle - 0.02;
              const active = i % 3 === 0;
              const strokeW = active ? (periodicPulse ? 3.5 : 2.5) : 1;
              const strokeOp = active
                ? intensity * (periodicPulse ? 0.90 : 0.70)
                : intensity * 0.30;
              return (
                <path key={`val-${i}`}
                  d={`M ${CX + valR * Math.cos(a1)} ${CY + valR * Math.sin(a1)} A ${valR} ${valR} 0 0 1 ${CX + valR * Math.cos(a2)} ${CY + valR * Math.sin(a2)}`}
                  fill="none"
                  stroke={VALIDATION_RING_COLOR.color}
                  strokeWidth={strokeW}
                  strokeOpacity={strokeOp}
                  className={active ? "validation-ring-pulse" : ""}
                  style={active ? { filter: `drop-shadow(0 0 ${periodicPulse ? 7 : 4}px ${VALIDATION_RING_COLOR.glow ?? VALIDATION_RING_COLOR.color})` } : undefined} />
              );
            })}
          </g>
        );
      })()}

      {/* Secondary validation band — a second, slower counter-ring during periodic pulses */}
      {periodicPulse && isRunning && (() => {
        const valR2 = PHASE_RING_OUTER_R - 6;
        const segments2 = 16;
        const segAngle2 = (2 * Math.PI) / segments2;
        const rotation2 = (-cogRotation * 0.55) % 360;
        return (
          <g style={{ transformBox: "fill-box", transformOrigin: "center" }} transform={`rotate(${rotation2}, ${CX}, ${CY})`}>
            {Array.from({ length: segments2 }, (_, i) => {
              const a1 = -Math.PI / 2 + i * segAngle2 + 0.04;
              const a2 = -Math.PI / 2 + (i + 1) * segAngle2 - 0.04;
              if (i % 4 !== 0) return null;
              return (
                <path key={`val2-${i}`}
                  d={`M ${CX + valR2 * Math.cos(a1)} ${CY + valR2 * Math.sin(a1)} A ${valR2} ${valR2} 0 0 1 ${CX + valR2 * Math.cos(a2)} ${CY + valR2 * Math.sin(a2)}`}
                  fill="none"
                  stroke={VALIDATION_RING_COLOR.color}
                  strokeWidth={1.5}
                  strokeOpacity={0.35}
                  style={{ filter: `drop-shadow(0 0 5px ${VALIDATION_RING_COLOR.glow ?? VALIDATION_RING_COLOR.color})` }} />
              );
            })}
          </g>
        );
      })()}

      {(transitionBurst || retryStutter || hardlockSeize) && (() => {
        const trR = OUTER_RING_R + 3;
        const segments = 8;
        const segAngle = (2 * Math.PI) / segments;
        return (
          <g className={hardlockSeize ? "cog-seized engine-desync-flicker" : retryStutter ? "cog-retry-stutter" : ""}>
            {Array.from({ length: segments }, (_, i) => {
              const a1 = -Math.PI / 2 + i * segAngle + 0.03;
              const a2 = -Math.PI / 2 + (i + 1) * segAngle - 0.03;
              const active = transitionBurst || (retryStutter && i % 2 === 0);
              return (
                <path key={`tr${i}`}
                  d={`M ${CX + trR * Math.cos(a1)} ${CY + trR * Math.sin(a1)} A ${trR} ${trR} 0 0 1 ${CX + trR * Math.cos(a2)} ${CY + trR * Math.sin(a2)}`}
                  fill="none"
                  stroke={hardlockSeize ? "#8B0000" : retryStutter ? VALIDATION_RING_COLOR.color : "#2DD4D8"}
                  strokeWidth={active ? 2 : 1}
                  strokeOpacity={active ? 0.6 : 0.2}
                  style={active ? { filter: hardlockSeize ? "drop-shadow(0 0 4px rgba(139,0,0,0.6))" : retryStutter ? "drop-shadow(0 0 4px rgba(245,158,11,0.6))" : "drop-shadow(0 0 4px rgba(45,212,216,0.6))" } : undefined} />
              );
            })}
          </g>
        );
      })()}
    </>
  );
}
