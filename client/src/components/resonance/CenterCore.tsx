import wolfSigilPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";
import type { RunState } from "./wheelTypes";
import { CX, CY, SIGIL_RADIUS, INNER_CORE_R, INNER_IRIS_R, CORE_DECORATION_RADII, CORE_GRIDLINE_COUNT } from "./wheelConfig";

interface CenterCoreProps {
  runState: RunState;
  scale: number;
  sigilPulse: boolean;
  torquePulse: boolean;
  heartbeat: number;
  energyLevel: number;
}

export function CenterCore({ runState, scale, sigilPulse, torquePulse, heartbeat, energyLevel }: CenterCoreProps) {
  const pulse = Math.sin(heartbeat * Math.PI * 2 * 1.8);
  const pulseI = Math.max(0, pulse);
  const eyePulseIntensity = runState === "running" ? pulseI * 0.15 : runState === "completed" ? pulseI * 0.08 : pulseI * 0.04;

  const sigilStyle: React.CSSProperties = runState === "running"
    ? { filter: `brightness(${sigilPulse ? 1.15 : 1.05}) saturate(1.2)` }
    : runState === "completed"
    ? { filter: "brightness(0.92) saturate(1.0) drop-shadow(0 0 10px rgba(0,184,212,0.4))" }
    : runState === "hardlocked"
    ? { filter: "brightness(0.4) saturate(0.15) drop-shadow(0 0 14px rgba(139,0,0,0.6))" }
    : { filter: "brightness(0.60) saturate(0.75)" };

  const sigilGlow = runState === "running"
    ? `0 0 ${32 + eyePulseIntensity * 8 + (sigilPulse ? 12 : 0)}px rgba(207,164,92,${0.30 + eyePulseIntensity * 0.08 + (sigilPulse ? 0.15 : 0)}), 0 0 ${16 + eyePulseIntensity * 4}px rgba(207,164,92,${0.18 + eyePulseIntensity * 0.05}), inset 0 0 20px rgba(0,0,0,0.5)`
    : runState === "completed"
    ? `0 0 ${20 + eyePulseIntensity * 4}px rgba(0,184,212,${0.30 + eyePulseIntensity * 0.05}), inset 0 0 16px rgba(0,0,0,0.5)`
    : runState === "hardlocked"
    ? "0 0 24px rgba(139,0,0,0.50), inset 0 0 16px rgba(0,0,0,0.6)"
    : `0 0 ${10 + eyePulseIntensity * 3}px rgba(0,100,120,${0.05 + eyePulseIntensity * 0.02}), inset 0 0 24px rgba(0,0,0,0.75)`;

  const sigilBorder = runState === "running"
    ? `1.5px solid rgba(207,164,92,${0.55 + eyePulseIntensity * 0.1})`
    : runState === "completed"
    ? "1.5px solid rgba(0,184,212,0.45)"
    : runState === "hardlocked"
    ? "1.5px solid rgba(139,0,0,0.55)"
    : "1.5px solid rgba(0,100,120,0.18)";

  return { sigilStyle, sigilGlow, sigilBorder, eyePulseIntensity, pulseI };
}

export function CenterCoreSVG({ runState, heartbeat }: { runState: RunState; heartbeat: number }) {
  const pulse = Math.sin(heartbeat * Math.PI * 2 * 1.8);
  const pulseI = Math.max(0, pulse);

  return (
    <>
      <circle cx={CX} cy={CY} r={INNER_CORE_R} fill="url(#coreGrad)"
        stroke={runState === "running" ? "#00e5ff" : runState === "completed" ? "#00b8d4" : "#8B7355"}
        strokeWidth={runState === "running" ? 1.0 : 0.8}
        strokeOpacity={runState === "running" ? 0.4 : runState === "completed" ? 0.3 : 0.3} />

      {CORE_DECORATION_RADII.map(r => (
        <circle key={`cr${r}`} cx={CX} cy={CY} r={r}
          fill="none"
          stroke={runState === "running" ? "#00e5ff" : runState === "completed" ? "#00b8d4" : "#8B7355"}
          strokeWidth={r === 86 || r === 128 ? 0.6 : 0.4}
          strokeOpacity={runState === "running" ? 0.3 : runState === "completed" ? 0.2 : 0.18} />
      ))}

      {Array.from({ length: CORE_GRIDLINE_COUNT }, (_, i) => {
        const a = (i / CORE_GRIDLINE_COUNT) * 2 * Math.PI - Math.PI / 2;
        const r1 = INNER_IRIS_R + 3;
        const r2 = INNER_CORE_R - 4;
        const major = i % 4 === 0;
        return (
          <line key={`gr${i}`}
            x1={CX + r1 * Math.cos(a)} y1={CY + r1 * Math.sin(a)}
            x2={CX + r2 * Math.cos(a)} y2={CY + r2 * Math.sin(a)}
            stroke={runState === "running" ? "#00e5ff" : runState === "completed" ? "#00b8d4" : "#8B7355"}
            strokeWidth={major ? 0.6 : 0.3}
            strokeOpacity={runState === "running" ? (major ? 0.35 : 0.18) : runState === "completed" ? (major ? 0.25 : 0.12) : (major ? 0.25 : 0.12)} />
        );
      })}

      <circle cx={CX} cy={CY} r={INNER_IRIS_R}
        fill="none"
        stroke={runState === "running" ? "#00e5ff" : runState === "completed" ? "#00b8d4" : "#8B7355"}
        strokeWidth={runState === "running" ? 1.0 : 0.8}
        strokeOpacity={runState === "running" ? 0.4 : runState === "completed" ? 0.3 : 0.25} />
    </>
  );
}

export function CenterCoreHTML({ runState, scale, sigilPulse, torquePulse, heartbeat, onCenterClick, isThumbnail }: {
  runState: RunState; scale: number; sigilPulse: boolean; torquePulse: boolean; heartbeat: number; onCenterClick?: () => void; isThumbnail?: boolean;
}) {
  const { sigilStyle, sigilGlow, sigilBorder } = CenterCore({ runState, scale, sigilPulse, torquePulse, heartbeat, energyLevel: 0 });

  return (
    <div className="relative z-10"
      style={{
        width: SIGIL_RADIUS * 2 * scale, height: SIGIL_RADIUS * 2 * scale,
        borderRadius: "50%", overflow: "hidden",
        border: sigilBorder, boxShadow: sigilGlow,
        transform: sigilPulse ? "scale(1.04)" : torquePulse ? "scale(0.97)" : "scale(1)",
        transition: "transform 0.15s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.3s ease-in-out, border-color 0.3s ease-in-out",
        cursor: onCenterClick ? "pointer" : undefined,
      }}
      onClick={onCenterClick}
      onKeyDown={onCenterClick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onCenterClick(); } } : undefined}
      tabIndex={onCenterClick ? 0 : undefined}
      data-testid="engine-sigil"
      role={onCenterClick ? "button" : "img"}
      aria-label={onCenterClick ? "Open engine phase details" : "Resonance Engine core indicator"}>
      <img src={wolfSigilPath} alt="Resonance Engine Core"
        style={{
          width: "100%", height: "100%", objectFit: "cover", objectPosition: isThumbnail ? "50% 50%" : "50% 38%",
          background: "#060a0f",
          ...sigilStyle, transition: "filter 0.3s ease",
        }} />
      <div style={{
        position: "absolute", inset: 0, borderRadius: "50%",
        background: runState === "running"
          ? `radial-gradient(circle at 50% 50%, rgba(207,164,92,${sigilPulse ? 0.08 : 0.04}) 0%, transparent 45%, rgba(6,10,15,0.45) 100%)`
          : "radial-gradient(circle at 50% 50%, transparent 38%, rgba(6,10,15,0.65) 100%)",
        pointerEvents: "none",
      }} />
    </div>
  );
}
