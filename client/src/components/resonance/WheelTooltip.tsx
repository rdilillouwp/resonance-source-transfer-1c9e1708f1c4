import { useState } from "react";

interface WheelTooltipProps {
  visible: boolean;
  x: number;
  y: number;
  label: string;
  description?: string;
}

export function WheelTooltip({ visible, x, y, label, description }: WheelTooltipProps) {
  if (!visible) return null;

  return (
    <div
      className="absolute z-50 pointer-events-none"
      style={{
        left: x,
        top: y,
        transform: "translate(-50%, -100%)",
      }}
      data-testid="wheel-tooltip"
    >
      <div
        className="px-3 py-2 rounded-lg text-xs font-mono max-w-[200px]"
        style={{
          background: "rgba(11,15,20,0.95)",
          border: "1px solid rgba(0,229,255,0.25)",
          boxShadow: "0 4px 12px rgba(0,0,0,0.5)",
          color: "rgba(229,233,240,0.9)",
        }}
      >
        <div className="font-bold tracking-wider" style={{ color: "rgba(0,229,255,0.9)" }}>
          {label}
        </div>
        {description && (
          <div className="mt-1 opacity-70 leading-relaxed">
            {description}
          </div>
        )}
      </div>
    </div>
  );
}
