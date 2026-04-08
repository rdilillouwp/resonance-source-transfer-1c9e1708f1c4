import type { RunState } from "./wheelTypes";
import { CX, CY, SIGIL_RADIUS, OUTER_RING_R, INNER_IRIS_R } from "./wheelConfig";

export function AtmosphereLayer({ runState, outerMostR }: { runState: RunState; outerMostR: number }) {
  return (
    <>
      <circle cx={CX} cy={CY} r={outerMostR + 15} fill="url(#atmosphereGlow)" />
      <ellipse cx={CX - 50} cy={CY - 60} rx={130} ry={110}
        fill={runState === "running" ? "#00e5ff" : "#8B7355"}
        fillOpacity={runState === "running" ? 0.012 : 0.005}
        style={{ filter: "blur(8px)" }} />
    </>
  );
}

export function OuterSmokeEffect({ runState, outerMostR }: { runState: RunState; outerMostR: number }) {
  if (runState !== "running" && runState !== "completed") return null;
  const isRunning = runState === "running";
  const smokeOpacity = isRunning ? 0.05 : 0.02;
  const smokeR = outerMostR + 8;
  return (
    <circle cx={CX} cy={CY} r={smokeR}
      fill="none" stroke="#00e5ff" strokeWidth="6"
      strokeOpacity={smokeOpacity}
      style={{ filter: "blur(12px)" }} />
  );
}

export function PulseGradient({ runState, pulseI }: { runState: RunState; pulseI: number }) {
  if ((runState !== "running" && runState !== "completed") || pulseI <= 0.1) return null;
  const isRunning = runState === "running";
  const intensity = isRunning ? pulseI * 0.4 : pulseI * 0.15;
  const pulseRadius = SIGIL_RADIUS + intensity * (OUTER_RING_R - SIGIL_RADIUS) * 0.6;
  return (
    <>
      <circle cx={CX} cy={CY} r={pulseRadius}
        fill="url(#pulseOutwardGrad)"
        opacity={intensity * (isRunning ? 0.12 : 0.05)} />
      <circle cx={CX} cy={CY} r={pulseRadius}
        fill="none" stroke="#00e5ff" strokeWidth={isRunning ? 0.8 : 0.3}
        strokeOpacity={intensity * (isRunning ? 0.04 : 0.015)}
        style={{ filter: "drop-shadow(0 0 4px rgba(0,229,255,0.5))" }} />
    </>
  );
}

export function EnergyRing({ runState, pulseI, torquePulse }: { runState: RunState; pulseI: number; torquePulse: boolean }) {
  return (
    <circle cx={CX} cy={CY} r={INNER_IRIS_R + 1}
      fill="none"
      stroke={runState === "running" ? "#00e5ff" : runState === "completed" ? "#00b8d4" : "#8B7355"}
      strokeWidth={runState === "running" ? 0.8 + pulseI * 0.2 : 0.6}
      strokeOpacity={runState === "running" ? 0.35 + pulseI * 0.1 : runState === "completed" ? 0.2 : 0.18}
      strokeDasharray={runState === "running" ? "3 5" : "2 8"}
      className={torquePulse ? "cog-torque-pulse" : ""} />
  );
}
