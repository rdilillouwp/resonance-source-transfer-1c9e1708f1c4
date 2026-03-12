import wolfSigilPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";

type RunState = "idle" | "running" | "completed" | "hardlocked" | "error";
type PhaseState = "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped";

interface PhaseTimelineEntry {
  phaseNumber: number;
  state: PhaseState;
  retries?: number;
}

interface CircularProtocolEngineProps {
  phaseTimeline: PhaseTimelineEntry[];
  runState: RunState;
  completedCount: number;
  size?: number;
}

const PHASE_LABELS: Record<number, string> = {
  1: "LITERAL OBS", 2: "STRUCT INTERR", 3: "IDENTITY FRME", 4: "VOICE ALIGN",
  5: "SYMBOLIC SCAN", 6: "PATTERN RECOG", 7: "IDEOL AUDIT", 8: "TRUTH VERIFY",
  9: "CONTENT INTEG", 10: "CONTEXT MAP", 11: "DEPTH PROBE", 12: "NARRATIVE ARC",
  13: "AGENT PROFILE", 14: "RISK ASSESS", 15: "CANON CHECK", 16: "STRUCT VALID",
  17: "FINAL REVIEW", 18: "CERT PREP", 19: "HASH SIGN", 20: "OUTPUT SEAL", 21: "RELEASE GATE",
};

const ROMAN: Record<number, string> = {
  1: "I", 2: "II", 3: "III", 4: "IV", 5: "V", 6: "VI", 7: "VII",
  8: "VIII", 9: "IX", 10: "X", 11: "XI", 12: "XII", 13: "XIII",
  14: "XIV", 15: "XV", 16: "XVI", 17: "XVII", 18: "XVIII", 19: "XIX",
  20: "XX", 21: "XXI",
};

const TOTAL = 21;
const CX = 240;
const CY = 240;
const SIGIL_RADIUS = 72;

const OUTER_GEAR_OUTER_R = 232;
const OUTER_GEAR_INNER_R = 210;
const OUTER_TEETH = 36;

const PHASE_RING_OUTER_R = 202;
const PHASE_RING_INNER_R = 150;
const INNER_CORE_R = 144;

interface GearSpec {
  cx: number;
  cy: number;
  innerR: number;
  outerR: number;
  teeth: number;
  speed: number;
  material: "brass" | "steel" | "tungsten";
  hubR: number;
  holeCount: number;
}

const ANCHOR_GEAR: GearSpec = {
  cx: CX, cy: CY, innerR: 62, outerR: 85, teeth: 24,
  speed: 0.8, material: "brass", hubR: 10, holeCount: 8,
};

const MEDIUM_GEARS: GearSpec[] = (() => {
  const R = 100;
  const specs: GearSpec[] = [];
  const angles = [0, 60, 120, 180, 240, 300];
  const sizes: [number, number, number, "brass" | "steel" | "tungsten"][] = [
    [20, 30, 12, "steel"], [22, 32, 14, "brass"], [18, 27, 10, "tungsten"],
    [21, 31, 12, "steel"], [19, 28, 10, "brass"], [23, 33, 14, "tungsten"],
  ];
  angles.forEach((deg, i) => {
    const rad = (deg - 90) * Math.PI / 180;
    const [bR, tR, tc, mat] = sizes[i];
    specs.push({
      cx: CX + R * Math.cos(rad), cy: CY + R * Math.sin(rad),
      innerR: bR, outerR: tR, teeth: tc, speed: -1.2 - i * 0.15,
      material: mat, hubR: 6, holeCount: i % 2 === 0 ? 5 : 4,
    });
  });
  return specs;
})();

const MICRO_GEARS: GearSpec[] = (() => {
  const R = 122;
  const specs: GearSpec[] = [];
  const angles = [30, 90, 150, 210, 270, 330];
  angles.forEach((deg, i) => {
    const rad = (deg - 90) * Math.PI / 180;
    const mat: ("brass" | "steel" | "tungsten")[] = ["tungsten", "steel", "brass", "tungsten", "brass", "steel"];
    specs.push({
      cx: CX + R * Math.cos(rad), cy: CY + R * Math.sin(rad),
      innerR: 9 + (i % 3) * 2, outerR: 14 + (i % 3) * 3, teeth: 8 + (i % 3) * 2,
      speed: 2.5 + i * 0.3, material: mat[i], hubR: 3.5, holeCount: 0,
    });
  });
  return specs;
})();

const SAT_ANGLES = [40, 160, 280];
const SAT_DIST = 250;
const SAT_SPECS: [number, number, number, "brass" | "steel"][] = [
  [32, 46, 16, "brass"], [28, 40, 14, "steel"], [30, 43, 14, "brass"],
];

const DEEP_SPECS: GearSpec[] = [
  { cx: 180, cy: 180, innerR: 40, outerR: 54, teeth: 18, speed: 0.25, material: "tungsten", hubR: 8, holeCount: 6 },
  { cx: 305, cy: 285, innerR: 36, outerR: 48, teeth: 16, speed: -0.3, material: "tungsten", hubR: 7, holeCount: 5 },
  { cx: 240, cy: 315, innerR: 28, outerR: 38, teeth: 12, speed: 0.35, material: "tungsten", hubR: 6, holeCount: 4 },
  { cx: 170, cy: 300, innerR: 22, outerR: 30, teeth: 10, speed: -0.4, material: "tungsten", hubR: 5, holeCount: 3 },
];

function buildGearPath(cx: number, cy: number, innerR: number, outerR: number, toothCount: number): string {
  const parts: string[] = [];
  const step = (2 * Math.PI) / toothCount;
  const toothW = step * 0.38;
  const tipW = toothW * 0.55;
  for (let i = 0; i < toothCount; i++) {
    const base = i * step - Math.PI / 2;
    const b1 = base - toothW, t1 = base - tipW, t2 = base + tipW, b2 = base + toothW;
    const pts = [
      [cx + innerR * Math.cos(b1), cy + innerR * Math.sin(b1)],
      [cx + outerR * Math.cos(t1), cy + outerR * Math.sin(t1)],
      [cx + outerR * Math.cos(t2), cy + outerR * Math.sin(t2)],
      [cx + innerR * Math.cos(b2), cy + innerR * Math.sin(b2)],
    ];
    if (i === 0) parts.push(`M ${pts[0][0]} ${pts[0][1]}`);
    else parts.push(`L ${pts[0][0]} ${pts[0][1]}`);
    parts.push(`L ${pts[1][0]} ${pts[1][1]}`, `L ${pts[2][0]} ${pts[2][1]}`, `L ${pts[3][0]} ${pts[3][1]}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

function getPhaseAngle(index: number): number {
  return (index / TOTAL) * 2 * Math.PI - Math.PI / 2;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

const GRAD_IDS: Record<string, string> = { brass: "matBrass", steel: "matSteel", tungsten: "matTungsten" };
const STROKE_COLORS: Record<string, string> = { brass: "#8B7330", steel: "#5A6570", tungsten: "#2E2E2E" };
const HIGHLIGHT_COLORS: Record<string, string> = { brass: "#F0E0B0", steel: "#C0CCD8", tungsten: "#606060" };

function Gear({ spec, rotation, pulseBrightness }: { spec: GearSpec; rotation: number; pulseBrightness: number }) {
  const path = useMemo(() => buildGearPath(0, 0, spec.innerR, spec.outerR, spec.teeth), [spec.innerR, spec.outerR, spec.teeth]);
  const rot = (rotation * spec.speed) % 360;
  const grad = GRAD_IDS[spec.material];
  const stroke = STROKE_COLORS[spec.material];
  const highlight = HIGHLIGHT_COLORS[spec.material];

  const spokes = useMemo(() => {
    const count = Math.max(spec.holeCount, 4);
    return Array.from({ length: count }, (_, i) => {
      const a = (i / count) * 2 * Math.PI;
      return { x1: spec.hubR * Math.cos(a), y1: spec.hubR * Math.sin(a),
               x2: (spec.innerR - 2) * Math.cos(a), y2: (spec.innerR - 2) * Math.sin(a) };
    });
  }, [spec.hubR, spec.innerR, spec.holeCount]);

  const holes = useMemo(() => {
    if (spec.holeCount < 3 || spec.innerR < 16) return [];
    return Array.from({ length: spec.holeCount }, (_, i) => {
      const a = ((i + 0.5) / spec.holeCount) * 2 * Math.PI;
      const dist = spec.innerR * 0.62;
      return { cx: dist * Math.cos(a), cy: dist * Math.sin(a), r: spec.innerR * 0.14 };
    });
  }, [spec.innerR, spec.holeCount]);

  const machiningRings = useMemo(() => {
    if (spec.innerR < 18) return [];
    const rings = [];
    for (let r = spec.hubR + 4; r < spec.innerR - 4; r += 6) rings.push(r);
    return rings;
  }, [spec.innerR, spec.hubR]);

  return (
    <g style={{
      transform: `translate(${spec.cx}px, ${spec.cy}px) rotate(${rot}deg)`,
      transformOrigin: "0px 0px",
    }}>
      <path d={path} fill={`url(#${grad})`} stroke={stroke} strokeWidth="1.5" />
      <path d={path} fill="none" stroke={highlight} strokeWidth="0.4"
        strokeOpacity={0.15 + pulseBrightness * 0.15} />

      <circle cx={0} cy={0} r={spec.innerR}
        fill="none" stroke={stroke} strokeWidth="1.2" strokeOpacity="0.6" />

      {machiningRings.map((r, i) => (
        <circle key={`mr${i}`} cx={0} cy={0} r={r}
          fill="none" stroke={stroke} strokeWidth="0.3" strokeOpacity="0.2" />
      ))}

      {spokes.map((s, i) => (
        <line key={`sp${i}`} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2}
          stroke={stroke} strokeWidth="1.5" strokeOpacity="0.5" />
      ))}

      {holes.map((h, i) => (
        <circle key={`hl${i}`} cx={h.cx} cy={h.cy} r={h.r}
          fill="#080808" stroke={stroke} strokeWidth="0.5" strokeOpacity="0.4" />
      ))}

      <circle cx={0} cy={0} r={spec.hubR} fill={`url(#hubGrad)`} stroke={stroke} strokeWidth="1" />
      <circle cx={0} cy={0} r={spec.hubR * 0.45} fill="#121010" stroke={stroke} strokeWidth="0.8" />
      <line x1={-spec.hubR * 0.3} y1={0} x2={spec.hubR * 0.3} y2={0}
        stroke={highlight} strokeWidth="0.6" strokeOpacity="0.5" />
      <line x1={0} y1={-spec.hubR * 0.3} x2={0} y2={spec.hubR * 0.3}
        stroke={highlight} strokeWidth="0.6" strokeOpacity="0.5" />
    </g>
  );
}

interface Spark {
  id: number;
  gearIdx: number;
  angle: number;
  progress: number;
  radius: number;
}

interface TransferParticle { fromIdx: number; toIdx: number; startTime: number; }

export default function CircularProtocolEngine({
  phaseTimeline, runState, completedCount, size = 480
}: CircularProtocolEngineProps) {
  const scale = size / 480;

  const [rotation, setRotation] = useState(0);
  const [heartbeatPhase, setHeartbeatPhase] = useState(0);
  const [sparks, setSparks] = useState<Spark[]>([]);
  const sparkIdRef = useRef(0);
  const [haloDust, setHaloDust] = useState<{ id: number; angle: number; r: number; opacity: number; speed: number }[]>([]);

  const [transferParticle, setTransferParticle] = useState<TransferParticle | null>(null);
  const [particleProgress, setParticleProgress] = useState(0);
  const [ignitingIdx, setIgnitingIdx] = useState<number | null>(null);
  const prevCompletedRef = useRef<Set<number>>(new Set());
  const prevActiveRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const igniteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [torquePulse, setTorquePulse] = useState(false);
  const torqueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let prev = performance.now();
    const baseSpeed = runState === "running" ? 0.014 : runState === "completed" ? 0.004 : 0.006;

    const dust: typeof haloDust = Array.from({ length: 12 }, (_, i) => ({
      id: i, angle: (i / 12) * Math.PI * 2, r: OUTER_GEAR_OUTER_R + 12 + Math.random() * 18,
      opacity: 0.15 + Math.random() * 0.2, speed: 0.0003 + Math.random() * 0.0004,
    }));
    setHaloDust(dust);

    const frame = (now: number) => {
      const dt = now - prev;
      prev = now;
      setRotation(r => r + dt * baseSpeed);
      setHeartbeatPhase(p => (p + dt * 0.00056) % 1);

      setSparks(prev => {
        let next = prev.map(s => ({ ...s, progress: s.progress + dt * 0.0018 })).filter(s => s.progress < 1);
        if (Math.random() < (runState === "running" ? 0.025 : 0.008)) {
          const allGears = [...MEDIUM_GEARS, ...MICRO_GEARS];
          const gi = Math.floor(Math.random() * allGears.length);
          const g = allGears[gi];
          sparkIdRef.current++;
          next.push({
            id: sparkIdRef.current, gearIdx: gi,
            angle: Math.random() * Math.PI * 2,
            progress: 0, radius: g.outerR,
          });
        }
        return next;
      });

      setHaloDust(prev => prev.map(d => ({
        ...d, angle: d.angle + d.speed * dt,
        opacity: 0.08 + 0.12 * Math.sin(now * 0.001 + d.id),
      })));

      rafRef.current = requestAnimationFrame(frame);
    };
    rafRef.current = requestAnimationFrame(frame);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [runState]);

  useEffect(() => {
    const activePhase = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    const newActiveNum = activePhase ? activePhase.phaseNumber : null;
    if (newActiveNum !== null && newActiveNum !== prevActiveRef.current) {
      setTorquePulse(true);
      if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
      torqueTimerRef.current = setTimeout(() => setTorquePulse(false), 600);
    }
    prevActiveRef.current = newActiveNum;
  }, [phaseTimeline]);

  useEffect(() => {
    const currentCompleted = new Set(phaseTimeline.filter(p => p.state === "complete").map(p => p.phaseNumber));
    const newlyCompleted: number[] = [];
    currentCompleted.forEach(n => { if (!prevCompletedRef.current.has(n)) newlyCompleted.push(n); });
    prevCompletedRef.current = currentCompleted;
    if (newlyCompleted.length > 0) {
      setTorquePulse(true);
      if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
      torqueTimerRef.current = setTimeout(() => setTorquePulse(false), 600);
      if (!transferParticle) {
        const fromPhase = newlyCompleted[0];
        setTransferParticle({ fromIdx: fromPhase - 1, toIdx: fromPhase % TOTAL, startTime: performance.now() });
        setParticleProgress(0);
      }
    }
  }, [phaseTimeline]);

  useEffect(() => {
    if (!transferParticle) return;
    let raf: number;
    const animate = (now: number) => {
      const raw = Math.min((now - transferParticle.startTime) / 500, 1);
      setParticleProgress(raw);
      if (raw < 1) { raf = requestAnimationFrame(animate); }
      else {
        const toIdx = transferParticle.toIdx;
        setTransferParticle(null);
        setIgnitingIdx(toIdx);
        if (igniteTimerRef.current) clearTimeout(igniteTimerRef.current);
        igniteTimerRef.current = setTimeout(() => setIgnitingIdx(null), 400);
      }
    };
    raf = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(raf);
  }, [transferParticle]);

  useEffect(() => {
    return () => {
      if (igniteTimerRef.current) clearTimeout(igniteTimerRef.current);
      if (torqueTimerRef.current) clearTimeout(torqueTimerRef.current);
    };
  }, []);

  const phaseStateMap = useMemo(() => {
    const m = new Map<number, PhaseState>();
    phaseTimeline.forEach(p => m.set(p.phaseNumber, p.state));
    return m;
  }, [phaseTimeline]);

  const getPhaseState = useCallback((num: number): PhaseState => {
    return phaseStateMap.get(num) ?? "pending";
  }, [phaseStateMap]);

  const activePhaseNum = useMemo(() => {
    const entry = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    return entry ? entry.phaseNumber : null;
  }, [phaseTimeline]);

  const heartbeatPulse = Math.sin(heartbeatPhase * Math.PI * 2);
  const pulseIntensity = Math.max(0, heartbeatPulse);
  const pulseBright = pulseIntensity * (runState === "running" ? 0.5 : 0.2);

  const statusLabel = runState === "idle" || runState === "error" ? "DORMANT"
    : runState === "running" ? "EXECUTING"
    : runState === "completed" ? "CERTIFIED" : "HARDLOCKED";

  const statusColor = runState === "completed" ? "#D4AF37"
    : runState === "running" ? "#C9A84C"
    : runState === "hardlocked" ? "#8B0000" : "rgba(160,120,64,0.35)";

  const containerClass = runState === "idle" || runState === "error" ? "engine-idle-breathe" : "";

  const sigilStyle: React.CSSProperties = runState === "running"
    ? { filter: "brightness(1.05) saturate(1.2)" }
    : runState === "completed"
    ? { filter: "brightness(0.92) saturate(1.0) drop-shadow(0 0 10px rgba(184,134,11,0.4))" }
    : runState === "hardlocked"
    ? { filter: "brightness(0.4) saturate(0.15) drop-shadow(0 0 14px rgba(139,0,0,0.6))" }
    : { filter: "brightness(0.60) saturate(0.75)" };

  const sigilGlow = runState === "running"
    ? "0 0 36px rgba(255,191,0,0.45), 0 0 18px rgba(255,191,0,0.25), inset 0 0 20px rgba(0,0,0,0.5)"
    : runState === "completed"
    ? "0 0 22px rgba(184,134,11,0.38), inset 0 0 16px rgba(0,0,0,0.5)"
    : runState === "hardlocked"
    ? "0 0 24px rgba(139,0,0,0.50), inset 0 0 16px rgba(0,0,0,0.6)"
    : "0 0 12px rgba(139,115,85,0.08), inset 0 0 24px rgba(0,0,0,0.75)";

  const sigilBorder = runState === "running"
    ? "2px solid rgba(255,191,0,0.60)"
    : runState === "completed"
    ? "2px solid rgba(184,134,11,0.50)"
    : runState === "hardlocked"
    ? "2px solid rgba(139,0,0,0.55)"
    : "2px solid rgba(139,115,85,0.22)";

  let particleX = 0, particleY = 0;
  if (transferParticle) {
    const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
    const fromAngle = getPhaseAngle(transferParticle.fromIdx);
    let toAngle = getPhaseAngle(transferParticle.toIdx);
    if (toAngle <= fromAngle) toAngle += (2 * Math.PI) / TOTAL;
    const angle = fromAngle + (toAngle - fromAngle) * easeInOut(particleProgress);
    particleX = CX + midR * Math.cos(angle);
    particleY = CY + midR * Math.sin(angle);
  }

  const outerGearPath = useMemo(() => buildGearPath(CX, CY, OUTER_GEAR_INNER_R, OUTER_GEAR_OUTER_R, OUTER_TEETH), []);

  const allGears = [...MEDIUM_GEARS, ...MICRO_GEARS];
  const energyPulseR = SIGIL_RADIUS + 4;

  return (
    <div
      className={`relative flex items-center justify-center select-none ${containerClass}`}
      style={{ width: size, height: size }}
      data-testid="protocol-engine"
    >
      <svg width={size} height={size} viewBox="0 0 480 480" xmlns="http://www.w3.org/2000/svg"
        style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
        <defs>
          <filter id="glowAmber" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="glowDeep" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="glowSubtle" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="1.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="glowCrimson" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <filter id="shadowGear" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="1" dy="2" stdDeviation="2.5" floodColor="#000" floodOpacity="0.65" />
          </filter>
          <filter id="shadowDeep" x="-15%" y="-15%" width="130%" height="130%">
            <feDropShadow dx="0" dy="1" stdDeviation="1.5" floodColor="#000" floodOpacity="0.45" />
          </filter>
          <filter id="sparkGlow" x="-200%" y="-200%" width="500%" height="500%">
            <feGaussianBlur stdDeviation="2" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>

          <radialGradient id="matBrass" cx="38%" cy="32%" r="72%">
            <stop offset="0%" stopColor="#E0C870" />
            <stop offset="18%" stopColor="#D4B85C" />
            <stop offset="40%" stopColor="#B8982C" />
            <stop offset="65%" stopColor="#8B7330" />
            <stop offset="85%" stopColor="#6B5A28" />
            <stop offset="100%" stopColor="#4A3D1C" />
          </radialGradient>
          <radialGradient id="matSteel" cx="42%" cy="35%" r="68%">
            <stop offset="0%" stopColor="#9AAAB8" />
            <stop offset="20%" stopColor="#788898" />
            <stop offset="45%" stopColor="#5A6A78" />
            <stop offset="70%" stopColor="#3D4D58" />
            <stop offset="100%" stopColor="#252D35" />
          </radialGradient>
          <radialGradient id="matTungsten" cx="45%" cy="40%" r="60%">
            <stop offset="0%" stopColor="#4A4A4A" />
            <stop offset="30%" stopColor="#353535" />
            <stop offset="60%" stopColor="#252525" />
            <stop offset="100%" stopColor="#151515" />
          </radialGradient>
          <linearGradient id="hubGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#C9A84C" />
            <stop offset="50%" stopColor="#6B5A28" />
            <stop offset="100%" stopColor="#2E2512" />
          </linearGradient>
          <radialGradient id="phaseRingMetal" cx="50%" cy="50%" r="52%">
            <stop offset="0%" stopColor="#2A2620" />
            <stop offset="50%" stopColor="#1E1B17" />
            <stop offset="100%" stopColor="#141210" />
          </radialGradient>
          <radialGradient id="coreDark" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#0A0908" />
            <stop offset="70%" stopColor="#080706" />
            <stop offset="100%" stopColor="#060505" />
          </radialGradient>

          <clipPath id="innerCoreClip">
            <circle cx={CX} cy={CY} r={INNER_CORE_R} />
          </clipPath>
          <clipPath id="outerBounds">
            <circle cx={CX} cy={CY} r={238} />
          </clipPath>
        </defs>

        {/* === LAYER 0: DEEP BACKGROUND === */}
        <circle cx={CX} cy={CY} r={238} fill="#050404" />

        {/* === LAYER 1: DEEP GEARS (behind everything) === */}
        <g opacity="0.35" clipPath="url(#outerBounds)">
          {DEEP_SPECS.map((g, i) => (
            <Gear key={`deep${i}`} spec={g} rotation={rotation} pulseBrightness={pulseBright * 0.3} />
          ))}
        </g>

        {/* === LAYER 2: SATELLITE GEARS === */}
        {SAT_SPECS.map((sat, si) => {
          const aRad = (SAT_ANGLES[si] - 90) * Math.PI / 180;
          const spec: GearSpec = {
            cx: CX + SAT_DIST * Math.cos(aRad), cy: CY + SAT_DIST * Math.sin(aRad),
            innerR: sat[0], outerR: sat[1], teeth: sat[2],
            speed: -1.5 - si * 0.2, material: sat[3], hubR: 7, holeCount: 5,
          };
          return (
            <g key={`sat${si}`} filter="url(#shadowGear)">
              <Gear spec={spec} rotation={rotation} pulseBrightness={pulseBright * 0.4} />
            </g>
          );
        })}

        {/* === LAYER 3: OUTER GEAR RING === */}
        <g filter="url(#shadowGear)" style={{
          transformOrigin: `${CX}px ${CY}px`,
          transform: `rotate(${(rotation * 0.5) % 360}deg)`,
        }}>
          <path d={outerGearPath} fill="url(#matBrass)" stroke="#6B5A28" strokeWidth="1.8" />
          <path d={outerGearPath} fill="none" stroke="#E0C870" strokeWidth="0.35" strokeOpacity={0.12 + pulseBright * 0.1} />
          <circle cx={CX} cy={CY} r={OUTER_GEAR_INNER_R} fill="none" stroke="#8B7330" strokeWidth="2" strokeOpacity="0.6" />
          <circle cx={CX} cy={CY} r={OUTER_GEAR_INNER_R + 1} fill="none" stroke="#4A3D1C" strokeWidth="0.5" strokeOpacity="0.3" />

          {Array.from({ length: 12 }, (_, i) => {
            const a = (i / 12) * 2 * Math.PI - Math.PI / 2;
            const midR = (OUTER_GEAR_INNER_R + OUTER_GEAR_OUTER_R) / 2;
            return (
              <g key={`riv${i}`}>
                <circle cx={CX + midR * Math.cos(a)} cy={CY + midR * Math.sin(a)}
                  r={3} fill="#3D3118" stroke="#8B7330" strokeWidth="0.8" />
                <circle cx={CX + midR * Math.cos(a)} cy={CY + midR * Math.sin(a)}
                  r={1.2} fill="#6B5A28" />
              </g>
            );
          })}
        </g>

        {/* === LAYER 4: PHASE CHRONOMETER === */}
        <circle cx={CX} cy={CY} r={PHASE_RING_OUTER_R}
          fill="url(#phaseRingMetal)" stroke="#6B5A28" strokeWidth="1.5" strokeOpacity="0.5" />
        <circle cx={CX} cy={CY} r={PHASE_RING_INNER_R}
          fill="none" stroke="#6B5A28" strokeWidth="1.2" strokeOpacity="0.4" />

        {Array.from({ length: 84 }, (_, i) => {
          const a = (i / 84) * 2 * Math.PI - Math.PI / 2;
          const major = i % 4 === 0;
          return (
            <line key={`tk${i}`}
              x1={CX + (PHASE_RING_OUTER_R - 3) * Math.cos(a)}
              y1={CY + (PHASE_RING_OUTER_R - 3) * Math.sin(a)}
              x2={CX + (PHASE_RING_OUTER_R - (major ? 10 : 5)) * Math.cos(a)}
              y2={CY + (PHASE_RING_OUTER_R - (major ? 10 : 5)) * Math.sin(a)}
              stroke="#8B7330" strokeWidth={major ? 0.7 : 0.3}
              strokeOpacity={major ? 0.45 : 0.2} />
          );
        })}

        {/* Phase segments */}
        {Array.from({ length: TOTAL }, (_, i) => {
          const a1 = getPhaseAngle(i);
          const a2 = getPhaseAngle(i + 1);
          const midA = (a1 + a2) / 2;
          const num = i + 1;
          const state = getPhaseState(num);
          const isActive = state === "processing" || state === "retry";
          const isComplete = state === "complete";
          const isError = state === "hardlock";
          const isSkipped = state === "skipped";
          const isIgniting = ignitingIdx === i;

          const gap = 0.006;
          const sa1 = a1 + gap, sa2 = a2 - gap;
          const oR = PHASE_RING_OUTER_R - 2, iR = PHASE_RING_INNER_R + 2;
          const segPath = `M ${CX + oR * Math.cos(sa1)} ${CY + oR * Math.sin(sa1)} A ${oR} ${oR} 0 0 1 ${CX + oR * Math.cos(sa2)} ${CY + oR * Math.sin(sa2)} L ${CX + iR * Math.cos(sa2)} ${CY + iR * Math.sin(sa2)} A ${iR} ${iR} 0 0 0 ${CX + iR * Math.cos(sa1)} ${CY + iR * Math.sin(sa1)} Z`;

          let segFill = "transparent", segOp = 0;
          if (isActive) { segFill = "#D4AF37"; segOp = 0.14 + pulseBright * 0.08; }
          if (isComplete) { segFill = "#C9A84C"; segOp = 0.07; }
          if (isError) { segFill = "#8B0000"; segOp = 0.12; }
          if (isIgniting) { segFill = "#D4AF37"; segOp = 0.22; }

          const labelR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 + 6;
          const lx = CX + labelR * Math.cos(midA), ly = CY + labelR * Math.sin(midA);
          const deg = (midA * 180) / Math.PI;
          const flip = deg > 90 || deg < -90;
          const textRot = flip ? deg + 180 : deg;

          const subR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 - 8;
          const sx = CX + subR * Math.cos(midA), sy = CY + subR * Math.sin(midA);

          const indR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2 - 20;
          const ix = CX + indR * Math.cos(midA), iy = CY + indR * Math.sin(midA);

          let etchCol = "#6B5A28", etchOp = 0.4, etchW = 0.7;
          if (isActive) { etchCol = "#D4AF37"; etchOp = 0.85; etchW = 1.5; }
          if (isComplete) { etchCol = "#C9A84C"; etchOp = 0.6; etchW = 0.9; }
          if (isError) { etchCol = "#8B0000"; etchOp = 0.7; etchW = 1.2; }

          const nearActive = activePhaseNum !== null &&
            (Math.abs(num - activePhaseNum) <= 1 || (activePhaseNum === 1 && num === 21) || (activePhaseNum === 21 && num === 1));
          if (nearActive && !isActive) { etchCol = "#D4AF37"; etchOp = 0.3; }

          return (
            <g key={`ph${num}`}>
              {segOp > 0 && (
                <path d={segPath} fill={segFill} fillOpacity={segOp}
                  filter={isActive || isIgniting ? "url(#glowAmber)" : undefined}
                  className={isActive ? "cog-active-segment" : ""} />
              )}

              {/* Light leak gap lines */}
              <line x1={CX + PHASE_RING_OUTER_R * Math.cos(a1)} y1={CY + PHASE_RING_OUTER_R * Math.sin(a1)}
                x2={CX + PHASE_RING_INNER_R * Math.cos(a1)} y2={CY + PHASE_RING_INNER_R * Math.sin(a1)}
                stroke={etchCol} strokeOpacity={etchOp} strokeWidth={etchW}
                filter={isActive || nearActive ? "url(#glowSubtle)" : undefined} />

              <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle"
                fontSize={isActive ? "9" : "7.5"} fontFamily="'Cinzel', 'Georgia', serif"
                fontWeight={isActive ? "700" : "500"}
                fill={isActive ? "#F0E0B0" : isComplete ? "#C9A84C" : isError ? "#8B0000" : isSkipped ? "#3D3425" : "#8B7330"}
                fillOpacity={isActive ? 1.0 : isComplete ? 0.8 : isSkipped ? 0.2 : 0.55}
                letterSpacing="0.8"
                transform={`rotate(${textRot}, ${lx}, ${ly})`}
                filter={isActive ? "url(#glowAmber)" : undefined}>
                {ROMAN[num]}
              </text>

              <text x={sx} y={sy} textAnchor="middle" dominantBaseline="middle"
                fontSize="3" fontFamily="'JetBrains Mono', monospace"
                fill={isActive ? "#D4AF37" : isComplete ? "#C9A84C" : isError ? "#8B0000" : "#6B5A28"}
                fillOpacity={isActive ? 0.7 : isComplete ? 0.5 : 0.3}
                letterSpacing="0.15"
                transform={`rotate(${textRot}, ${sx}, ${sy})`}>
                {PHASE_LABELS[num]}
              </text>

              {isComplete && (
                <circle cx={ix} cy={iy} r={2.5} fill="#C9A84C" fillOpacity="0.6"
                  stroke="#D4AF37" strokeWidth="0.4" strokeOpacity="0.35" />
              )}
              {isActive && (
                <>
                  <circle cx={ix} cy={iy} r={4} fill="#D4AF37" fillOpacity="0.7"
                    filter="url(#glowDeep)" className="cog-active-indicator" />
                  <circle cx={ix} cy={iy} r={1.8} fill="#F0E0B0" fillOpacity="0.9" />
                </>
              )}
              {isError && (
                <circle cx={ix} cy={iy} r={3} fill="#8B0000" fillOpacity="0.7"
                  filter="url(#glowCrimson)" />
              )}
              {isIgniting && (
                <circle cx={ix} cy={iy} r={5} fill="#D4AF37" fillOpacity="0.5"
                  filter="url(#glowDeep)" className="cog-ignite-flash" />
              )}
            </g>
          );
        })}

        {/* Progress arc */}
        {completedCount > 0 && (() => {
          const r = PHASE_RING_OUTER_R + 3;
          const startA = -Math.PI / 2;
          const endA = startA + (completedCount / TOTAL) * 2 * Math.PI;
          const large = completedCount / TOTAL > 0.5 ? 1 : 0;
          return (
            <path
              d={`M ${CX + r * Math.cos(startA)} ${CY + r * Math.sin(startA)} A ${r} ${r} 0 ${large} 1 ${CX + r * Math.cos(endA)} ${CY + r * Math.sin(endA)}`}
              fill="none" stroke={runState === "completed" ? "#D4AF37" : "#C9A84C"}
              strokeOpacity={runState === "completed" ? 0.55 : 0.35}
              strokeWidth="2" strokeLinecap="round" filter="url(#glowSubtle)" />
          );
        })()}

        {/* === LAYER 5: INNER CORE (Cognition Mechanism) === */}
        <circle cx={CX} cy={CY} r={INNER_CORE_R} fill="url(#coreDark)"
          stroke="#4A3D1C" strokeWidth="1.5" strokeOpacity="0.5" />

        {/* Radial machining grooves in core */}
        {Array.from({ length: 60 }, (_, i) => {
          const a = (i / 60) * 2 * Math.PI;
          return (
            <line key={`groove${i}`}
              x1={CX + 70 * Math.cos(a)} y1={CY + 70 * Math.sin(a)}
              x2={CX + INNER_CORE_R * Math.cos(a)} y2={CY + INNER_CORE_R * Math.sin(a)}
              stroke="#1A1815" strokeWidth="0.4" strokeOpacity="0.3" />
          );
        })}

        {/* Concentric machining rings */}
        {[80, 95, 110, 125, 138].map(r => (
          <circle key={`cmr${r}`} cx={CX} cy={CY} r={r}
            fill="none" stroke="#1A1815" strokeWidth="0.3" strokeOpacity="0.2" />
        ))}

        {/* Dense gear cluster inside core */}
        <g clipPath="url(#innerCoreClip)" filter="url(#shadowDeep)">
          <Gear spec={ANCHOR_GEAR} rotation={rotation} pulseBrightness={pulseBright} />
          {MEDIUM_GEARS.map((g, i) => (
            <Gear key={`med${i}`} spec={g} rotation={rotation} pulseBrightness={pulseBright * 0.7} />
          ))}
          {MICRO_GEARS.map((g, i) => (
            <Gear key={`mic${i}`} spec={g} rotation={rotation} pulseBrightness={pulseBright * 0.5} />
          ))}
        </g>

        {/* Inner core rim (engraved edge) */}
        <circle cx={CX} cy={CY} r={INNER_CORE_R}
          fill="none" stroke="#6B5A28" strokeWidth="1" strokeOpacity="0.35" />
        <circle cx={CX} cy={CY} r={INNER_CORE_R - 1.5}
          fill="none" stroke="#3D3118" strokeWidth="0.5" strokeOpacity="0.2" />

        {/* === ENERGY SPARKS === */}
        {sparks.map(spark => {
          const g = allGears[spark.gearIdx];
          if (!g) return null;
          const currentRot = (rotation * g.speed * Math.PI / 180);
          const a = spark.angle + currentRot;
          const r = spark.radius;
          const sx = g.cx + r * Math.cos(a);
          const sy = g.cy + r * Math.sin(a);
          const op = 1 - spark.progress;
          return (
            <g key={spark.id} filter="url(#sparkGlow)">
              <circle cx={sx} cy={sy} r={2.5} fill="#E8F0FF" fillOpacity={op * 0.9} />
              <circle cx={sx} cy={sy} r={1} fill="#FFFFFF" fillOpacity={op} />
            </g>
          );
        })}

        {/* === HEARTBEAT ENERGY RING === */}
        <circle cx={CX} cy={CY} r={energyPulseR}
          fill="none"
          stroke={runState === "running" ? "#6BA8D4" : runState === "completed" ? "#D4AF37" : "#4A6880"}
          strokeWidth={1.2 + pulseIntensity * 1.5}
          strokeOpacity={0.15 + pulseIntensity * (runState === "running" ? 0.45 : 0.15)}
          filter={pulseIntensity > 0.3 ? "url(#glowSubtle)" : undefined} />

        {/* Heartbeat wave ripple */}
        {pulseIntensity > 0.2 && (
          <circle cx={CX} cy={CY} r={energyPulseR + pulseIntensity * 20}
            fill="none"
            stroke={runState === "running" ? "#6BA8D4" : "#4A6880"}
            strokeWidth="0.6"
            strokeOpacity={pulseIntensity * 0.12} />
        )}

        {/* Active phase connector */}
        {activePhaseNum !== null && (() => {
          const midA = getPhaseAngle(activePhaseNum - 1) + (Math.PI / TOTAL);
          return (
            <>
              <line
                x1={CX + PHASE_RING_INNER_R * Math.cos(midA)} y1={CY + PHASE_RING_INNER_R * Math.sin(midA)}
                x2={CX + INNER_CORE_R * Math.cos(midA)} y2={CY + INNER_CORE_R * Math.sin(midA)}
                stroke="#D4AF37" strokeOpacity="0.12" strokeWidth="1.5" />
              <line
                x1={CX + PHASE_RING_INNER_R * Math.cos(midA)} y1={CY + PHASE_RING_INNER_R * Math.sin(midA)}
                x2={CX + INNER_CORE_R * Math.cos(midA)} y2={CY + INNER_CORE_R * Math.sin(midA)}
                stroke="#D4AF37" strokeOpacity="0.4" strokeWidth="0.5"
                strokeDasharray="2 3" className="cog-active-link" />
            </>
          );
        })()}

        {/* Transfer particle */}
        {transferParticle && (
          <g>
            <circle cx={particleX} cy={particleY} r={6} fill="#D4AF37" fillOpacity={0.06} />
            <circle cx={particleX} cy={particleY} r={3} fill="#D4AF37" fillOpacity="0.8"
              stroke="#F0E0B0" strokeOpacity="0.4" strokeWidth="0.5" filter="url(#glowDeep)" />
          </g>
        )}

        {/* Completed arcs */}
        {phaseTimeline.filter(p => p.state === "complete").map(p => {
          const next = p.phaseNumber + 1;
          if (!phaseTimeline.find(e => e.phaseNumber === next)) return null;
          const midR = (PHASE_RING_OUTER_R + PHASE_RING_INNER_R) / 2;
          const a1 = getPhaseAngle(p.phaseNumber - 1) + (Math.PI / TOTAL);
          const a2 = getPhaseAngle(next - 1) + (Math.PI / TOTAL);
          return (
            <path key={`arc${p.phaseNumber}`}
              d={`M ${CX + midR * Math.cos(a1)} ${CY + midR * Math.sin(a1)} A ${midR} ${midR} 0 0 1 ${CX + midR * Math.cos(a2)} ${CY + midR * Math.sin(a2)}`}
              fill="none" stroke="#C9A84C" strokeOpacity="0.25" strokeWidth="0.8" />
          );
        })}

        {/* === LAYER 6: TEMPORAL HALO === */}
        <circle cx={CX} cy={CY} r={OUTER_GEAR_OUTER_R + 6}
          fill="none" stroke="#4A3D1C" strokeWidth="0.4"
          strokeOpacity={0.15 + pulseIntensity * 0.15} strokeDasharray="1 4" />
        <circle cx={CX} cy={CY} r={OUTER_GEAR_OUTER_R + 10}
          fill="none" stroke="#3D3118" strokeWidth="0.3"
          strokeOpacity={0.08 + pulseIntensity * 0.1} />

        {haloDust.map(d => (
          <circle key={`dust${d.id}`}
            cx={CX + d.r * Math.cos(d.angle)} cy={CY + d.r * Math.sin(d.angle)}
            r={1.2} fill="#8B7330" fillOpacity={d.opacity} />
        ))}

        {/* Corner labels */}
        {([
          { label: "SYMBOLIC", angle: -135 }, { label: "STRUCTURAL", angle: -45 },
          { label: "IDENTITY", angle: 45 }, { label: "AUDIT", angle: 135 },
        ]).map(({ label, angle }) => {
          const rad = (angle - 90) * (Math.PI / 180);
          return (
            <text key={label}
              x={CX + (OUTER_GEAR_OUTER_R + 16) * Math.cos(rad)}
              y={CY + (OUTER_GEAR_OUTER_R + 16) * Math.sin(rad)}
              textAnchor="middle" dominantBaseline="middle"
              fontSize="6" fontFamily="'Cinzel', 'Georgia', serif"
              fill="#6B5A28" fillOpacity="0.3" letterSpacing="1.5">
              {label}
            </text>
          );
        })}

        {/* Status label */}
        <text x={CX} y={CY + INNER_CORE_R + 18} textAnchor="middle" dominantBaseline="middle"
          fontSize="8" fontFamily="'Cinzel', 'Georgia', serif"
          fill={statusColor} fillOpacity="0.9" letterSpacing="3" data-testid="engine-status">
          {statusLabel}
        </text>

        {runState === "running" && (
          <text x={CX} y={CY - INNER_CORE_R - 12} textAnchor="middle" dominantBaseline="middle"
            fontSize="7" fontFamily="'Cinzel', 'Georgia', serif"
            fill="#D4AF37" fillOpacity="0.6" letterSpacing="2">
            {completedCount} / {TOTAL}
          </text>
        )}
      </svg>

      {/* === WOLF SIGIL OVERLAY === */}
      <div className="relative z-10"
        style={{
          width: SIGIL_RADIUS * 2 * scale, height: SIGIL_RADIUS * 2 * scale,
          borderRadius: "50%", overflow: "hidden",
          WebkitMaskImage: "radial-gradient(circle, #fff 100%, transparent 100%)",
          maskImage: "radial-gradient(circle, #fff 100%, transparent 100%)",
          border: sigilBorder, boxShadow: sigilGlow,
          transform: torquePulse ? "scale(0.97)" : "scale(1)",
          transition: "transform 0.15s cubic-bezier(0.4, 0, 0.2, 1)",
        }}
        data-testid="engine-sigil">
        <img src={wolfSigilPath} alt="Resonance Engine Core"
          style={{
            width: "100%", height: "100%", objectFit: "cover", objectPosition: "center 25%",
            ...sigilStyle, transition: "filter 0.8s ease",
          }} />
        <div style={{
          position: "absolute", inset: 0, borderRadius: "50%",
          background: runState === "running"
            ? "radial-gradient(circle at 50% 50%, transparent 45%, rgba(6,10,15,0.45) 100%)"
            : "radial-gradient(circle at 50% 50%, transparent 38%, rgba(6,10,15,0.65) 100%)",
          pointerEvents: "none",
        }} />
      </div>
    </div>
  );
}
