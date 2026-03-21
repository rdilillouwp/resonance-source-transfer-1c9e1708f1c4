import type { RunState } from "./wheelTypes";

interface CountRingProps {
  runState: RunState;
  completedCount: number;
  total: number;
  statusLabel: string;
  statusColor: string;
}

export function CountRing({ runState, completedCount, total, statusLabel, statusColor }: CountRingProps) {
  return (
    <>
      <text fontSize="7" fontFamily="'Orbitron', monospace"
        fill={runState === "running" ? "#00e5ff" : runState === "completed" ? "#00b8d4" : "#8B7355"}
        fillOpacity={runState === "running" ? 0.7 : 0.45} letterSpacing="2.5"
        filter={runState === "running" ? "url(#subtleGlow)" : undefined}>
        <textPath href="#sigilArcTop" startOffset="50%" textAnchor="middle">
          STEP {completedCount} OF {total}
        </textPath>
      </text>

      <text fontSize="7.5" fontFamily="'Orbitron', monospace"
        fill={statusColor} fillOpacity="0.85" letterSpacing="3"
        filter={runState === "running" ? "url(#subtleGlow)" : undefined}
        data-testid="engine-status">
        <textPath href="#sigilArcBottom" startOffset="50%" textAnchor="middle">
          {statusLabel}
        </textPath>
      </text>
    </>
  );
}
