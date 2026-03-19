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

type PhaseKey = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "9b" | "10" | "11" | "12" | "13" | "14" | "15" | "15b" | "16" | "17" | "18" | "19" | "20" | "21" | "22" | "23" | "24" | "P1" | "P2" | "P3" | "P4" | "P5" | "P6" | "P7" | "P8" | "P9" | "P10";

const PHASE_DESCRIPTIONS: Record<PhaseKey, string> = {
  "1": "Reading and understanding your content...",
  "2": "Examining the structure of your text...",
  "3": "Detecting the voice and writing style...",
  "4": "Calibrating the emotional tone...",
  "5": "Running a deep scan for hidden patterns...",
  "6": "Matching recurring themes and structures...",
  "7": "Analyzing different perspectives...",
  "8": "Cross-checking facts for accuracy...",
  "9": "Reviewing for internal consistency...",
  "9b": "Verifying evidence credibility and memory safety...",
  "10": "Connecting contextual references...",
  "11": "Performing in-depth analysis...",
  "12": "Tracing the flow of ideas...",
  "13": "Evaluating source characteristics...",
  "14": "Assessing content depth and quality...",
  "15": "Measuring against quality standards...",
  "15b": "Combining analytical signals...",
  "16": "Running final validation checks...",
  "17": "Conducting a final review pass...",
  "18": "Performing quality assurance...",
  "19": "Generating verification results...",
  "20": "Assembling your results...",
  "21": "Final quality check before delivery...",
  "22": "Localizing collapse points...",
  "23": "Extracting residual signals...",
  "24": "Preparing final output delivery...",
  "P1": "Cataloguing literal observations...",
  "P2": "Parsing symbolic structures...",
  "P3": "Mapping emotional tone codes...",
  "P4": "Reconstructing trauma signals...",
  "P5": "Identifying identity tiers...",
  "P6": "Building psychographic resonance map...",
  "P7": "Assessing therapeutic readiness...",
  "P8": "Unpacking trauma sequences...",
  "P9": "Integrating psychological synthesis...",
  "P10": "Compiling final psychological profile...",
};

const DID_YOU_KNOW: string[] = [
  "This analysis can uncover meaning that even professional analysts might miss at first glance.",
  "Every analysis is unique — tailored specifically to your content.",
  "The depth of this analysis would take a human expert hours to replicate.",
  "This tool doesn't just summarize — it dissects your content layer by layer.",
  "Every result comes with a verification seal for complete accountability.",
  "Your content is analyzed across multiple dimensions simultaneously.",
  "Your results are private. Content is never shared, reused, or used for training.",
  "Every claim in your analysis is grounded and traceable.",
  "The analysis typically reveals 3 to 8 layers of meaning that surface-level tools miss.",
  "This tool was designed for high-stakes content where accuracy matters.",
  "It can detect when content says one thing but structurally means another.",
  "Results can be independently verified at any time using the verification seal.",
  "A single sentence receives the same analytical rigor as a full manuscript.",
  "The system won't deliver results that don't meet its own quality standards.",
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
    stats.push(`${progressPct}% of the analysis is complete`);
  }
  if (completed > 0 && completed < totalPhases) {
    stats.push("Your content is being analyzed with maximum depth and precision");
  }
  if (totalRetries > 0) {
    stats.push("Extra quality checks are being applied to ensure accuracy");
  }
  if (retrying > 0) {
    stats.push("The engine is working especially hard on this section");
  }
  if (totalPhases > 0 && completed >= Math.ceil(totalPhases * 0.5)) {
    stats.push("Analysis is more than halfway complete");
  }
  if (totalPhases > 0 && completed >= Math.floor(totalPhases * 0.75)) {
    stats.push("Almost done — final quality checks in progress");
  }
  if (hardlocked > 0) {
    stats.push("A content boundary was detected — ensuring result quality");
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
  const lastMessageTimeRef = useRef<number>(0);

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
        lastMessageTimeRef.current = Date.now();
      }, 1000);
    };

    const scheduleNext = () => {
      const interval = 12000 + Math.random() * 6000;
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
      const timeSinceLastMessage = Date.now() - lastMessageTimeRef.current;
      const minVisibleTime = 4000;
      const deferDelay = Math.max(0, minVisibleTime - timeSinceLastMessage);
      phaseChangeTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        setVisible(false);
        fadeTimerRef.current = setTimeout(() => {
          if (!mountedRef.current) return;
          setCurrentMessage({ text: PHASE_DESCRIPTIONS[activePhase as PhaseKey], category: "phase" });
          categoryRef.current = "phase";
          setVisible(true);
          lastMessageTimeRef.current = Date.now();
        }, 1500);
        phaseChangeTimerRef.current = null;
      }, deferDelay);
    }
    return () => {
      if (phaseChangeTimerRef.current) { clearTimeout(phaseChangeTimerRef.current); phaseChangeTimerRef.current = null; }
    };
  }, [activePhase, runState]);

  if (runState !== "running" || !currentMessage) return null;

  const categoryLabel = currentMessage.category === "phase"
    ? "CURRENT STEP"
    : currentMessage.category === "stat"
    ? "PROGRESS"
    : "DID YOU KNOW";

  const categoryColor = currentMessage.category === "phase"
    ? "rgba(0,229,255,0.6)"
    : currentMessage.category === "stat"
    ? "rgba(0,229,255,0.6)"
    : "rgba(0,184,212,0.5)";

  return (
    <div
      className="w-full px-4 py-3 overflow-hidden"
      data-testid="insight-feed"
      style={{
        background: "linear-gradient(180deg, rgba(0,229,255,0.03) 0%, transparent 100%)",
        borderTop: "1px solid rgba(0,229,255,0.06)",
      }}
    >
      <div className={`insight-feed-message ${visible ? "insight-feed-visible" : "insight-feed-hidden"}`}>
        <div className="flex items-center gap-2 mb-1">
          <div
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ background: categoryColor, boxShadow: `0 0 6px ${categoryColor}` }}
          />
          <span
            className="text-xs uppercase tracking-[0.2em] select-none"
            style={{ color: categoryColor }}
          >
            {categoryLabel}
          </span>
        </div>
        <p
          className="text-sm sm:text-base leading-relaxed select-none line-clamp-2 sm:line-clamp-none"
          style={{ color: "rgba(0,229,255,0.65)" }}
          data-testid="insight-feed-text"
        >
          {currentMessage.text}
        </p>
      </div>
    </div>
  );
}
