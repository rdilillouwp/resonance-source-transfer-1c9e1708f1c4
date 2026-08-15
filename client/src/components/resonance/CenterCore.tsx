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
  const eyePulseIntensity = runState === "running" ? pulseI * 0.15 : runState === "completed" ? 0 : pulseI * 0.04;

  const isInterrupted = runState === "failed" || runState === "completed_with_errors" || runState === "knowledge_gap";
  const isBreach = runState === "hardlocked" || runState === "hardlocked_reviewable";
  const breachFlicker = isBreach ? pulseI * 0.45 : 0;

  const sigilStyle: React.CSSProperties = runState === "running"
    ? { filter: `brightness(${sigilPulse ? 1.15 : 1.05}) saturate(1.2)` }
    : runState === "completed"
    ? { filter: "brightness(0.92) saturate(1.0) drop-shadow(0 0 10px rgba(0,184,212,0.4))" }
    : isBreach
    ? { filter: "brightness(0.4) saturate(0.15) drop-shadow(0 0 14px rgba(200,0,0,0.7))" }
    : isInterrupted
    ? { filter: "brightness(0.75) saturate(0.6) drop-shadow(0 0 10px rgba(245,158,11,0.4))" }
    : { filter: "brightness(0.60) saturate(0.75)" };

  const sigilGlow = runState === "running"
    ? `0 0 ${32 + eyePulseIntensity * 8 + (sigilPulse ? 12 : 0)}px rgba(45,212,216,${0.30 + eyePulseIntensity * 0.08 + (sigilPulse ? 0.15 : 0)}), 0 0 ${16 + eyePulseIntensity * 4}px rgba(45,212,216,${0.18 + eyePulseIntensity * 0.05}), inset 0 0 20px rgba(0,0,0,0.5)`
    : runState === "completed"
    ? "0 0 20px rgba(0,184,212,0.30), inset 0 0 16px rgba(0,0,0,0.5)"
    : isBreach
    ? `0 0 ${28 + breachFlicker * 10}px rgba(200,0,0,${0.45 + breachFlicker * 0.25}), 0 0 ${12 + breachFlicker * 5}px rgba(200,0,0,${0.25 + breachFlicker * 0.15}), inset 0 0 16px rgba(0,0,0,0.6)`
    : isInterrupted
    ? `0 0 24px rgba(245,158,11,0.45), 0 0 10px rgba(245,158,11,0.20), inset 0 0 16px rgba(0,0,0,0.5)`
    : `0 0 ${10 + eyePulseIntensity * 3}px rgba(0,100,120,${0.05 + eyePulseIntensity * 0.02}), inset 0 0 24px rgba(0,0,0,0.75)`;

  const sigilBorder = runState === "running"
    ? `1.5px solid rgba(45,212,216,${0.55 + eyePulseIntensity * 0.1})`
    : runState === "completed"
    ? "1.5px solid rgba(0,184,212,0.45)"
    : isBreach
    ? "1.5px solid rgba(200,0,0,0.60)"
    : isInterrupted
    ? "1.5px solid rgba(245,158,11,0.50)"
    : "1.5px solid rgba(0,100,120,0.18)";

  return { sigilStyle, sigilGlow, sigilBorder, eyePulseIntensity, pulseI };
}

export function CenterCoreSVG({ runState, heartbeat }: { runState: RunState; heartbeat: number }) {
  const pulse = Math.sin(heartbeat * Math.PI * 2 * 1.8);
  const pulseI = Math.max(0, pulse);

  const isBreach = runState === "hardlocked" || runState === "hardlocked_reviewable";
  const isInterrupted = runState === "failed" || runState === "completed_with_errors" || runState === "knowledge_gap";

  const strokeColor = runState === "running" ? "#2DD4D8"
    : runState === "completed" ? "#00b8d4"
    : isBreach ? "#cc0000"
    : isInterrupted ? "#f59e0b"
    : "#8B7355";

  return (
    <>
      <circle cx={CX} cy={CY} r={INNER_CORE_R} fill="url(#coreGrad)"
        stroke={strokeColor}
        strokeWidth={runState === "running" ? 1.0 : 0.8}
        strokeOpacity={runState === "running" ? 0.4 : runState === "completed" ? 0.3 : isBreach ? 0.5 : isInterrupted ? 0.4 : 0.3} />

      {CORE_DECORATION_RADII.map(r => (
        <circle key={`cr${r}`} cx={CX} cy={CY} r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth={r === 86 || r === 128 ? 0.6 : 0.4}
          strokeOpacity={runState === "running" ? 0.3 : runState === "completed" ? 0.2 : isBreach ? 0.35 : isInterrupted ? 0.25 : 0.18} />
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
            stroke={strokeColor}
            strokeWidth={major ? 0.6 : 0.3}
            strokeOpacity={runState === "running" ? (major ? 0.35 : 0.18) : runState === "completed" ? (major ? 0.25 : 0.12) : isBreach ? (major ? 0.40 : 0.20) : isInterrupted ? (major ? 0.30 : 0.15) : (major ? 0.25 : 0.12)} />
        );
      })}

      <circle cx={CX} cy={CY} r={INNER_IRIS_R}
        fill="none"
        stroke={strokeColor}
        strokeWidth={runState === "running" ? 1.0 : 0.8}
        strokeOpacity={runState === "running" ? 0.4 : runState === "completed" ? 0.3 : isBreach ? 0.50 : isInterrupted ? 0.35 : 0.25} />
    </>
  );
}

export function CenterCoreHTML({ runState, scale, sigilPulse, torquePulse, heartbeat, onCenterClick }: {
  runState: RunState; scale: number; sigilPulse: boolean; torquePulse: boolean; heartbeat: number; onCenterClick?: () => void; isThumbnail?: boolean;
}) {
  const { sigilStyle, sigilGlow, sigilBorder } = CenterCore({ runState, scale, sigilPulse, torquePulse, heartbeat, energyLevel: 0 });

  const isBreach = runState === "hardlocked" || runState === "hardlocked_reviewable";
  const isInterrupted = runState === "failed" || runState === "completed_with_errors" || runState === "knowledge_gap";

  return (
    <div className="relative z-10"
      style={{
        width: SIGIL_RADIUS * 2 * scale, height: SIGIL_RADIUS * 2 * scale,
        borderRadius: "50%", overflow: "hidden",
        border: sigilBorder, boxShadow: sigilGlow,
        transform: sigilPulse ? "scale(1.04)" : torquePulse ? "scale(0.97)" : "scale(1)",
        transition: "transform 0.15s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.3s ease-in-out, border-color 0.3s ease-in-out",
        cursor: onCenterClick ? "pointer" : undefined,
        touchAction: "none",
      }}
      onClick={onCenterClick}
      onKeyDown={onCenterClick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onCenterClick(); } } : undefined}
      tabIndex={onCenterClick ? 0 : undefined}
      data-testid="engine-sigil"
      role={onCenterClick ? "button" : "img"}
      aria-label={onCenterClick ? "Open engine phase details" : "Resonance Engine core indicator"}>
      <img src={wolfSigilPath} alt="Resonance Engine Core"
        style={{
          width: "100%", height: "100%", objectFit: "cover", objectPosition: "center 25%",
          background: "#060a0f",
          ...sigilStyle, transition: "filter 0.3s ease",
        }} />
      <div style={{
        position: "absolute", inset: 0, borderRadius: "50%",
        background: runState === "running"
          ? `radial-gradient(circle at 50% 50%, rgba(45,212,216,${sigilPulse ? 0.08 : 0.04}) 0%, transparent 45%, rgba(6,10,15,0.45) 100%)`
          : isBreach
          ? "radial-gradient(circle at 50% 50%, rgba(200,0,0,0.08) 0%, transparent 45%, rgba(6,10,15,0.65) 100%)"
          : isInterrupted
          ? "radial-gradient(circle at 50% 50%, rgba(245,158,11,0.06) 0%, transparent 45%, rgba(6,10,15,0.60) 100%)"
          : "radial-gradient(circle at 50% 50%, transparent 38%, rgba(6,10,15,0.65) 100%)",
        pointerEvents: "none",
      }} />
    </div>
  );
}
