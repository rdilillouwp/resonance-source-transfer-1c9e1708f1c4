import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ChevronDown, ChevronRight, Layers } from "lucide-react";
import { type PhaseTimelineEntry, PHASE_STATE_INFO } from "./types";

function PhaseDot({ phaseNumber, state, retries }: PhaseTimelineEntry) {
  const isSkipped = state === "skipped";
  const dotBg = isSkipped ? "bg-white/10"
    : state === "complete"   ? "bg-[#00e5ff]/60"
    : state === "processing" ? "bg-[#00e5ff] animate-pulse"
    : state === "retry"      ? "bg-yellow-500/70"
    : state === "hardlock"   ? "bg-red-500/70"
    : "bg-white/15";
  const textColor = isSkipped ? "text-white/55"
    : state === "complete"   ? "text-[#0b0f14]"
    : state === "processing" ? "text-[#0b0f14]"
    : state === "retry"      ? "text-black/80"
    : state === "hardlock"   ? "text-white/90"
    : "text-white/65";
  const info = PHASE_STATE_INFO[state] ?? PHASE_STATE_INFO.pending;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <div className="relative cursor-pointer" data-testid={`phase-dot-${phaseNumber}`}>
          <div className={`w-6 h-6 rounded-full relative flex items-center justify-center transition-all duration-500 hover:ring-1 hover:ring-white/30 ${dotBg} ${isSkipped ? "opacity-40" : ""}`}>
            <span className={`text-[12px] font-bold font-mono leading-none select-none ${textColor}`}>{phaseNumber}</span>
            {isSkipped && (
              <span className="absolute inset-x-0.5 top-1/2 h-[1.5px] bg-white/50 -translate-y-1/2 rounded-full pointer-events-none" />
            )}
          </div>
          {retries > 0 && !isSkipped && (
            <div className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-yellow-500 border border-black/40 flex items-center justify-center z-10">
              <span className="text-[12px] font-bold text-black leading-none">{retries}</span>
            </div>
          )}
        </div>
      </PopoverTrigger>
      <PopoverContent className="w-52 p-3 bg-black/90 border-white/10 text-left" side="top">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-mono text-white/55 uppercase tracking-widest">Stage {phaseNumber}</span>
            {retries > 0 && (
              <span className="text-[12px] font-mono text-yellow-400/70 border border-yellow-500/20 px-1.5 py-0.5 rounded">
                {retries} check{retries > 1 ? "s" : ""}
              </span>
            )}
          </div>
          <div className={`text-[12px] font-bold ${
            state === "complete"   ? "text-[#00e5ff]"
            : state === "processing" ? "text-[#66f0ff]"
            : state === "retry"      ? "text-yellow-400"
            : state === "hardlock"   ? "text-red-400"
            : state === "skipped"    ? "text-white/40"
            : "text-white/65"
          }`}>{info.label}</div>
          <div className="text-[12px] text-white/55 leading-relaxed">{info.desc}</div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function PhaseDotGrid({ phaseTimeline }: { phaseTimeline: PhaseTimelineEntry[] }) {
  return (
    <div className="flex flex-wrap gap-1.5 px-4 pb-3" data-testid="phase-dot-grid">
      {phaseTimeline.map(entry => (
        <PhaseDot key={entry.phaseNumber} {...entry} />
      ))}
    </div>
  );
}

const PHASE_INFO: Record<string, { name: string; desc: string }> = {
  "1": { name: "Content Reading", desc: "Initial content analysis and comprehension" },
  "2": { name: "Structure Analysis", desc: "Examines content organization and structure" },
  "3": { name: "Voice Detection", desc: "Identifies voice and tonal characteristics" },
  "4": { name: "Tone Calibration", desc: "Calibrates emotional register and tone" },
  "5": { name: "Deep Scan", desc: "Multi-layered content scanning" },
  "6": { name: "Pattern Matching", desc: "Detects recurring patterns and structures" },
  "7": { name: "Perspective Analysis", desc: "Analyzes viewpoint and framing" },
  "8": { name: "Fact Verification", desc: "Cross-checks claims for accuracy" },
  "9": { name: "Consistency Check", desc: "Reviews content for internal consistency" },
  "9b": { name: "Evidence Credibility", desc: "Evidence credibility and memory safety analysis" },
  "10": { name: "Context Linking", desc: "Connects contextual references and background" },
  "11": { name: "Deep Analysis", desc: "In-depth analytical processing" },
  "12": { name: "Flow Tracing", desc: "Traces progression and narrative flow" },
  "13": { name: "Source Evaluation", desc: "Evaluates source characteristics and intent" },
  "14": { name: "Risk Assessment", desc: "Reviews content for potential risks" },
  "15": { name: "Benchmark Review", desc: "Measures against quality standards" },
  "15b": { name: "Resonance Synthesis", desc: "Behavioral and resonance signal analysis" },
  "16": { name: "Validation", desc: "Validates analytical completeness" },
  "17": { name: "Final Review", desc: "Comprehensive final review pass" },
  "18": { name: "Quality Gate", desc: "Quality assurance verification" },
  "19": { name: "Verification", desc: "Generates verification artifacts" },
  "20": { name: "Assembly", desc: "Assembles final output" },
  "21": { name: "Delivery", desc: "Final quality check and delivery" },
  "22": { name: "Collapse Point", desc: "Collapse point localization" },
  "23": { name: "Residual Signal", desc: "Residual signal extraction" },
  "24": { name: "Final Output", desc: "Final output delivery" },
  "P1": { name: "Psych: Observation", desc: "Literal observation lock for psychological analysis" },
  "P2": { name: "Psych: Symbolic", desc: "Symbolic parsing of psychological signals" },
  "P3": { name: "Psych: Emotion Map", desc: "Emotional tone mapping and coding" },
  "P4": { name: "Psych: Trauma Signal", desc: "Trauma signal reconstruction" },
  "P5": { name: "Psych: Identity", desc: "Identity tiering and mapping" },
  "P6": { name: "Psych: Resonance", desc: "Psychographic resonance mapping" },
  "P7": { name: "Psych: Readiness", desc: "Therapeutic readiness assessment" },
  "P8": { name: "Psych: Unpacking", desc: "Trauma sequence unpacking" },
  "P9": { name: "Psych: Integration", desc: "Integration and synthesis" },
  "P10": { name: "Psych: Profile", desc: "Final psychological profile" },
};

export { PHASE_INFO };

export function PhaseBreakdownSection({ phaseTimeline }: { phaseTimeline: PhaseTimelineEntry[] }) {
  const [isOpen, setIsOpen] = useState(false);
  const [expandedPhases, setExpandedPhases] = useState<Set<string | number>>(new Set());

  const togglePhase = (num: number | string) => {
    setExpandedPhases(prev => {
      const next = new Set(prev);
      if (next.has(num)) next.delete(num); else next.add(num);
      return next;
    });
  };

  const passedCount = phaseTimeline.filter(p => p.state === "complete").length;
  const skippedCount = phaseTimeline.filter(p => p.state === "skipped").length;
  const totalRetries = phaseTimeline.reduce((sum, p) => sum + p.retries, 0);
  const totalExternalConstraintRetries = phaseTimeline.reduce((sum, p) => sum + (p.externalConstraintRetries ?? 0), 0);

  const stateConfig: Record<string, { color: string; bg: string; label: string }> = {
    complete: { color: "rgba(0,229,255,0.95)", bg: "rgba(0,229,255,0.06)", label: "PASS" },
    hardlock: { color: "rgba(255,92,92,0.8)", bg: "rgba(255,92,92,0.06)", label: "PAUSED" },
    retry: { color: "rgba(225,29,72,0.8)", bg: "rgba(225,29,72,0.06)", label: "CHECKED" },
    skipped: { color: "rgba(255,255,255,0.2)", bg: "rgba(255,255,255,0.02)", label: "SKIPPED" },
    pending: { color: "rgba(255,255,255,0.15)", bg: "rgba(255,255,255,0.02)", label: "—" },
    processing: { color: "rgba(0,229,255,0.90)", bg: "rgba(0,229,255,0.04)", label: "EXEC" },
  };

  return (
    <div className="lg:col-span-2 rounded-xl overflow-hidden" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-4 py-3 flex items-center justify-between hover:opacity-80 transition-opacity"
        data-testid="button-toggle-phase-breakdown"
      >
        <div className="flex items-center gap-2">
          <Layers className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.90)" }} />
          <span className="font-orbitron text-[12px] tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>
            STEP BREAKDOWN
          </span>
          <span className="text-[12px] font-mono px-2 py-0.5 rounded" style={{ color: "rgba(0,229,255,0.92)", background: "rgba(0,229,255,0.06)" }}>
            {passedCount} passed · {skippedCount} skipped{totalRetries > 0 ? ` · ${totalRetries} checks${totalExternalConstraintRetries > 0 ? ` (${totalExternalConstraintRetries} exempt)` : ""}` : ""}
          </span>
        </div>
        {isOpen
          ? <ChevronDown className="w-4 h-4" style={{ color: "rgba(0,229,255,0.92)" }} />
          : <ChevronRight className="w-4 h-4" style={{ color: "rgba(0,229,255,0.92)" }} />}
      </button>
      {isOpen && (
        <div className="px-4 pb-4 space-y-1" data-testid="phase-breakdown-accordion">
          {phaseTimeline.map(p => {
            const info = PHASE_INFO[p.phaseNumber];
            const cfg = stateConfig[p.state] || stateConfig.pending;
            const isExpanded = expandedPhases.has(p.phaseNumber);

            return (
              <div key={p.phaseNumber} className="rounded-lg overflow-hidden transition-all"
                style={{ background: cfg.bg, border: `1px solid ${cfg.color}20` }}
                data-testid={`phase-row-${p.phaseNumber}`}>
                <button
                  onClick={() => togglePhase(p.phaseNumber)}
                  className="w-full flex items-center gap-3 px-3 py-2 text-left hover:opacity-80 transition-opacity"
                  data-testid={`button-phase-toggle-${p.phaseNumber}`}
                >
                  <div className="w-6 h-6 rounded flex items-center justify-center text-[12px] font-mono font-bold shrink-0"
                    style={{ background: cfg.color, color: p.state === "skipped" || p.state === "pending" ? "rgba(255,255,255,0.4)" : "#0a0e14" }}>
                    {p.phaseNumber}
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="text-xs font-mono font-semibold" style={{ color: cfg.color }}>
                      {info?.name || `Step ${p.phaseNumber}`}
                    </span>
                  </div>
                  <span className="text-[12px] font-mono font-bold px-2 py-0.5 rounded shrink-0"
                    style={{ color: cfg.color, background: `${cfg.color}15` }}>
                    {cfg.label}
                  </span>
                  {p.retries > 0 && (
                    <span className="text-[12px] font-mono shrink-0" style={{ color: (p.externalConstraintRetries ?? 0) >= p.retries ? "rgba(96,165,250,0.7)" : "rgba(225,29,72,0.7)" }}>
                      x{p.retries}{(p.externalConstraintRetries ?? 0) > 0 ? "†" : ""}
                    </span>
                  )}
                  {isExpanded
                    ? <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: cfg.color }} />
                    : <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: cfg.color }} />}
                </button>
                {isExpanded && info && (
                  <div className="px-3 pb-2 pl-12">
                    <p className="text-[12px] font-mono" style={{ color: "rgba(255,255,255,0.50)" }}>
                      {info.desc}
                    </p>
                    {p.retries > 0 && (
                      <p className="text-[12px] font-mono mt-1" style={{ color: (p.externalConstraintRetries ?? 0) >= p.retries ? "rgba(96,165,250,0.5)" : "rgba(225,29,72,0.5)" }}>
                        {(p.externalConstraintRetries ?? 0) >= p.retries
                          ? `${p.retries} quality check${p.retries === 1 ? "" : "s"} (external constraint — not penalized)`
                          : (p.externalConstraintRetries ?? 0) > 0
                            ? `${p.retries} quality check${p.retries === 1 ? "" : "s"} (${p.externalConstraintRetries} external constraint)`
                            : `Required ${p.retries} quality check${p.retries === 1 ? "" : "s"} to pass`}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
