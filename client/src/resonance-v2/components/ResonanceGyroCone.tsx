import React, { useMemo } from "react";
import "./engine.css";

export type ResonanceEngineState =
  | "READY"
  | "RUNNING"
  | "SYNTHESIZING"
  | "RETRYING"
  | "HARDLOCK"
  | "COMPLETED";

export type ResonanceTierState =
  | "pending"
  | "active"
  | "complete"
  | "retry"
  | "hardlock";

export type ResonanceGyroConeProps = {
  state?: ResonanceEngineState;
  ringCount?: number;
  activeIndex?: number;
  overall?: number;
  width?: number;
  height?: number;
  tiers?: Array<{
    progress: number;
    state: ResonanceTierState;
  }>;
  showTitle?: boolean;
  showFooter?: boolean;
  compact?: boolean;
};

type RingGeometry = {
  index: number;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  thickness: number;
  toothCount: number;
  toothDepth: number;
};

const ENGINE_COLORS: Record<ResonanceEngineState, string> = {
  READY: "#27c2d6",
  RUNNING: "#c89b3c",
  SYNTHESIZING: "#8d6bff",
  RETRYING: "#d98a29",
  HARDLOCK: "#d64646",
  COMPLETED: "#3baa5c",
};

export default function ResonanceGyroCone({
  state = "RUNNING",
  ringCount = 8,
  activeIndex = 2,
  overall = 72,
  width = 700,
  height = 760,
  tiers,
  showTitle = true,
  showFooter = true,
  compact = false,
}: ResonanceGyroConeProps) {
  const centerX = width * 0.46;
  const topY = compact ? 80 : 108;
  const bottomY = compact ? height - 110 : height - 185;

  const rings = useMemo<RingGeometry[]>(() => {
    return Array.from({ length: ringCount }).map((_, i) => {
      const t = i / Math.max(ringCount - 1, 1);
      const rx = lerp(compact ? 150 : 210, compact ? 42 : 74, t);
      const ry = lerp(compact ? 34 : 48, compact ? 10 : 18, t);
      const cy = lerp(topY, bottomY, t);
      const thickness = lerp(compact ? 14 : 20, compact ? 5 : 8, t);
      const toothCount = Math.round(lerp(28, 62, 1 - t));
      const toothDepth = lerp(compact ? 5 : 8, compact ? 2 : 3, t);

      return {
        index: i,
        cx: centerX,
        cy,
        rx,
        ry,
        thickness,
        toothCount,
        toothDepth,
      };
    });
  }, [ringCount, centerX, topY, bottomY, compact]);

  const tierStates = Array.from({ length: ringCount }).map((_, i) => {
    const fallbackProgress =
      i < activeIndex ? 100 : i === activeIndex ? 86 : 0;
    const fallbackState: ResonanceTierState =
      state === "HARDLOCK" && i === activeIndex
        ? "hardlock"
        : state === "RETRYING" && i === activeIndex
        ? "retry"
        : i < activeIndex
        ? "complete"
        : i === activeIndex
        ? "active"
        : "pending";

    return {
      progress: tiers?.[i]?.progress ?? fallbackProgress,
      state: tiers?.[i]?.state ?? fallbackState,
    };
  });

  const engineColor = ENGINE_COLORS[state];

  return (
    <div className={`rz-engine-shell ${compact ? "is-compact" : ""}`}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={`rz-engine-svg state-${state.toLowerCase()}`}
        role="img"
        aria-label="Resonance engine visualization"
      >
        <defs>
          <linearGradient id="rz-metal" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#5d667a" />
            <stop offset="18%" stopColor="#252c3b" />
            <stop offset="50%" stopColor="#79839a" />
            <stop offset="76%" stopColor="#1a2030" />
            <stop offset="100%" stopColor="#0f131d" />
          </linearGradient>

          <linearGradient id="rz-metal-inner" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.22)" />
            <stop offset="50%" stopColor="rgba(255,255,255,0.04)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0.28)" />
          </linearGradient>

          <radialGradient id="rz-bg-core" cx="50%" cy="40%" r="70%">
            <stop offset="0%" stopColor="rgba(39,194,214,0.14)" />
            <stop offset="42%" stopColor="rgba(39,194,214,0.05)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0)" />
          </radialGradient>

          <filter id="rz-glow-gold" x="-300%" y="-300%" width="600%" height="600%">
            <feGaussianBlur stdDeviation="7" result="blur" />
            <feColorMatrix
              in="blur"
              type="matrix"
              values="
                1 0 0 0 0
                0 0.8 0 0 0
                0 0 0.25 0 0
                0 0 0 0.95 0
              "
            />
          </filter>

          <filter id="rz-glow-purple" x="-300%" y="-300%" width="600%" height="600%">
            <feGaussianBlur stdDeviation="8" result="blur" />
            <feColorMatrix
              in="blur"
              type="matrix"
              values="
                0.65 0 0 0 0
                0 0.45 0 0 0
                0 0 1 0 0
                0 0 0 1 0
              "
            />
          </filter>

          <filter id="rz-glow-red" x="-300%" y="-300%" width="600%" height="600%">
            <feGaussianBlur stdDeviation="7" result="blur" />
            <feColorMatrix
              in="blur"
              type="matrix"
              values="
                1 0 0 0 0
                0 0.2 0 0 0
                0 0 0.2 0 0
                0 0 0 1 0
              "
            />
          </filter>

          <filter id="rz-soft-glow" x="-300%" y="-300%" width="600%" height="600%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
        </defs>

        <circle
          cx={centerX}
          cy={compact ? 200 : 245}
          r={compact ? 155 : 230}
          fill="url(#rz-bg-core)"
        />

        <line
          x1={centerX}
          y1={compact ? 45 : 64}
          x2={centerX}
          y2={compact ? height - 60 : height - 112}
          stroke="rgba(200,155,60,.35)"
          strokeWidth="2"
        />

        {!compact && (
          <>
            <line
              x1={centerX - 85}
              y1={topY - 14}
              x2={centerX + 85}
              y2={topY - 14}
              stroke="rgba(200,155,60,.14)"
              strokeWidth="1"
            />
            <line
              x1={centerX - 42}
              y1={topY - 34}
              x2={centerX + 42}
              y2={topY + 8}
              stroke="rgba(39,194,214,.12)"
              strokeWidth="1"
            />
          </>
        )}

        {rings.map((ring, idx) => {
          const tier = tierStates[idx];
          const isActive = tier.state === "active";
          const isComplete = tier.state === "complete";
          const isPending = tier.state === "pending";
          const isRetry = tier.state === "retry";
          const isHardlock = tier.state === "hardlock";

          const progressStroke = isHardlock
            ? "#d64646"
            : isRetry
            ? "#d98a29"
            : state === "SYNTHESIZING"
            ? "#8d6bff"
            : isComplete
            ? "#3baa5c"
            : isActive
            ? engineColor
            : "rgba(255,255,255,.16)";

          const glow =
            state === "SYNTHESIZING"
              ? "url(#rz-glow-purple)"
              : isHardlock
              ? "url(#rz-glow-red)"
              : isActive || isRetry
              ? "url(#rz-glow-gold)"
              : undefined;

          const progressPath = describeEllipseArc(
            ring.cx,
            ring.cy,
            ring.rx - ring.thickness * 0.7,
            ring.ry - ring.thickness * 0.45,
            -210,
            -210 + tier.progress * 3.0
          );

          const rotationClass = isHardlock
            ? ""
            : `${idx % 2 === 0 ? "rz-spin-cw" : "rz-spin-ccw"} ${
                isActive ? "is-active-ring" : ""
              } ${isRetry ? "rz-retry-jitter" : ""}`;

          return (
            <g key={idx} className={state === "SYNTHESIZING" ? "rz-synth-pulse" : ""}>
              {idx < 3 && !compact && (
                <ellipse
                  cx={ring.cx}
                  cy={ring.cy}
                  rx={ring.rx + 18}
                  ry={ring.ry + 8}
                  fill="none"
                  stroke="rgba(200,155,60,.08)"
                  strokeWidth="1"
                />
              )}

              <g
                className={rotationClass}
                style={{
                  transformOrigin: `${ring.cx}px ${ring.cy}px`,
                  animationDuration: `${isActive ? 8 : 18 + idx * 2}s`,
                }}
              >
                {!compact &&
                  renderGearEllipse(
                    ring.cx,
                    ring.cy,
                    ring.rx,
                    ring.ry,
                    ring.toothCount,
                    ring.toothDepth,
                    "rgba(200,155,60,.22)"
                  )}

                <ellipse
                  cx={ring.cx}
                  cy={ring.cy}
                  rx={ring.rx}
                  ry={ring.ry}
                  fill="none"
                  stroke="url(#rz-metal)"
                  strokeWidth={ring.thickness}
                  opacity={isPending ? 0.55 : 1}
                />

                <ellipse
                  cx={ring.cx}
                  cy={ring.cy}
                  rx={ring.rx - ring.thickness * 0.35}
                  ry={ring.ry - ring.thickness * 0.22}
                  fill="none"
                  stroke="rgba(255,255,255,.14)"
                  strokeWidth="1.5"
                />

                {!compact &&
                  renderTicks(
                    ring.cx,
                    ring.cy,
                    ring.rx - ring.thickness * 0.18,
                    ring.ry - ring.thickness * 0.12,
                    20 + idx * 4,
                    "rgba(255,255,255,.16)"
                  )}
              </g>

              <path
                d={progressPath}
                fill="none"
                stroke={progressStroke}
                strokeWidth={Math.max(4, ring.thickness * 0.42)}
                strokeLinecap="round"
                filter={glow}
                opacity={isPending ? 0.4 : 1}
              />

              {isComplete && idx < activeIndex && !compact && (
                <ellipse
                  cx={ring.cx}
                  cy={ring.cy}
                  rx={ring.rx - 2}
                  ry={ring.ry - 1}
                  fill="none"
                  stroke="rgba(59,170,92,.18)"
                  strokeWidth="2"
                  filter="url(#rz-soft-glow)"
                />
              )}
            </g>
          );
        })}

        {state === "SYNTHESIZING" && (
          <path
            className="rz-synth-pulse"
            d={`M ${centerX} ${compact ? 82 : 96} L ${centerX - 28} ${compact ? 172 : 224} L ${centerX + 18} ${compact ? 172 : 224} L ${centerX - 8} ${compact ? 290 : 366} L ${centerX + 58} ${compact ? 290 : 366} L ${centerX} ${compact ? 460 : 560}`}
            fill="none"
            stroke="#9b7cff"
            strokeWidth={compact ? 3 : 4}
            filter="url(#rz-glow-purple)"
            opacity="0.92"
          />
        )}

        <g transform={`translate(${centerX - (compact ? 44 : 62)}, ${compact ? height - 118 : height - 166})`}>
          <circle
            cx={compact ? 44 : 62}
            cy={compact ? 44 : 62}
            r={compact ? 39 : 56}
            fill="#0d1320"
            stroke="rgba(200,155,60,.55)"
            strokeWidth="2"
          />
          <circle
            cx={compact ? 44 : 62}
            cy={compact ? 44 : 62}
            r={compact ? 28 : 42}
            fill="none"
            stroke="rgba(39,194,214,.18)"
            strokeWidth="1"
          />
          <path
            d={
              compact
                ? "M29 58 L35 30 L44 40 L53 30 L59 58 L51 52 L44 57 L37 52 Z"
                : "M41 81 L48 42 L62 56 L76 42 L83 81 L72 73 L62 80 L52 73 Z"
            }
            fill={state === "HARDLOCK" ? "#d64646" : "#c89b3c"}
            filter={
              state === "SYNTHESIZING"
                ? "url(#rz-glow-purple)"
                : state === "HARDLOCK"
                ? "url(#rz-glow-red)"
                : "url(#rz-glow-gold)"
            }
          />
          {!compact && (
            <text
              x="62"
              y="112"
              textAnchor="middle"
              fill="rgba(231,236,245,.72)"
              fontSize="10"
              letterSpacing="2"
            >
              RESONANCE
            </text>
          )}
        </g>

        {showTitle && !compact && (
          <text
            x={centerX}
            y="48"
            textAnchor="middle"
            fill="rgba(231,236,245,.72)"
            fontSize="14"
            letterSpacing="4"
          >
            RESONANCE ENGINE
          </text>
        )}

        {showFooter && !compact && (
          <text
            x={centerX}
            y={height - 36}
            textAnchor="middle"
            fill="rgba(200,155,60,.84)"
            fontSize="12"
            letterSpacing="3"
          >
            SYSTEM CONVERGENCE {overall}%
          </text>
        )}
      </svg>
    </div>
  );
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function polarToCartesian(
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
  angleInDegrees: number
) {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180;
  return {
    x: centerX + radiusX * Math.cos(angleInRadians),
    y: centerY + radiusY * Math.sin(angleInRadians),
  };
}

function describeEllipseArc(
  x: number,
  y: number,
  radiusX: number,
  radiusY: number,
  startAngle: number,
  endAngle: number
) {
  const start = polarToCartesian(x, y, radiusX, radiusY, endAngle);
  const end = polarToCartesian(x, y, radiusX, radiusY, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";

  return [
    "M",
    start.x,
    start.y,
    "A",
    radiusX,
    radiusY,
    0,
    largeArcFlag,
    0,
    end.x,
    end.y,
  ].join(" ");
}

function renderGearEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  count: number,
  toothDepth: number,
  stroke: string
) {
  const lines = [];
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count;
    const x1 = cx + Math.cos(a) * rx;
    const y1 = cy + Math.sin(a) * ry;
    const x2 = cx + Math.cos(a) * (rx + toothDepth);
    const y2 = cy + Math.sin(a) * (ry + toothDepth * 0.38);
    lines.push(
      <line
        key={i}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={stroke}
        strokeWidth="1.1"
      />
    );
  }
  return <g>{lines}</g>;
}

function renderTicks(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  count: number,
  stroke: string
) {
  const lines = [];
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count;
    const x1 = cx + Math.cos(a) * (rx - 5);
    const y1 = cy + Math.sin(a) * (ry - 2);
    const x2 = cx + Math.cos(a) * (rx - 12);
    const y2 = cy + Math.sin(a) * (ry - 5);
    lines.push(
      <line
        key={i}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={stroke}
        strokeWidth="1"
      />
    );
  }
  return <g>{lines}</g>;
}
