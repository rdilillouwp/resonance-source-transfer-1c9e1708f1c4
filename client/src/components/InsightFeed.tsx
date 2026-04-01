import { useState, useEffect, useRef, useMemo, useCallback } from "react";

type StageState = "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped";

interface PhaseTimelineEntry {
  phaseNumber: number | string;
  phaseId?: string;
  label?: string;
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
  "1": "Reading your content carefully to understand its full meaning, context, and intent before any deeper analysis begins.",
  "2": "Examining how your text is organized - its paragraphs, sections, and logical flow - to map the structural foundation.",
  "3": "Detecting the unique voice, writing style, and authorial fingerprint present throughout your content.",
  "4": "Calibrating the emotional register and tonal shifts across your content to understand its affective landscape.",
  "5": "Running a deep scan beneath the surface to uncover subtle patterns, hidden signals, and latent meaning.",
  "6": "Matching recurring themes, motifs, and structural repetitions that reveal the deeper architecture of your content.",
  "7": "Analyzing the different perspectives, viewpoints, and rhetorical positions presented or implied in your writing.",
  "8": "Cross-checking factual claims and assertions against internal evidence to verify accuracy and reliability.",
  "9": "Reviewing your content for internal consistency, ensuring arguments, claims, and evidence align throughout.",
  "9b": "Verifying the credibility of supporting evidence and ensuring analytical integrity across all findings so far.",
  "10": "Connecting contextual references, allusions, and external anchors to build a complete interpretive picture.",
  "11": "Performing an in-depth analytical pass that synthesizes structural, tonal, and thematic findings into layered insights.",
  "12": "Tracing how ideas develop, connect, and transform throughout your content to map the narrative arc.",
  "13": "Evaluating the characteristics of source material: its provenance, authority, and reliability indicators.",
  "14": "Assessing the overall depth, sophistication, and quality of your content against high analytical standards.",
  "15": "Measuring your content against rigorous quality benchmarks to ensure no important dimension is overlooked.",
  "15b": "Combining all analytical signals gathered so far into a unified assessment for final verification.",
  "16": "Running comprehensive validation checks to confirm that every finding is well-supported and internally consistent.",
  "17": "Conducting a thorough review pass to catch any remaining gaps, ambiguities, or unresolved questions.",
  "18": "Performing quality assurance on the assembled analysis to guarantee precision and completeness.",
  "19": "Generating verification credentials so your results can be independently validated at any time.",
  "20": "Assembling all verified findings into your final, structured results package.",
  "21": "Running a final quality gate to ensure everything meets the highest standards before delivery.",
  "22": "Identifying and localizing any structural weak points to provide targeted, actionable feedback.",
  "23": "Extracting any remaining subtle signals that may add nuance or depth to the final analysis.",
  "24": "Preparing and packaging your complete analysis for delivery in its final, polished form.",
  "P1": "Cataloguing the literal, surface-level observations in your content as a foundation for deeper interpretation.",
  "P2": "Parsing symbolic structures and figurative language to uncover meaning beyond the literal text.",
  "P3": "Mapping the emotional tone codes woven throughout your content to understand its psychological texture.",
  "P4": "Identifying and reconstructing sensitive experiential signals embedded in the narrative structure.",
  "P5": "Detecting the layers of identity, self-representation, and persona expressed across your writing.",
  "P6": "Building a comprehensive map of psychological resonance patterns that define your content's deeper impact.",
  "P7": "Assessing the content's readiness for reflective or therapeutic engagement based on its emotional depth.",
  "P8": "Carefully unpacking complex experiential sequences to ensure sensitive material is handled with precision.",
  "P9": "Integrating all psychological and emotional findings into a cohesive, nuanced synthesis.",
  "P10": "Compiling the final psychological profile: a complete, multi-layered portrait of your content's inner world.",
};

const DID_YOU_KNOW: string[] = [
  "This analysis can uncover meaning that even professional analysts might miss at first glance.",
  "Every analysis is unique, tailored specifically to your content.",
  "The depth of this analysis would take a human expert hours to replicate.",
  "This tool doesn't just summarize. It dissects your content layer by layer.",
  "Every result comes with a verification record for transparency and traceability.",
  "Your content is analyzed across multiple dimensions simultaneously.",
  "Your results are private. Content is never sold or shared with third parties. Usage patterns may help improve the system, but your specific inputs stay yours.",
  "Claims in your analysis are grounded in the content and designed to be traceable.",
  "The analysis typically reveals 3 to 8 layers of meaning that surface-level tools miss.",
  "This tool was designed for high-stakes content where accuracy matters.",
  "It can detect when content says one thing but structurally means another.",
  "Results can be independently verified at any time using the verification seal.",
  "A single sentence receives the same analytical rigor as a full manuscript.",
  "The system won't deliver results that don't meet its own quality standards.",
  "The analysis examines not just what is said, but how it's said. Tone, rhythm, and structure all contribute to meaning.",
  "Multiple independent analytical passes cross-validate each other, reducing the chance of false conclusions.",
  "Structural analysis can reveal organizational patterns that even the original author may not have consciously intended.",
  "The system adapts its analytical depth based on the complexity it discovers in your content.",
  "Each analytical dimension (factual, structural, tonal, thematic) is evaluated independently before being synthesized.",
  "Quality gates at multiple stages ensure that only well-supported findings make it into your final results.",
  "The analysis considers both explicit statements and implicit assumptions embedded in the text.",
  "Contextual reference mapping connects ideas across distant parts of your content that might otherwise seem unrelated.",
  "The verification system documents the analytical path behind your results, providing structured traceability you can review at any time.",
  "Emotional tone analysis goes beyond simple sentiment. It captures nuance, irony, ambivalence, and shifts in register.",
  "The system can distinguish between stylistic choices and structural weaknesses, providing feedback that respects your voice.",
  "Deep pattern analysis can surface recurring motifs that operate below the threshold of conscious awareness.",
  "Every phase builds on verified outputs from prior phases, creating a chain of analytical trust.",
  "The analysis treats your content as a complete system. Meaning emerges from the relationships between parts, not just the parts themselves.",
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
  const processing = phaseTimeline.filter(p => p.state === "processing").length;

  const progressPct = totalPhases > 0 ? Math.round((completed / totalPhases) * 100) : 0;
  if (progressPct > 0 && progressPct < 100) {
    stats.push(`${progressPct}% of the analysis is complete`);
  }

  const numericPhaseMap: Record<string, number> = {
    "1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9,
    "9b": 9, "10": 10, "11": 11, "12": 12, "13": 13, "14": 14, "15": 15,
    "15b": 15, "16": 16, "17": 17, "18": 18, "19": 19, "20": 20, "21": 21,
    "22": 22, "23": 23, "24": 24,
  };
  const completedPhaseNumbers = phaseTimeline
    .filter(p => p.state === "complete")
    .map(p => {
      const key = String(p.phaseNumber);
      return numericPhaseMap[key] ?? (typeof p.phaseNumber === "number" ? p.phaseNumber : NaN);
    })
    .filter(n => !isNaN(n));

  const structuralDone = [1, 2, 3, 4].every(n => completedPhaseNumbers.includes(n));
  const deepAnalysisDone = [5, 6, 7, 8, 9].every(n => completedPhaseNumbers.includes(n));
  const synthesisStarted = completedPhaseNumbers.some(n => n >= 10 && n <= 14);
  const qualityPhaseActive = completedPhaseNumbers.some(n => n >= 15 && n <= 16);
  const packagingActive = completedPhaseNumbers.some(n => n >= 17);

  if (structuralDone && !deepAnalysisDone) {
    stats.push("Structural analysis is complete. Now diving into deeper pattern detection.");
  } else if (deepAnalysisDone && !synthesisStarted) {
    stats.push("Deep analysis is complete. Beginning to synthesize findings across all dimensions.");
  } else if (synthesisStarted && !qualityPhaseActive) {
    stats.push("Synthesis is underway, connecting insights from multiple analytical layers.");
  } else if (qualityPhaseActive && !packagingActive) {
    stats.push("Quality verification in progress. Every finding is being validated.");
  } else if (packagingActive) {
    stats.push("Finalizing your results. Assembling the complete analysis package.");
  } else if (completed > 0 && completed < totalPhases) {
    stats.push("Your content is being analyzed with maximum depth and precision");
  }

  if (totalRetries > 0 && totalRetries <= 3) {
    stats.push("Extra quality checks are being applied to ensure accuracy");
  } else if (totalRetries > 3) {
    stats.push("Multiple quality refinement passes are running to achieve the highest precision");
  }
  if (retrying > 0) {
    stats.push("Additional analytical attention is being applied to complex sections of your content");
  }
  if (processing > 2) {
    stats.push("Multiple analytical dimensions are being evaluated in parallel");
  }
  if (totalPhases > 0 && completed >= Math.ceil(totalPhases * 0.5) && completed < Math.floor(totalPhases * 0.75)) {
    stats.push("Analysis is more than halfway complete. The most intensive work is behind us.");
  }
  if (totalPhases > 0 && completed >= Math.floor(totalPhases * 0.75) && completed < totalPhases) {
    stats.push("Almost done. Final quality checks and verification in progress.");
  }
  if (hardlocked > 0) {
    stats.push("A content boundary was detected. Adjusting the analysis to ensure result quality.");
  }
  if (integrityScore != null && integrityScore > 0) {
    stats.push(`Current quality score: ${Math.round(integrityScore)}%`);
  }
  if (globalRetries != null && globalRetries > 5) {
    stats.push("The analysis is being especially thorough with your content. This indicates rich material.");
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

const MIN_VISIBLE_MS = 20000;
const FADE_DURATION_MS = 2000;

export default function InsightFeed({ phaseTimeline, completedCount, runState, totalPhases, executionTrace, integrityScore, totalRetries: globalRetries }: InsightFeedProps) {
  const [currentMessage, setCurrentMessage] = useState<FeedMessage | null>(null);
  const [visible, setVisible] = useState(false);
  const categoryRef = useRef<MessageCategory>("phase");
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const factIndexRef = useRef(Math.floor(Math.random() * DID_YOU_KNOW.length));
  const mountedRef = useRef(true);
  const lastMessageTimeRef = useRef<number>(0);
  const pendingPhaseRef = useRef<string | null>(null);

  const activePhase = useMemo(() => {
    const active = phaseTimeline.find(p => p.state === "processing" || p.state === "retry");
    if (!active) return null;
    if (active.phaseId) {
      const id = active.phaseId;
      if (id.startsWith("phase_")) return id.replace("phase_", "");
      if (id.startsWith("psych_")) return "P" + id.replace("psych_", "");
    }
    return String(active.phaseNumber);
  }, [phaseTimeline]);

  const microStats = useMemo(
    () => extractMicroStats(phaseTimeline, completedCount, totalPhases, executionTrace, integrityScore, globalRetries),
    [phaseTimeline, completedCount, totalPhases, executionTrace, integrityScore, globalRetries]
  );

  const getNextMessage = useCallback((): FeedMessage => {
    const pending = pendingPhaseRef.current;
    if (pending && (pending as PhaseKey) in PHASE_DESCRIPTIONS) {
      pendingPhaseRef.current = null;
      categoryRef.current = "phase";
      return { text: PHASE_DESCRIPTIONS[pending as PhaseKey], category: "phase" };
    }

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

  const getNextMessageRef = useRef(getNextMessage);
  getNextMessageRef.current = getNextMessage;

  const showAndScheduleRef = useRef<() => void>(() => {});
  const scheduleRef = useRef<() => void>(() => {});

  useEffect(() => {
    showAndScheduleRef.current = () => {
      if (!mountedRef.current) return;
      if (transitionTimerRef.current) { clearTimeout(transitionTimerRef.current); transitionTimerRef.current = null; }
      if (fadeTimerRef.current) { clearTimeout(fadeTimerRef.current); fadeTimerRef.current = null; }
      setVisible(false);
      fadeTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        fadeTimerRef.current = null;
        const msg = getNextMessageRef.current();
        setCurrentMessage(msg);
        setVisible(true);
        lastMessageTimeRef.current = Date.now();
        scheduleRef.current();
      }, FADE_DURATION_MS);
    };

    scheduleRef.current = () => {
      if (transitionTimerRef.current) { clearTimeout(transitionTimerRef.current); transitionTimerRef.current = null; }
      const delay = MIN_VISIBLE_MS + Math.random() * 2000;
      transitionTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        showAndScheduleRef.current();
      }, delay);
    };
  });

  useEffect(() => {
    if (runState !== "running") {
      clearAllTimers([transitionTimerRef, fadeTimerRef]);
      pendingPhaseRef.current = null;
      setVisible(false);
      setCurrentMessage(null);
      return;
    }

    showAndScheduleRef.current();

    return () => {
      clearAllTimers([transitionTimerRef, fadeTimerRef]);
    };
  }, [runState]);

  useEffect(() => {
    if (runState !== "running") return;
    if (!activePhase || !((activePhase as PhaseKey) in PHASE_DESCRIPTIONS)) return;

    pendingPhaseRef.current = activePhase;

    const timeSinceLast = Date.now() - lastMessageTimeRef.current;
    if (timeSinceLast >= MIN_VISIBLE_MS) {
      showAndScheduleRef.current();
    } else {
      if (transitionTimerRef.current) { clearTimeout(transitionTimerRef.current); transitionTimerRef.current = null; }
      const remaining = MIN_VISIBLE_MS - timeSinceLast;
      transitionTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        showAndScheduleRef.current();
      }, remaining);
    }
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
      className="w-full px-4 sm:px-6 py-3 overflow-hidden"
      data-testid="insight-feed"
      style={{
        background: "linear-gradient(180deg, rgba(0,229,255,0.03) 0%, transparent 100%)",
        borderTop: "1px solid rgba(0,229,255,0.06)",
      }}
    >
      <div className={`insight-feed-message ${visible ? "insight-feed-visible" : "insight-feed-hidden"}`}>
        <div className="flex items-center gap-2 mb-0.5">
          <div
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ background: categoryColor, boxShadow: `0 0 6px ${categoryColor}` }}
          />
          <span
            className="text-[11px] uppercase tracking-[0.2em] select-none font-medium"
            style={{ color: categoryColor }}
          >
            {categoryLabel}
          </span>
        </div>
        <p
          className="text-sm sm:text-[15px] leading-relaxed select-none line-clamp-3 sm:line-clamp-none break-words"
          style={{ color: "rgba(0,229,255,0.7)", paddingLeft: "14px" }}
          data-testid="insight-feed-text"
        >
          {currentMessage.text}
        </p>
      </div>
    </div>
  );
}
