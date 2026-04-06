import { useState } from "react";
import { CheckCircle2, Loader2, XCircle, Minus, ChevronLeft, ChevronRight } from "lucide-react";
import type { ConeTier } from "./coneConfig";

interface ConeLegendProps {
  tiers: ConeTier[];
  onFocusTier?: (i: number) => void;
  initialCollapsed?: boolean;
}

export function ConeLegend({ tiers, onFocusTier, initialCollapsed = false }: ConeLegendProps) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  if (collapsed) {
    return (
      <div
        className="flex flex-col items-center pt-2 gap-2"
        style={{ width: 26, minWidth: 26 }}
        data-testid="cone-legend-collapsed"
      >
        <button
          onClick={() => setCollapsed(false)}
          style={{ color: "rgba(207,164,92,0.55)", background: "none", border: "none", padding: 0, cursor: "pointer" }}
          title="Expand tier legend"
          data-testid="legend-expand"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
        <div className="flex flex-col gap-1.5 mt-1">
          {tiers.map((tier, i) => (
            <div
              key={i}
              title={tier.categoryName}
              style={{
                width: 7, height: 7, borderRadius: "50%",
                background: tier.state === "hardlock" ? "#ff3b30" : tier.color,
                opacity: tier.state === "pending" ? 0.20 : tier.state === "complete" ? 0.65 : 1.0,
                boxShadow: tier.state === "active" ? `0 0 5px ${tier.glow}` : "none",
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col gap-px pt-1"
      style={{ width: 136, minWidth: 136 }}
      data-testid="cone-legend"
    >
      <div className="flex items-center justify-between mb-1.5 px-1">
        <span
          className="font-orbitron text-[8px] uppercase tracking-[0.22em]"
          style={{ color: "rgba(207,164,92,0.40)" }}
        >
          Tiers
        </span>
        <button
          onClick={() => setCollapsed(true)}
          style={{ color: "rgba(207,164,92,0.30)", background: "none", border: "none", padding: 0, cursor: "pointer" }}
          title="Collapse tier legend"
          data-testid="legend-collapse"
        >
          <ChevronLeft className="w-3 h-3" />
        </button>
      </div>

      {tiers.map((tier, i) => {
        const isActive   = tier.state === "active";
        const isComplete = tier.state === "complete";
        const isHardlock = tier.state === "hardlock";
        const isRetry    = tier.state === "retry";
        const isPending  = tier.state === "pending";

        return (
          <button
            key={i}
            onClick={() => onFocusTier?.(i)}
            data-testid={`legend-tier-${i}`}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 5,
              padding: "3px 5px 3px 4px",
              borderRadius: 4,
              background: isActive ? `${tier.color}12` : "transparent",
              border: "1px solid transparent",
              borderLeft: `2px solid ${isActive ? tier.color : isComplete ? tier.color + "30" : "transparent"}`,
              cursor: "pointer",
              transition: "background 0.2s ease, border-left-color 0.2s ease",
              textAlign: "left",
              width: "100%",
            }}
            aria-label={`Go to tier: ${tier.categoryName}`}
          >
            <div style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              flexShrink: 0,
              background: isHardlock ? "#ff3b30" : tier.color,
              opacity: isPending ? 0.18 : 1.0,
              boxShadow: isActive
                ? `0 0 5px ${tier.glow}, 0 0 9px ${tier.glow}40`
                : isRetry
                ? `0 0 4px rgba(245,158,11,0.8)`
                : "none",
            }} />

            <span
              className="font-orbitron text-[7.5px] uppercase tracking-[0.10em] flex-1 truncate leading-none"
              style={{
                color: isHardlock
                  ? "rgba(255,59,48,0.80)"
                  : isActive
                  ? tier.color
                  : isComplete
                  ? "rgba(229,233,240,0.65)"
                  : isRetry
                  ? "rgba(245,158,11,0.80)"
                  : "rgba(229,233,240,0.25)",
              }}
            >
              {tier.categoryName}
            </span>

            <div style={{ flexShrink: 0, width: 11, height: 11, display: "flex", alignItems: "center", justifyContent: "center" }}>
              {isComplete && (
                <CheckCircle2 style={{ width: 9, height: 9, color: tier.color, opacity: 0.75 }} />
              )}
              {isActive && (
                <Loader2 style={{ width: 9, height: 9, color: tier.color }} className="animate-spin" />
              )}
              {isRetry && (
                <Loader2 style={{ width: 9, height: 9, color: "#f59e0b" }} className="animate-spin" />
              )}
              {isHardlock && (
                <XCircle style={{ width: 9, height: 9, color: "#ff3b30" }} />
              )}
              {isPending && (
                <Minus style={{ width: 9, height: 9, color: "rgba(255,255,255,0.15)" }} />
              )}
            </div>

            {(isActive || isComplete) && tier.progress > 0 && (
              <span
                className="font-mono text-[7px] tabular-nums leading-none"
                style={{ color: "rgba(207,164,92,0.50)", flexShrink: 0 }}
              >
                {Math.round(tier.progress * 100)}%
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
