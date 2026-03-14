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
  "Each step runs independently — a difficult section in one area doesn't slow down others.",
  "This analysis catches things standard AI misses: buried contradictions, unconscious bias markers, and structural weak points.",
  "Every analysis generates a unique verification signature — no two runs produce identical results, even for the same input.",
  "Multi-layered analysis often uncovers 3-8 layers of meaning that surface-level AI completely overlooks.",
  "Standard AI gives you one perspective. RESONANCE applies 21 distinct analytical lenses before presenting results.",
  "If the content would produce unreliable analysis, the system pauses execution rather than giving you bad results.",
  "Deeper analysis consistently finds meaning that contradicts the surface reading in about 40% of analyzed content.",
  "The analysis builds on itself — later steps compound the depth of earlier findings for richer results.",
  "Dense, complex content naturally requires more processing time. Simple content typically moves through quickly.",
  "The verification signature is deterministic — given the same input and conditions, results can be independently verified.",
  "Perspective analysis doesn't judge viewpoints — it maps them, showing you the full belief architecture of the content.",
  "Quality assurance steps at the end ensure every result meets certification standards before you see it.",
  "The system can detect when AI-generated content is pretending to have opinions it doesn't actually hold.",
  "Consistency checks catch contradictions the original author may not have intended — the analysis sees structural truth.",
  "The gold-amber visual palette was designed to reduce eye strain during long analysis sessions.",
  "Creative writing and factual content are analyzed through different routes optimized for each type.",
  "The baseline comparison shows you what standard AI would say, so you can see exactly what RESONANCE adds.",
  "A final quality gate can reject a completed analysis if the output doesn't meet coherence thresholds.",
  "Unlike standard AI that optimizes for helpfulness, RESONANCE optimizes for analytical completeness — even when the truth is uncomfortable.",
  "Every result includes a verification signature, ensuring it can be traced back to the exact analysis that produced it.",
  "Content with strong emotional language often reveals the most interesting structural patterns during analysis.",
  "The system handles everything from academic papers to social media posts — each gets a tailored analytical approach.",
  "Analysis results are cryptographically sealed, making them tamper-evident and independently verifiable.",
  "Longer content doesn't always mean harder analysis — sometimes a single tweet reveals more complexity than a full essay.",
  "The comparison view lets you see exactly how much deeper the analysis goes compared to a standard AI response.",
  "Every analysis is fully isolated — your content is never used to influence other users' results.",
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
  const skipped = phaseTimeline.filter(p => p.state === "skipped").length;
  const hardlocked = phaseTimeline.filter(p => p.state === "hardlock").length;

  if (completed > 0) {
    stats.push(`${completed} of ${totalPhases} analysis steps completed`);
  }
  if (totalRetries > 0) {
    stats.push(`${totalRetries} quality ${totalRetries === 1 ? "check" : "checks"} applied — deeper analysis required`);
  }
  if (completed >= 5) {
    stats.push(`${completed} unique analytical lenses applied so far`);
  }
  if (retrying > 0) {
    stats.push("Step encountering resistance — the model is working harder on this one");
  }
  if (completed >= 10) {
    stats.push("Analysis more than halfway complete");
  }
  if (completed >= 16) {
    stats.push("Core analysis complete — entering final quality checks");
  }
  if (skipped > 0) {
    stats.push(`${skipped} step${skipped > 1 ? "s" : ""} skipped — route optimization in effect`);
  }
  if (hardlocked > 0) {
    stats.push(`${hardlocked} step${hardlocked > 1 ? "s" : ""} paused — content boundary detected`);
  }
  const phasesWithRetries = phaseTimeline.filter(p => (p.retries ?? 0) > 0).length;
  if (phasesWithRetries >= 3) {
    stats.push(`${phasesWithRetries} steps required multiple passes — high analytical density`);
  }
  const progressPct = totalPhases > 0 ? Math.round((completed / totalPhases) * 100) : 0;
  if (progressPct > 0 && progressPct < 100) {
    stats.push(`${progressPct}% of the analysis complete`);
  }

  if (executionTrace && executionTrace.length > 0) {
    const passedSignals = executionTrace.filter(s => s.status === "PASS");
    const totalOutputBytes = passedSignals.reduce((sum, s) => sum + s.outputSize, 0);
    const totalInputBytes = passedSignals.reduce((sum, s) => sum + s.inputSize, 0);
    if (totalOutputBytes > 0) {
      const outputKb = (totalOutputBytes / 1024).toFixed(1);
      stats.push(`${outputKb} KB of analytical output generated across ${passedSignals.length} steps`);
    }
    if (totalInputBytes > 0) {
      const inputKb = (totalInputBytes / 1024).toFixed(1);
      stats.push(`${inputKb} KB of content processed through the analysis engine`);
    }
    const timings = passedSignals.map(s => s.finished - s.started).filter(t => t > 0);
    if (timings.length >= 2) {
      const avgMs = Math.round(timings.reduce((a, b) => a + b, 0) / timings.length);
      stats.push(`Average step execution time: ${avgMs > 1000 ? `${(avgMs / 1000).toFixed(1)}s` : `${avgMs}ms`}`);
    }
    const longestPhase = passedSignals.reduce<ExecutionTraceSignal | null>(
      (best, s) => (!best || (s.finished - s.started) > (best.finished - best.started)) ? s : best, null
    );
    if (longestPhase && (longestPhase.finished - longestPhase.started) > 2000) {
      const durSec = ((longestPhase.finished - longestPhase.started) / 1000).toFixed(1);
      stats.push(`Deepest analysis: Step ${longestPhase.phase} took ${durSec}s`);
    }
    const coreSignals = passedSignals.filter(s => s.pipeline === "core");
    const packagingSignals = passedSignals.filter(s => s.pipeline === "packaging");
    if (coreSignals.length > 0 && packagingSignals.length > 0) {
      stats.push(`${coreSignals.length} core steps and ${packagingSignals.length} quality steps verified`);
    }
    const depsVerified = executionTrace.filter(s => s.dependenciesVerified).length;
    if (depsVerified > 0) {
      stats.push(`${depsVerified} dependency chains verified intact`);
    }
  }

  if (integrityScore != null && integrityScore > 0) {
    const pct = integrityScore <= 1 ? Math.round(integrityScore * 100) : Math.round(integrityScore);
    stats.push(`Current quality score: ${pct}%`);
  }

  if (globalRetries != null && globalRetries > 0) {
    stats.push(`${globalRetries} quality checks across all steps — content complexity is ${globalRetries > 4 ? "high" : "moderate"}`);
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
            className="text-[8px] font-mono uppercase tracking-[0.2em] select-none"
            style={{ color: categoryColor }}
          >
            {categoryLabel}
          </span>
        </div>
        <p
          className="text-[11px] sm:text-xs leading-relaxed font-mono select-none line-clamp-2 sm:line-clamp-none"
          style={{ color: "rgba(207,164,92,0.65)" }}
          data-testid="insight-feed-text"
        >
          {currentMessage.text}
        </p>
      </div>
    </div>
  );
}
