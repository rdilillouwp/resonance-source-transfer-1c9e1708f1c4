import { useMemo, useEffect } from "react";
import type { CircularProtocolEngineProps, PhaseTimelineEntry, PhaseState } from "./wheelTypes";
import type { ConeTier } from "./coneConfig";
import { useWheelState } from "./wheelState";
import { classifyPhase } from "./wheelMath";
import { CenterCoreHTML } from "./CenterCore";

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

function segmentColor(
  phaseState: PhaseState,
  isPhaseActive: boolean,
  ringColor: string,
): { color: string; opacity: number } {
  if (phaseState === "hardlock") return { color: "#dc2626", opacity: 0.90 };
  if (phaseState === "retry")    return { color: "#dc2626", opacity: 0.75 };
  if (isPhaseActive || phaseState === "processing") return { color: ringColor, opacity: 0.95 };
  if (phaseState === "complete") return { color: ringColor, opacity: 0.72 };
  return { color: ringColor, opacity: 0.08 };
}

function labelOpacity(phaseState: PhaseState, isPhaseActive: boolean): number {
  if (isPhaseActive || phaseState === "processing") return 1.0;
  if (phaseState === "complete") return 0.42;
  return 0.10;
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

  const ringStates = useMemo(() =>
    RING_DEFS.map(rd =>
      computeRingState(rd.key, phaseTimeline, getState, activePhaseNum, synthesizing)),
    [phaseTimeline, getState, activePhaseNum, synthesizing],
  );

  // Per-ring phase lists for segment rendering
  const ringPhaseData = useMemo(() =>
    RING_DEFS.map(rd =>
      phaseTimeline
        .filter(p => p.state !== "skipped")
        .filter(p => classifyPhase(p.phaseNumber, p.label ?? `P${p.phaseNumber}`, p.phaseId) === rd.key)
    ),
    [phaseTimeline],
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

  // Normalize runState for CenterCoreHTML — maps variant states to the base style bucket
  const coreRunState = runState === "completed_with_errors" ? "completed"
    : runState === "hardlocked_reviewable" ? "hardlocked"
    : runState;

  // CenterCoreHTML sizing: SIGIL_RADIUS=95, so rendered width = 95*2*scale = 190*scale
  // Target wolf diameter matches original SVG clip circle r=22 → diameter 44px at size=320
  const wolfDiameter = size * (44 / 320);
  const wolfScale    = wolfDiameter / 190;

  return (
    <div
      style={{ position: "relative", width: size, height: size, display: "inline-block" }}
      data-testid="gyroscope-engine"
    >
      <svg
        viewBox="0 0 320 320"
        width={size}
        height={size}
        style={{ overflow: "visible", display: "block", position: "absolute", inset: 0 }}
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
          <filter id="ge-seg-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="3" result="b" />
            <feComposite in="SourceGraphic" in2="b" operator="over" />
          </filter>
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
          const phases = ringPhaseData[i];
          const N = phases.length;
          const isActive       = rs.state === "active";
          const isRingComplete = rs.state === "complete";
          const isRingPending  = !rs.hasPhases || rs.state === "pending";
          const isWobble       = rs.state === "retry" || rs.state === "hardlock";
          const slowing        = isActive && rs.progress > 0.75;
          const dur            = slowing ? ring.speed * 1.8 : ring.speed;
          const c              = ring.color;

          const bodyOpacity = N > 0 ? 0 : (isRingComplete ? 0.72 : isActive ? 1.0 : isRingPending ? 0.05 : 0.30);
          const glowFilter  = isActive ? "url(#ge-active)" : isRingComplete ? "url(#ge-soft)" : undefined;

          const outerClass = [
            "gyro-eng-ring",
            ring.cw ? "gyro-eng-cw" : "gyro-eng-ccw",
            isRingComplete || (isRingPending && !isRunning && !isComplete) ? "gyro-eng-paused" : "",
          ].filter(Boolean).join(" ");

          const perim  = 2 * Math.PI * ring.r;
          const dashOff = perim * (1 - Math.min(rs.progress, 1));

          // Segment angles: start from top (-90°), divide 360° evenly
          const segSpan = N > 0 ? 360 / N : 360;
          const segGap  = N > 1 ? 1.5 : 0;

          // Label font size scales slightly with ring radius
          const lblSize = Math.max(3.2, Math.min(5, ring.r * 0.038));

          return (
            <g key={ring.key}>
              {/* Outer group: CW/CCW rotation */}
              <g
                className={outerClass}
                style={{ "--gyro-dur": `${dur}s` } as React.CSSProperties}
              >
                {/* Inner group: wobble for retry/hardlock */}
                <g className={isWobble ? "gyro-eng-wobble" : ""}>

                  {/* Shadow depth band */}
                  <circle cx={C} cy={C} r={ring.r}
                    fill="none" stroke={c}
                    strokeWidth={ring.w + 5}
                    strokeOpacity={isActive ? 0.10 : 0.03}
                  />

                  {/* Ring body — only shown when no phases to divide */}
                  {bodyOpacity > 0 && (
                    <>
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
                    </>
                  )}

                  {/* Per-phase arc segments (inside rotating group) */}
                  {N > 0 && phases.map((phase, si) => {
                    const a1 = si * segSpan - 90 + segGap / 2;
                    const a2 = (si + 1) * segSpan - 90 - segGap / 2;
                    const phaseState = getState(phase.phaseNumber);
                    const isPhaseActive = phase.phaseNumber === activePhaseNum;
                    const { color: sc, opacity: so } = segmentColor(phaseState, isPhaseActive, c);
                    const useGlow = isPhaseActive || phaseState === "processing";
                    return (
                      <path key={phase.phaseNumber}
                        d={arcPath(ring.r, a1, a2, 1)}
                        fill="none"
                        stroke={sc}
                        strokeWidth={ring.w}
                        strokeOpacity={so}
                        filter={useGlow ? "url(#ge-seg-glow)" : undefined}
                        className={useGlow ? "gyro-eng-seg-active" : undefined}
                      />
                    );
                  })}

                  {/* Inner bevel seam over segments */}
                  {N > 0 && (
                    <circle cx={C} cy={C} r={ring.r - ring.w * 0.38}
                      fill="none" stroke={c}
                      strokeWidth={0.8}
                      strokeOpacity={isActive ? 0.28 : isRingComplete ? 0.16 : 0.05}
                    />
                  )}
                  {N > 0 && (
                    <circle cx={C} cy={C} r={ring.r + ring.w * 0.38}
                      fill="none" stroke={c}
                      strokeWidth={0.6}
                      strokeOpacity={isActive ? 0.20 : isRingComplete ? 0.12 : 0.03}
                    />
                  )}

                  {/* Tick dividers at segment boundaries (drawn over segments) */}
                  {N > 1 && phases.map((_, si) => {
                    const aDeg = si * segSpan - 90;
                    const aRad = aDeg * (Math.PI / 180);
                    const r1 = ring.r - ring.w * 0.7;
                    const r2 = ring.r + ring.w * 0.7;
                    return (
                      <line key={si}
                        x1={C + r1 * Math.cos(aRad)} y1={C + r1 * Math.sin(aRad)}
                        x2={C + r2 * Math.cos(aRad)} y2={C + r2 * Math.sin(aRad)}
                        stroke="#060b14"
                        strokeWidth={1.8}
                        strokeOpacity={0.9}
                      />
                    );
                  })}

                  {/* Generic tick marks (no phases) */}
                  {!isThumbnail && N === 0 && Array.from({ length: 12 }, (_, t) => {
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

                  {/* Progress arc (active only, spins with ring, only when no phase segments) */}
                  {isActive && N === 0 && rs.progress > 0 && (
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

              {/* Static phase labels — outside rotating group, always readable */}
              {!isThumbnail && N > 0 && phases.map((phase, si) => {
                const midDeg = (si + 0.5) * segSpan - 90;
                const [lx, ly] = pt(midDeg, ring.r);
                const phaseState = getState(phase.phaseNumber);
                const isPhaseActive = phase.phaseNumber === activePhaseNum;
                const lo = labelOpacity(phaseState, isPhaseActive);
                const lbl = (phase.label ?? `P${phase.phaseNumber}`).toUpperCase();
                // Tangential: rotate so text runs along the arc
                const textRot = midDeg + 90;
                return (
                  <text key={phase.phaseNumber}
                    x={lx} y={ly}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontFamily="'Orbitron', 'JetBrains Mono', monospace"
                    fontSize={lblSize}
                    letterSpacing={0.6}
                    fill={ring.color}
                    fillOpacity={lo}
                    transform={`rotate(${textRot.toFixed(1)}, ${lx}, ${ly})`}
                    style={isPhaseActive ? { filter: `drop-shadow(0 0 2px ${ring.color})` } : undefined}
                  >
                    {lbl}
                  </text>
                );
              })}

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

        {/* ── Wolf center hub (SVG rings only — image is HTML overlay) ── */}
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

      {/* ── Wolf sigil — HTML overlay via CenterCoreHTML, always reliable ── */}
      <div style={{
        position: "absolute",
        left: "50%",
        top: "50%",
        transform: "translate(-50%, -50%)",
        zIndex: 10,
      }}>
        <CenterCoreHTML
          runState={coreRunState}
          scale={wolfScale}
          sigilPulse={false}
          torquePulse={false}
          heartbeat={0}
          onCenterClick={onCenterClick}
          isThumbnail={isThumbnail}
        />
      </div>
    </div>
  );
}

export default GyroscopeEngine;
