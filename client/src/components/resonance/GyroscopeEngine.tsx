import { useMemo, useEffect } from "react";
import type { CircularProtocolEngineProps, PhaseTimelineEntry, PhaseState } from "./wheelTypes";
import type { ConeTier } from "./coneConfig";
import { useWheelState } from "./wheelState";
import { classifyPhase } from "./wheelMath";
import wolfSigilPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";

const C = 160;

const RING_DEFS = [
  { key: "READING",   r: 148, w: 10, speed: 20, cw: true,  color: "#00e5ff", glow: "rgba(0,229,255,0.65)" },
  { key: "ANALYSIS",  r: 116, w: 9,  speed: 14, cw: false, color: "#36d7b7", glow: "rgba(54,215,183,0.65)" },
  { key: "STRUCTURE", r: 86,  w: 8,  speed: 9,  cw: true,  color: "#4dd0e1", glow: "rgba(77,208,225,0.65)" },
  { key: "QUALITY",   r: 60,  w: 7,  speed: 7,  cw: false, color: "#f59e0b", glow: "rgba(245,158,11,0.65)" },
  { key: "PSYCH",     r: 36,  w: 5.5, speed: 5, cw: true,  color: "#a855f7", glow: "rgba(168,85,247,0.65)" },
] as const;

function pt(angleDeg: number, r: number): [number, number] {
  const a = angleDeg * (Math.PI / 180);
  return [+(C + r * Math.cos(a)).toFixed(2), +(C + r * Math.sin(a)).toFixed(2)];
}

function arcPath(r: number, a1Deg: number, a2Deg: number, sweep: 0 | 1): string {
  const [x1, y1] = pt(a1Deg, r);
  const [x2, y2] = pt(a2Deg, r);
  const span = Math.abs(a2Deg - a1Deg);
  const large = span > 180 ? 1 : 0;
  return `M ${x1} ${y1} A ${r} ${r} 0 ${large} ${sweep} ${x2} ${y2}`;
}

const STEP_ARC  = arcPath(148, 238, 302, 1);
const ETA_ARC   = arcPath(86,  218, 322, 1);

function fmtTime(s: number): string {
  if (!Number.isFinite(s) || s < 0) return "--:--";
  const r = Math.round(s);
  return `${String(Math.floor(r / 60)).padStart(2, "0")}:${String(r % 60).padStart(2, "0")}`;
}

function computeRingState(
  category: string,
  phaseTimeline: PhaseTimelineEntry[],
  getState: (n: number) => PhaseState,
  activePhaseNum: number | null,
  synthesizing: boolean,
): { state: ConeTier["state"]; progress: number; hasPhases: boolean } {
  const phases = phaseTimeline
    .filter(p => p.state !== "skipped")
    .filter(p => classifyPhase(p.phaseNumber, p.label ?? `P${p.phaseNumber}`, p.phaseId) === category)
    .map(p => p.phaseNumber);

  if (phases.length === 0) return { state: "pending", progress: 0, hasPhases: false };

  const done     = phases.filter(n => getState(n) === "complete").length;
  const isActive = !synthesizing && activePhaseNum !== null && phases.includes(activePhaseNum);
  const hasRetry  = phases.some(n => getState(n) === "retry");
  const hasHardlock = phases.some(n => getState(n) === "hardlock");
  const progress  = done / phases.length;

  let state: ConeTier["state"];
  if (hasHardlock)          state = "hardlock";
  else if (hasRetry)        state = "retry";
  else if (isActive)        state = "active";
  else if (done === phases.length) state = "complete";
  else                      state = "pending";

  return { state, progress, hasPhases: true };
}

export function GyroscopeEngine({
  phaseTimeline, runState, completedCount, size = 320, onCenterClick,
  synthesizing = false, elapsedSeconds, etaSecs, onTiersChange, onRegisterFocusTier,
}: CircularProtocolEngineProps) {
  const isThumbnail = size <= 120;

  const { TOTAL, getState, activePhaseNum } = useWheelState(phaseTimeline, runState, completedCount);

  const isRunning   = runState === "running";
  const isComplete  = runState === "completed" || runState === "completed_with_errors";
  const isHardlocked = runState === "hardlocked" || runState === "hardlocked_reviewable";
  const synthesisPassed = isComplete;

  const ringStates = useMemo(() =>
    RING_DEFS.map(rd =>
      computeRingState(rd.key, phaseTimeline, getState, activePhaseNum, synthesizing)),
    [phaseTimeline, getState, activePhaseNum, synthesizing],
  );

  const syntheticTiers = useMemo((): ConeTier[] =>
    RING_DEFS.map((rd, i) => {
      const rs = ringStates[i];
      return {
        index: i, total: RING_DEFS.length,
        label: rd.key, categoryName: rd.key,
        color: rd.color, glow: rd.glow,
        dim: rd.glow.replace("0.65", "0.10"),
        progress: rs.progress, state: rs.state, phaseCount: 0,
      };
    }),
    [ringStates],
  );

  useEffect(() => { onTiersChange?.(syntheticTiers); }, [syntheticTiers, onTiersChange]);
  useEffect(() => { onRegisterFocusTier?.(() => {}); }, [onRegisterFocusTier]);

  const elapsedLabel = (elapsedSeconds !== undefined && elapsedSeconds > 0) ? fmtTime(elapsedSeconds) : null;
  const etaLabel = etaSecs === "imminent" ? "~0:15"
    : etaSecs === "calculating" ? "…"
    : (typeof etaSecs === "number" && etaSecs > 0) ? `~${fmtTime(etaSecs)}`
    : null;

  const totalPhases = TOTAL || 1;
  const stepLabel = synthesizing
    ? `${totalPhases}/${totalPhases} SYNTH`
    : isRunning
    ? `${Math.min(completedCount + 1, totalPhases)} / ${totalPhases}`
    : isComplete
    ? `${totalPhases} / ${totalPhases}`
    : null;

  const timeLabel = elapsedLabel
    ? (etaLabel ? `${elapsedLabel}  ${etaLabel}` : elapsedLabel)
    : null;

  const wolfRingColor  = isHardlocked ? "#dc2626" : "#00e5ff";
  const wolfRingOpacity = isHardlocked ? 0.85 : isComplete ? 0.90 : isRunning ? 0.72 : 0.38;
  const wolfImgOpacity  = isComplete ? 1.0 : isRunning ? 0.88 : 0.55;

  return (
    <svg
      viewBox="0 0 320 320"
      width={size}
      height={size}
      data-testid="gyroscope-engine"
      style={{ overflow: "visible", display: "block" }}
    >
      <defs>
        <filter id="ge-soft" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="2.5" result="b" />
          <feComposite in="SourceGraphic" in2="b" operator="over" />
        </filter>
        <filter id="ge-active" x="-70%" y="-70%" width="240%" height="240%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="b" />
          <feComposite in="SourceGraphic" in2="b" operator="over" />
        </filter>
        <filter id="ge-wolf" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur in="SourceGraphic" stdDeviation={isComplete ? 16 : isRunning ? 10 : 6} result="b" />
          <feComposite in="SourceGraphic" in2="b" operator="over" />
        </filter>
        <clipPath id="ge-wolf-clip">
          <circle cx={C} cy={C} r={22} />
        </clipPath>
        <radialGradient id="ge-ambient" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#00e5ff" stopOpacity={isRunning ? "0.07" : "0.03"} />
          <stop offset="100%" stopColor="#00e5ff" stopOpacity="0" />
        </radialGradient>
        <path id="ge-step-arc" d={STEP_ARC} />
        <path id="ge-eta-arc"  d={ETA_ARC}  />
      </defs>

      <circle cx={C} cy={C} r={155} fill="url(#ge-ambient)" />

      {RING_DEFS.map((ring, i) => {
        const rs = ringStates[i];
        const isActive       = rs.state === "active";
        const isRingComplete = rs.state === "complete";
        const isRingPending  = !rs.hasPhases || rs.state === "pending";
        const isWobble       = rs.state === "retry" || rs.state === "hardlock";
        const slowing        = isActive && rs.progress > 0.75;
        const dur            = slowing ? ring.speed * 1.8 : ring.speed;
        const c              = ring.color;

        const bodyOpacity = isRingComplete ? 0.72 : isActive ? 1.0 : isRingPending ? 0.05 : 0.30;
        const glowFilter  = isActive ? "url(#ge-active)" : isRingComplete ? "url(#ge-soft)" : undefined;

        const outerClass = [
          "gyro-eng-ring",
          ring.cw ? "gyro-eng-cw" : "gyro-eng-ccw",
          isRingComplete || (isRingPending && !isRunning && !isComplete) ? "gyro-eng-paused" : "",
        ].filter(Boolean).join(" ");

        const perim  = 2 * Math.PI * ring.r;
        const dashOff = perim * (1 - Math.min(rs.progress, 1));

        return (
          <g key={ring.key}>
            {/* Outer group: handles CW/CCW rotation (and pause when complete/pending) */}
            <g
              className={outerClass}
              style={{ "--gyro-dur": `${dur}s` } as React.CSSProperties}
            >
              {/* Inner group: handles wobble for retry/hardlock — composes with outer rotation */}
              <g className={isWobble ? "gyro-eng-wobble" : ""}>
              {/* Shadow depth band */}
              <circle cx={C} cy={C} r={ring.r}
                fill="none" stroke={c}
                strokeWidth={ring.w + 5}
                strokeOpacity={isActive ? 0.10 : 0.03}
              />
              {/* Ring body */}
              <circle cx={C} cy={C} r={ring.r}
                fill="none" stroke={c}
                strokeWidth={ring.w}
                strokeOpacity={bodyOpacity}
                filter={glowFilter}
              />
              {/* Inner bevel seam */}
              <circle cx={C} cy={C} r={ring.r - ring.w * 0.38}
                fill="none" stroke={c}
                strokeWidth={1.0}
                strokeOpacity={isRingComplete ? 0.20 : isActive ? 0.32 : 0.06}
              />
              {/* Outer thin edge */}
              <circle cx={C} cy={C} r={ring.r + ring.w * 0.38}
                fill="none" stroke={c}
                strokeWidth={0.7}
                strokeOpacity={isRingComplete ? 0.16 : isActive ? 0.24 : 0.03}
              />
              {/* Tick marks */}
              {!isThumbnail && Array.from({ length: 12 }, (_, t) => {
                const a = (t / 12) * 2 * Math.PI;
                const r1 = ring.r + ring.w * 0.55, r2 = ring.r + ring.w * 0.95;
                return (
                  <line key={t}
                    x1={C + r1 * Math.cos(a)} y1={C + r1 * Math.sin(a)}
                    x2={C + r2 * Math.cos(a)} y2={C + r2 * Math.sin(a)}
                    stroke={c} strokeWidth={1.0}
                    strokeOpacity={isActive ? 0.38 : isRingComplete ? 0.22 : 0.08}
                  />
                );
              })}
              {/* Progress arc (active only, spins with ring) */}
              {isActive && rs.progress > 0 && (
                <circle cx={C} cy={C} r={ring.r}
                  fill="none" stroke={c}
                  strokeWidth={ring.w * 1.25}
                  strokeOpacity={0.88}
                  strokeDasharray={`${perim.toFixed(2)} ${perim.toFixed(2)}`}
                  strokeDashoffset={dashOff.toFixed(2)}
                  filter="url(#ge-active)"
                  style={{ transition: "stroke-dashoffset 0.92s cubic-bezier(0.4,0,0.2,1)" }}
                />
              )}
              </g>
            </g>

            {/* Lock seam — static, non-rotating */}
            {isRingComplete && (
              <circle cx={C} cy={C} r={ring.r * 1.025}
                fill="none" stroke={c}
                strokeWidth={1.5}
                strokeOpacity={0.55}
                filter="url(#ge-soft)"
              />
            )}
          </g>
        );
      })}

      {/* ── Telemetry arcs (static, never rotate) ── */}
      {!isThumbnail && isRunning && stepLabel && (
        <text
          fontFamily="'Orbitron', monospace"
          fontSize={7.5}
          letterSpacing={2}
          fill="#00e5ff"
          fillOpacity={0.72}
        >
          <textPath href="#ge-step-arc" startOffset="50%" textAnchor="middle">
            {stepLabel}
          </textPath>
        </text>
      )}
      {!isThumbnail && timeLabel && (
        <text
          fontFamily="'Orbitron', monospace"
          fontSize={6.5}
          letterSpacing={1.5}
          fill="#4dd0e1"
          fillOpacity={0.62}
        >
          <textPath href="#ge-eta-arc" startOffset="50%" textAnchor="middle">
            {timeLabel}
          </textPath>
        </text>
      )}

      {/* ── Wolf center ── */}
      {/* Outer ambient glow */}
      <circle cx={C} cy={C} r={26}
        fill="#00e5ff"
        fillOpacity={isComplete ? 0.18 : isRunning ? 0.10 : 0.04}
        filter="url(#ge-wolf)"
      />
      {/* Hub border ring */}
      <circle cx={C} cy={C} r={24}
        fill="none"
        stroke={wolfRingColor}
        strokeWidth={2}
        strokeOpacity={wolfRingOpacity}
        filter="url(#ge-soft)"
      />
      {/* Wolf image */}
      <image
        href={wolfSigilPath}
        x={C - 22} y={C - 22}
        width={44} height={44}
        clipPath="url(#ge-wolf-clip)"
        preserveAspectRatio="xMidYMid slice"
        style={{ opacity: wolfImgOpacity, cursor: onCenterClick ? "pointer" : "default" }}
        onClick={onCenterClick}
        data-testid="engine-sigil"
      />
      {/* Inner hub ring */}
      <circle cx={C} cy={C} r={13}
        fill="none" stroke="#00e5ff"
        strokeWidth={0.8}
        strokeOpacity={isComplete ? 0.48 : 0.18}
      />

      {/* Thumbnail status text */}
      {isThumbnail && (
        <text
          x={C} y={C + 38}
          textAnchor="middle"
          fontFamily="monospace"
          fontSize={7.5}
          fill="#00e5ff"
          fillOpacity={0.55}
        >
          {synthesizing
            ? "SYNTH"
            : isComplete
            ? `${totalPhases}/${totalPhases}`
            : isRunning
            ? `${completedCount}/${totalPhases}`
            : "READY"}
        </text>
      )}

      {/* Screen reader */}
      <title>
        {synthesizing
          ? "Synthesizing"
          : isComplete
          ? "Analysis complete"
          : isRunning
          ? `Step ${completedCount} of ${TOTAL}`
          : "Ready"}
      </title>

      {/* SR live region (visually hidden but accessible) */}
      <text x="-9999" y="-9999" aria-live="polite">
        {synthesizing
          ? `Step ${TOTAL + 1} of ${TOTAL + 1}. Synthesizing.`
          : `Step ${isRunning ? Math.min(completedCount + 1, TOTAL) : completedCount} of ${TOTAL}. Status: ${isComplete ? "Complete" : isRunning ? "Running" : "Ready"}.`}
      </text>
    </svg>
  );
}

export default GyroscopeEngine;
