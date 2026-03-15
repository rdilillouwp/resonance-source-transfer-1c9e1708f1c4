import { useState, useEffect, useRef, useMemo, useCallback } from "react";

type StageState = "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped";

interface PhaseTimelineEntry {
  phaseNumber: number | string;
  state: StageState;
  retries: number;
}

interface ExecutionTraceSignal {
  phase: number;
  phaseId: string;
  phaseName: string;
  pipeline: "core" | "packaging";
  status: "PASS" | "SKIPPED" | "BLOCKED" | "FAILED" | "PARTIAL";
  started: number;
  finished: number;
  inputSize: number;
  outputSize: number;
  dependenciesVerified: boolean;
  skipReason?: string;
  blockReason?: string;
  failureReason?: string;
}

interface InsightFeedProps {
  phaseTimeline: PhaseTimelineEntry[];
  completedCount: number;
  runState: "idle" | "running" | "completed" | "hardlocked" | "error";
  totalPhases: number;
  executionTrace?: ExecutionTraceSignal[] | null;
  integrityScore?: number;
  totalRetries?: number;
}

type PhaseKey = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10" | "11" | "12" | "13" | "14" | "15" | "15b" | "16" | "17" | "18" | "19" | "20" | "21";

const PHASE_DESCRIPTIONS: Record<PhaseKey, string> = {
  "1": "Reading content carefully, building an initial understanding...",
  "2": "Examining how the content is organized and structured...",
  "3": "Identifying the voice and perspective in the content...",
  "4": "Calibrating tone and emotional register...",
  "5": "Conducting a deeper scan for layered meaning...",
  "6": "Detecting patterns and recurring elements...",
  "7": "Analyzing the perspective and framing of the content...",
  "8": "Cross-checking claims for consistency and accuracy...",
  "9": "Reviewing content for internal consistency...",
  "10": "Connecting context and background references...",
  "11": "Performing deep analysis beneath the surface level...",
  "12": "Tracing the flow and progression of ideas...",
  "13": "Evaluating the source and intent of the content...",
  "14": "Assessing potential risks and sensitivities...",
  "15": "Benchmarking against quality standards...",
  "15b": "Synthesizing behavioral and resonance signals...",
  "16": "Running final validation checks...",
  "17": "Conducting comprehensive final review...",
  "18": "Preparing quality assurance artifacts...",
  "19": "Generating verification signatures...",
  "20": "Assembling the final output package...",
  "21": "Final quality gate — confirming results before delivery...",
};

const DID_YOU_KNOW: string[] = [
  "RESONANCE has uncovered hidden meaning in content that professional analysts initially dismissed as straightforward.",
  "Users consistently report that RESONANCE reveals insights they never would have found on their own.",
  "No two RESONANCE analyses are identical — every result is as unique as the content being analyzed.",
  "RESONANCE was built for people who refuse to accept surface-level answers.",
  "The depth of a RESONANCE analysis would take a human expert hours to replicate — if they could at all.",
  "RESONANCE doesn't tell you what you want to hear. It tells you what's actually there.",
  "Professional researchers have called RESONANCE results 'uncomfortably thorough.'",
  "RESONANCE sees what other tools miss — the contradictions, the subtext, the meaning between the lines.",
  "Every RESONANCE result comes with a tamper-proof verification seal for complete accountability.",
  "RESONANCE handles everything from legal documents to song lyrics with the same relentless precision.",
  "Where standard AI summarizes, RESONANCE dissects. The difference is night and day.",
  "RESONANCE has been used to analyze content in over a dozen categories — each one treated with specialized rigor.",
  "Your results are yours alone. RESONANCE never shares, reuses, or learns from your content.",
  "Most AI tools optimize for speed. RESONANCE optimizes for truth.",
  "RESONANCE doesn't guess. Every claim in your analysis is grounded and traceable.",
  "The average RESONANCE analysis reveals 3 to 8 layers of meaning that surface-level tools completely miss.",
  "RESONANCE was designed for high-stakes content where getting it wrong isn't an option.",
  "Users who compare RESONANCE to standard AI consistently say there's no comparison.",
  "RESONANCE can detect when content says one thing but structurally means another.",
  "Every analysis is sealed and verifiable — your results can be independently authenticated at any time.",
  "RESONANCE treats a single sentence with the same analytical seriousness as a full manuscript.",
  "The system refuses to deliver results that don't meet its own quality standards — no exceptions.",
];

function extractMicroStats(
  phaseTimeline: PhaseTimelineEntry[],
  completedCount: number,
  totalPhases: number,
  executionTrace?: ExecutionTraceSignal[] | null,
  integrityScore?: number,
  globalRetries?: number
): string[] {
  const stats: string[] = [];
  const completed = phaseTimeline.filter(p => p.state === "complete").length;
  const totalRetries = phaseTimeline.reduce((sum, p) => sum + (p.retries ?? 0), 0);
  const retrying = phaseTimeline.filter(p => p.state === "retry").length;
  const hardlocked = phaseTimeline.filter(p => p.state === "hardlock").length;

  const progressPct = totalPhases > 0 ? Math.round((completed / totalPhases) * 100) : 0;
  if (progressPct > 0 && progressPct < 100) {
    stats.push(`${progressPct}% of the analysis complete`);
  }
  if (completed > 0 && completed < totalPhases) {
    stats.push("Your analysis is being processed with maximum depth and precision");
  }
  if (totalRetries > 0) {
    stats.push("Extra quality checks are being applied to ensure accuracy");
  }
  if (retrying > 0) {
    stats.push("The engine is working especially hard on this section of your content");
  }
  if (completed >= 10) {
    stats.push("Analysis is more than halfway complete");
  }
  if (completed >= 16) {
    stats.push("Nearing completion — final quality assurance in progress");
  }
  if (hardlocked > 0) {
    stats.push("A content boundary was detected — the engine is ensuring result integrity");
  }
  if (integrityScore != null && integrityScore > 0) {
    const pct = integrityScore <= 1 ? Math.round(integrityScore * 100) : Math.round(integrityScore);
    stats.push(`Current quality score: ${pct}%`);
  }

  return stats;
}

type MessageCategory = "phase" | "fact" | "stat";

interface FeedMessage {
  text: string;
  category: MessageCategory;
}

function clearAllTimers(refs: React.MutableRefObject<ReturnType<typeof setTimeout> | null>[]) {
  refs.forEach(ref => {
    if (ref.current) { clearTimeout(ref.current); ref.current = null; }
  });
}

export default function InsightFeed({ phaseTimeline, completedCount, runState, totalPhases, executionTrace, integrityScore, totalRetries: globalRetries }: InsightFeedProps) {
  const [currentMessage, setCurrentMessage] = useState<FeedMessage | null>(null);
  const [visible, setVisible] = useState(false);
  const categoryRef = useRef<MessageCategory>("phase");
  const rotationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const phaseChangeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const factIndexRef = useRef(Math.floor(Math.random() * DID_YOU_KNOW.length));
  const mountedRef = useRef(true);

  const activePhase = useMemo(() => {
    const active = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    return active ? String(active.phaseNumber) : null;
  }, [phaseTimeline]);

  const microStats = useMemo(
    () => extractMicroStats(phaseTimeline, completedCount, totalPhases, executionTrace, integrityScore, globalRetries),
    [phaseTimeline, completedCount, totalPhases, executionTrace, integrityScore, globalRetries]
  );

  const getNextMessage = useCallback((): FeedMessage => {
    const cat = categoryRef.current;
    let nextCat: MessageCategory;

    if (cat === "phase") {
      nextCat = microStats.length > 0 ? "stat" : "fact";
    } else if (cat === "stat") {
      nextCat = "fact";
    } else {
      nextCat = "phase";
    }
    categoryRef.current = nextCat;

    if (nextCat === "phase" && activePhase && (activePhase as PhaseKey) in PHASE_DESCRIPTIONS) {
      return { text: PHASE_DESCRIPTIONS[activePhase as PhaseKey], category: "phase" };
    }

    if (nextCat === "stat" && microStats.length > 0) {
      const stat = microStats[Math.floor(Math.random() * microStats.length)];
      return { text: stat, category: "stat" };
    }

    const idx = factIndexRef.current;
    factIndexRef.current = (idx + 1) % DID_YOU_KNOW.length;
    return { text: DID_YOU_KNOW[idx], category: "fact" };
  }, [activePhase, microStats]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (runState !== "running") {
      clearAllTimers([rotationTimerRef, fadeTimerRef, phaseChangeTimerRef]);
      setVisible(false);
      setCurrentMessage(null);
      return;
    }

    const showNext = () => {
      if (!mountedRef.current) return;
      setVisible(false);
      fadeTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        const msg = getNextMessage();
        setCurrentMessage(msg);
        setVisible(true);
      }, 600);
    };

    const scheduleNext = () => {
      const interval = 8000 + Math.random() * 7000;
      rotationTimerRef.current = setTimeout(() => {
        showNext();
        scheduleNext();
      }, interval);
    };

    showNext();
    scheduleNext();

    return () => {
      clearAllTimers([rotationTimerRef, fadeTimerRef]);
    };
  }, [runState, getNextMessage]);

  useEffect(() => {
    if (runState === "running" && activePhase && (activePhase as PhaseKey) in PHASE_DESCRIPTIONS) {
      if (phaseChangeTimerRef.current) { clearTimeout(phaseChangeTimerRef.current); phaseChangeTimerRef.current = null; }
      setVisible(false);
      phaseChangeTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        setCurrentMessage({ text: PHASE_DESCRIPTIONS[activePhase as PhaseKey], category: "phase" });
        categoryRef.current = "phase";
        setVisible(true);
        phaseChangeTimerRef.current = null;
      }, 400);
    }
    return () => {
      if (phaseChangeTimerRef.current) { clearTimeout(phaseChangeTimerRef.current); phaseChangeTimerRef.current = null; }
    };
  }, [activePhase, runState]);

  if (runState !== "running" || !currentMessage) return null;

  const categoryLabel = currentMessage.category === "phase"
    ? "PHASE ACTIVITY"
    : currentMessage.category === "stat"
    ? "BY THE NUMBERS"
    : "DID YOU KNOW";

  const categoryColor = currentMessage.category === "phase"
    ? "rgba(255,191,0,0.6)"
    : currentMessage.category === "stat"
    ? "rgba(207,164,92,0.6)"
    : "rgba(184,134,11,0.5)";

  return (
    <div
      className="w-full px-4 py-3 overflow-hidden"
      data-testid="insight-feed"
      style={{
        background: "linear-gradient(180deg, rgba(207,164,92,0.03) 0%, transparent 100%)",
        borderTop: "1px solid rgba(207,164,92,0.06)",
      }}
    >
      <div className={`insight-feed-message ${visible ? "insight-feed-visible" : "insight-feed-hidden"}`}>
        <div className="flex items-center gap-2 mb-1">
          <div
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ background: categoryColor, boxShadow: `0 0 6px ${categoryColor}` }}
          />
          <span
            className="text-[12px] font-mono uppercase tracking-[0.2em] select-none"
            style={{ color: categoryColor }}
          >
            {categoryLabel}
          </span>
        </div>
        <p
          className="text-xs sm:text-[13px] leading-relaxed font-mono select-none line-clamp-2 sm:line-clamp-none"
          style={{ color: "rgba(207,164,92,0.65)" }}
          data-testid="insight-feed-text"
        >
          {currentMessage.text}
        </p>
      </div>
    </div>
  );
}
