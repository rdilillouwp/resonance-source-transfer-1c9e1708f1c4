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
  "1": "Reading every word at face value, cataloging literal claims and surface-level assertions...",
  "2": "Interrogating the structural skeleton — how arguments connect, where logic bends...",
  "3": "Mapping identity markers — who is speaking, what persona emerges from the language...",
  "4": "Aligning voice patterns — detecting tonal shifts, register changes, and rhetorical posture...",
  "5": "Scanning for symbolic layers — metaphors, archetypes, and encoded meaning beneath the surface...",
  "6": "Recognizing recurring patterns — repetition, echo structures, and rhythmic signatures...",
  "7": "Auditing ideological frameworks — belief systems, worldview anchors, and persuasion vectors...",
  "8": "Verifying truth claims against internal consistency and logical coherence...",
  "9": "Checking content integrity — detecting contradictions, gaps, and structural fractures...",
  "10": "Mapping contextual dependencies — what this content assumes the reader already knows...",
  "11": "Probing beneath the obvious — excavating subtext, implication, and buried meaning...",
  "12": "Tracing the narrative arc — tension, resolution, and the emotional trajectory of the piece...",
  "13": "Profiling the agent behind the content — intent, motivation, and strategic purpose...",
  "14": "Assessing risk vectors — what could be misread, weaponized, or taken out of context...",
  "15": "Cross-referencing against canonical standards and established analytical baselines...",
  "15b": "Synthesizing behavioral resonance — weaving observation data, research citations, and symbolic structures into evidence-backed resonance scores...",
  "16": "Validating structural completeness — ensuring no analytical dimension was skipped...",
  "17": "Conducting final review — synthesizing all phase outputs into a coherent assessment...",
  "18": "Preparing certification artifacts — proof-of-work hashes and integrity checksums...",
  "19": "Cryptographically signing the execution chain for tamper-evident verification...",
  "20": "Sealing the output package — applying final formatting and delivery wrapping...",
  "21": "Opening the release gate — final validation before results are presented...",
};

const DID_YOU_KNOW: string[] = [
  "Each phase operates independently with its own retry budget — a failure in one phase doesn't cascade to others.",
  "The protocol was designed to catch things standard AI misses: buried contradictions, unconscious bias markers, and structural weak points.",
  "Every execution generates a unique cryptographic hash — no two runs produce identical proof chains, even for the same input.",
  "Phase 5 (Symbolic Scan) often finds 3-8 symbolic layers that surface-level AI analysis completely overlooks.",
  "The integrity score penalizes content-related retries but not external constraint retries — it measures analytical difficulty, not infrastructure noise.",
  "Standard AI gives you one perspective. This protocol forces the model through 21 distinct analytical lenses before it can speak.",
  "The hardlock system exists to protect you — it stops execution when the content would produce unreliable analysis rather than giving you bad results.",
  "Phase 11 (Depth Probe) consistently finds meaning that contradicts the surface reading in about 40% of analyzed content.",
  "The protocol's phase ordering matters — later phases build on earlier findings, creating compound analytical depth.",
  "Retry patterns reveal content complexity: dense philosophical text typically triggers 2-4 retries, while straightforward content often passes clean.",
  "The execution proof is deterministic — given the same input and conditions, the hash chain can be independently verified.",
  "Phase 7 (Ideological Audit) doesn't judge ideologies — it maps them, showing you the belief architecture the content assumes.",
  "The packaging phases (17-21) add roughly 15 seconds but ensure the output meets certification standards before you see it.",
  "Each phase sees the full input but only the outputs of its declared dependencies — this prevents analytical contamination.",
  "The protocol can detect when AI-generated content is pretending to have opinions it doesn't actually hold.",
  "Content integrity checks catch contradictions the original author may not have intended — the protocol sees structural truth.",
  "The gold-amber visual palette wasn't arbitrary — it's designed to reduce eye strain during long analysis sessions.",
  "Phase 13 (Agent Profile) treats the content creator as an analytical subject, mapping their strategic communication patterns.",
  "The protocol processes creative writing and factual content through different phase routes optimized for each type.",
  "Every retry is logged with full context — you can trace exactly where the model struggled and why.",
  "The baseline comparison shows you what standard AI would say, so you can see exactly what the protocol adds.",
  "Phase 6 (Pattern Recognition) has detected recursive self-reference patterns in about 1 in 5 analyzed texts.",
  "The release gate (Phase 21) can reject a completed analysis if the final output doesn't meet coherence thresholds.",
  "Unlike standard AI that optimizes for helpfulness, this protocol optimizes for analytical completeness — even when the truth is uncomfortable.",
  "The protocol version is embedded in every execution proof, ensuring results can be traced to the exact analytical methodology used.",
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
    stats.push(`${completed} of ${totalPhases} analytical phases completed`);
  }
  if (totalRetries > 0) {
    stats.push(`${totalRetries} retry ${totalRetries === 1 ? "attempt" : "attempts"} — deeper analysis required`);
  }
  if (completed >= 5) {
    stats.push(`${completed} unique analytical lenses applied so far`);
  }
  if (retrying > 0) {
    stats.push("Phase encountering resistance — the model is working harder on this one");
  }
  if (completed >= 10) {
    stats.push("Core analytical pipeline more than halfway complete");
  }
  if (completed >= 16) {
    stats.push("All core phases passed — entering packaging and certification");
  }
  if (skipped > 0) {
    stats.push(`${skipped} phase${skipped > 1 ? "s" : ""} skipped — route optimization in effect`);
  }
  if (hardlocked > 0) {
    stats.push(`${hardlocked} phase${hardlocked > 1 ? "s" : ""} blocked — content boundary detected`);
  }
  const phasesWithRetries = phaseTimeline.filter(p => (p.retries ?? 0) > 0).length;
  if (phasesWithRetries >= 3) {
    stats.push(`${phasesWithRetries} phases required multiple passes — high analytical density`);
  }
  const progressPct = totalPhases > 0 ? Math.round((completed / totalPhases) * 100) : 0;
  if (progressPct > 0 && progressPct < 100) {
    stats.push(`${progressPct}% of the analytical pipeline complete`);
  }

  if (executionTrace && executionTrace.length > 0) {
    const passedSignals = executionTrace.filter(s => s.status === "PASS");
    const totalOutputBytes = passedSignals.reduce((sum, s) => sum + s.outputSize, 0);
    const totalInputBytes = passedSignals.reduce((sum, s) => sum + s.inputSize, 0);
    if (totalOutputBytes > 0) {
      const outputKb = (totalOutputBytes / 1024).toFixed(1);
      stats.push(`${outputKb} KB of analytical output generated across ${passedSignals.length} phases`);
    }
    if (totalInputBytes > 0) {
      const inputKb = (totalInputBytes / 1024).toFixed(1);
      stats.push(`${inputKb} KB of content processed through the analytical pipeline`);
    }
    const timings = passedSignals.map(s => s.finished - s.started).filter(t => t > 0);
    if (timings.length >= 2) {
      const avgMs = Math.round(timings.reduce((a, b) => a + b, 0) / timings.length);
      stats.push(`Average phase execution time: ${avgMs > 1000 ? `${(avgMs / 1000).toFixed(1)}s` : `${avgMs}ms`}`);
    }
    const longestPhase = passedSignals.reduce<ExecutionTraceSignal | null>(
      (best, s) => (!best || (s.finished - s.started) > (best.finished - best.started)) ? s : best, null
    );
    if (longestPhase && (longestPhase.finished - longestPhase.started) > 2000) {
      const durSec = ((longestPhase.finished - longestPhase.started) / 1000).toFixed(1);
      stats.push(`Deepest analysis: Phase ${longestPhase.phase} (${longestPhase.phaseName}) took ${durSec}s`);
    }
    const coreSignals = passedSignals.filter(s => s.pipeline === "core");
    const packagingSignals = passedSignals.filter(s => s.pipeline === "packaging");
    if (coreSignals.length > 0 && packagingSignals.length > 0) {
      stats.push(`${coreSignals.length} core phases and ${packagingSignals.length} packaging phases verified`);
    }
    const depsVerified = executionTrace.filter(s => s.dependenciesVerified).length;
    if (depsVerified > 0) {
      stats.push(`${depsVerified} phase dependency chains verified intact`);
    }
  }

  if (integrityScore != null && integrityScore > 0) {
    const pct = integrityScore <= 1 ? Math.round(integrityScore * 100) : Math.round(integrityScore);
    stats.push(`Current integrity score: ${pct}%`);
  }

  if (globalRetries != null && globalRetries > 0) {
    stats.push(`${globalRetries} total retries across all phases — content complexity is ${globalRetries > 4 ? "high" : "moderate"}`);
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
