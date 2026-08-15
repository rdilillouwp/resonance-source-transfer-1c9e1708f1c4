import type { RunState } from "./wheelTypes";
import { CX, CY, SIGIL_RADIUS, OUTER_RING_R, INNER_IRIS_R } from "./wheelConfig";

export function AtmosphereLayer({ runState, outerMostR }: { runState: RunState; outerMostR: number }) {
  const isRunning = runState === "running";
  return (
    <>
      <circle cx={CX} cy={CY} r={outerMostR + 15} fill="url(#atmosphereGlow)" />
      <ellipse cx={CX - 50} cy={CY - 60} rx={130} ry={110}
        fill={isRunning ? "#2DD4D8" : "#8B7355"}
        fillOpacity={isRunning ? 0.022 : 0.005}
        style={{ filter: "blur(8px)" }} />
    </>
  );
}

export function OuterSmokeEffect({ runState, outerMostR, periodicPulse = false }: { runState: RunState; outerMostR: number; periodicPulse?: boolean }) {
  if (runState !== "running" && runState !== "completed") return null;
  const isRunning = runState === "running";
  const smokeOpacity = isRunning ? (periodicPulse ? 0.11 : 0.07) : 0.02;
  const smokeR = outerMostR + 8;
  return (
    <>
      <circle cx={CX} cy={CY} r={smokeR}
        fill="none" stroke="#2DD4D8" strokeWidth="8"
        strokeOpacity={smokeOpacity}
        style={{ filter: "blur(14px)" }} />
      {/* Inner atmosphere halo that breathes with the run */}
      {isRunning && (
        <circle cx={CX} cy={CY} r={outerMostR - 10}
          fill="none" stroke="#2DD4D8" strokeWidth="4"
          strokeOpacity={periodicPulse ? 0.08 : 0.04}
          style={{ filter: "blur(8px)" }} />
      )}
    </>
  );
}

export function PulseGradient({ runState, pulseI }: { runState: RunState; pulseI: number }) {
  if ((runState !== "running" && runState !== "completed") || pulseI <= 0.1) return null;
  const isRunning = runState === "running";
  const intensity = isRunning ? pulseI * 0.55 : pulseI * 0.15;
  const pulseRadius = SIGIL_RADIUS + intensity * (OUTER_RING_R - SIGIL_RADIUS) * 0.65;
  return (
    <>
      <circle cx={CX} cy={CY} r={pulseRadius}
        fill="url(#pulseOutwardGrad)"
        opacity={intensity * (isRunning ? 0.16 : 0.05)} />
      <circle cx={CX} cy={CY} r={pulseRadius}
        fill="none" stroke="#2DD4D8" strokeWidth={isRunning ? 1.0 : 0.3}
        strokeOpacity={intensity * (isRunning ? 0.06 : 0.015)}
        style={{ filter: "drop-shadow(0 0 5px rgba(45,212,216,0.5))" }} />
    </>
  );
}

export function EnergyRing({ runState, pulseI, torquePulse }: { runState: RunState; pulseI: number; torquePulse: boolean }) {
  return (
    <circle cx={CX} cy={CY} r={INNER_IRIS_R + 1}
      fill="none"
      stroke={runState === "running" ? "#2DD4D8" : runState === "completed" ? "#00b8d4" : "#8B7355"}
      strokeWidth={runState === "running" ? 1.0 + pulseI * 0.4 : 0.6}
      strokeOpacity={runState === "running" ? 0.42 + pulseI * 0.15 : runState === "completed" ? 0.2 : 0.18}
      strokeDasharray={runState === "running" ? "3 5" : "2 8"}
      className={torquePulse ? "cog-torque-pulse" : ""} />
  );
}
