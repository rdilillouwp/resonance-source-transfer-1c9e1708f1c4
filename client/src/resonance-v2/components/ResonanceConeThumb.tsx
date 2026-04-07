import React from "react";
import type { ResonanceEngineState } from "./ResonanceGyroCone";

export default function ResonanceConeThumb({
  state = "RUNNING",
  size = 22,
}: {
  state?: ResonanceEngineState;
  size?: number;
}) {
  const color =
    state === "COMPLETED"
      ? "#3BAA5C"
      : state === "SYNTHESIZING"
      ? "#8D6BFF"
      : state === "RETRYING"
      ? "#D98A29"
      : state === "HARDLOCK"
      ? "#D64646"
      : state === "READY"
      ? "#27C2D6"
      : "#C89B3C";

  return (
    <svg width={size} height={size} viewBox="0 0 22 22" style={{ display: "block" }}>
      <ellipse cx="11" cy="6" rx="8" ry="2.6" fill="none" stroke="rgba(231,236,245,.24)" strokeWidth="1.4" />
      <ellipse cx="11" cy="10" rx="6.1" ry="2.1" fill="none" stroke="rgba(231,236,245,.18)" strokeWidth="1.2" />
      <ellipse cx="11" cy="14" rx="4.4" ry="1.7" fill="none" stroke="rgba(231,236,245,.14)" strokeWidth="1" />
      <circle cx="11" cy="18" r="2.2" fill={color} />
    </svg>
  );
}
