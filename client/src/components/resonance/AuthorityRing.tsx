import type { RunState } from "./wheelTypes";
import { CX, CY, OUTER_RING_R, PHASE_RING_OUTER_R, VALIDATION_RING_COLOR } from "./wheelConfig";

interface AuthorityRingProps {
  runState: RunState;
  cogRotation: number;
  validationIntensity: number;
  transitionBurst: boolean;
  retryStutter: boolean;
  hardlockSeize: boolean;
}

export function AuthorityRing({
  runState, cogRotation, validationIntensity,
  transitionBurst, retryStutter, hardlockSeize,
}: AuthorityRingProps) {
  return (
    <>
      {validationIntensity > 0 && (() => {
        const valR = PHASE_RING_OUTER_R + 1;
        const segments = 24;
        const segAngle = (2 * Math.PI) / segments;
        const rotation = (-cogRotation * 0.2) % 360;
        return (
          <g style={{ transformBox: "fill-box", transformOrigin: "center" }} transform={`rotate(${rotation}, ${CX}, ${CY})`}>
            {Array.from({ length: segments }, (_, i) => {
              const a1 = -Math.PI / 2 + i * segAngle + 0.02;
              const a2 = -Math.PI / 2 + (i + 1) * segAngle - 0.02;
              const active = i % 3 === 0;
              return (
                <path key={`val-${i}`}
                  d={`M ${CX + valR * Math.cos(a1)} ${CY + valR * Math.sin(a1)} A ${valR} ${valR} 0 0 1 ${CX + valR * Math.cos(a2)} ${CY + valR * Math.sin(a2)}`}
                  fill="none"
                  stroke={VALIDATION_RING_COLOR.color}
                  strokeWidth={active ? 2.5 : 1}
                  strokeOpacity={active ? validationIntensity * 0.7 : validationIntensity * 0.25}
                  className={active ? "validation-ring-pulse" : ""}
                  style={active ? { filter: `drop-shadow(0 0 4px ${VALIDATION_RING_COLOR.glow ?? VALIDATION_RING_COLOR.color})` } : undefined} />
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
                  stroke={hardlockSeize ? "#8B0000" : retryStutter ? VALIDATION_RING_COLOR.color : "#00e5ff"}
                  strokeWidth={active ? 2 : 1}
                  strokeOpacity={active ? 0.6 : 0.2}
                  style={active ? { filter: hardlockSeize ? "drop-shadow(0 0 4px rgba(139,0,0,0.6))" : retryStutter ? "drop-shadow(0 0 4px rgba(245,158,11,0.6))" : "drop-shadow(0 0 4px rgba(0,229,255,0.6))" } : undefined} />
              );
            })}
          </g>
        );
      })()}
    </>
  );
}
