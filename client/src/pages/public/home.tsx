import { useState, useEffect, useRef, useMemo, useCallback, type CSSProperties } from "react";
import { useSmartSuggestions } from "@/hooks/use-smart-suggestions";
import { suggestions as welcomeSuggestions } from "@/lib/suggestion-config";
import CircularProtocolEngine from "@/components/CircularProtocolEngine";
import InsightFeed from "@/components/InsightFeed";
import { useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent,
  SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton,
  SidebarMenuItem, SidebarProvider, SidebarTrigger,
} from "@/components/ui/sidebar";
import {
  Loader2, CheckCircle2, Lock, AlertCircle, AlertTriangle, Cog, Zap, RefreshCw,
  Shield, FileText, X, Activity, Play, ScrollText, Terminal, ChevronRight, ChevronDown,
  Key, Settings2, CheckCheck, Trash2, KeyRound, ArrowLeftRight, Clock,
  Upload, XCircle, ChevronLeft, Star, ChevronUp, Square, StopCircle,
  ImageIcon, Database, Hash, Scale, Layers, Package, Type, Heart, HelpCircle, History,
  LogOut, Mail,
} from "lucide-react";
import { ANALYSIS_CATEGORIES, type AnalysisCategory, type SelectedAnalysisType } from "@/lib/analysis-types";
import { useRuntimeStats } from "@/hooks/use-runtime-stats";
import { useToast } from "@/hooks/use-toast";
import type { OutputBundle } from "@shared/canonical-types";

function HelpIcon({ text, side = "bottom", testId }: { text: string; side?: "top" | "bottom" | "left" | "right"; testId?: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={testId ?? "button-help"}
          className="shrink-0 inline-flex items-center justify-center w-5 h-5 rounded-full border border-white/10 hover:border-white/25 active:border-cyan-500/40 transition-colors cursor-help"
          aria-label="Help"
        >
          <HelpCircle className="w-3 h-3 text-white/45 hover:text-white/65 transition-colors" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align="center"
        className="text-sm leading-relaxed max-w-[240px] px-3 py-2 border-cyan-500/20 bg-[#0b1018] text-cyan-200/70 z-50"
      >
        {text}
      </PopoverContent>
    </Popover>
  );
}

// ── Constants & Types ─────────────────────────────────────────────────────────

const TOTAL_PHASES = 36;
const DEFAULT_SECS_PER_PHASE = 15;

type RunState = "idle" | "running" | "completed" | "hardlocked" | "hardlocked_reviewable" | "knowledge_gap" | "error";
type StageState = "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped";
type Section = "runtime" | "execution";
type ResultTab = "results" | "analysis" | "certification" | "actions";
type ProviderName = "openai" | "anthropic" | "gemini";

const PROVIDER_LIST: { id: ProviderName; label: string; model: string; integrated: boolean }[] = [
  { id: "openai",    label: "OpenAI",    model: "GPT-4o",            integrated: true  },
  { id: "anthropic", label: "Anthropic", model: "Claude 3.5 Sonnet", integrated: false },
  { id: "gemini",    label: "Gemini",    model: "Gemini 1.5 Flash",  integrated: false },
];

interface TimelineStage { name: string; state: StageState; retries?: number }

interface PhaseTimelineEntry {
  phaseNumber: number | string;
  state: "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped";
  retries: number;
  externalConstraintRetries?: number;
}

interface ExecutionProof {
  runId: string;
  protocolVersion: string;
  provider: string;
  totalRetries: number;
  externalConstraintRetries?: number;
  contentRetries?: number;
  hardlocks: number;
  integrityScore: number;
  inputHash: string;
  executionHash: string;
  validationResult: "CERTIFIED" | "BLOCKED";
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

interface PublicStatus {
  status: "running" | "completed" | "hardlocked" | "hardlocked_reviewable" | "cancelled" | "knowledge_gap";
  provider?: string;
  completedCount: number;
  currentPhaseIndex?: number;
  routePhaseCount: number;
  totalRetries?: number;
  externalConstraintRetries?: number;
  contentRetries?: number;
  standardOutput: string | null; standardLoading: boolean; standardError: string | null;
  protocolOutput: string | null; protocolComplete: boolean;
  hardlockReason: string | null;
  knowledgeGapDetected?: boolean;
  phaseTimeline?: PhaseTimelineEntry[];
  integrityScore?: number;
  proof?: ExecutionProof | null;
  estimatedCostUsd?: number | null;
  estimatedWaterMl?: number | null;
  executionTrace?: ExecutionTraceSignal[] | null;
  serverStartedAt?: number;
  serverCompletedAt?: number | null;
}

interface ComparisonSessionResult {
  sessionId: number;
  provider: string;
  status: "running" | "completed" | "hardlocked" | "failed" | "knowledge_gap";
  completedCount: number;
  routePhaseCount: number;
  standardOutput: string | null;
  standardLoading: boolean;
  standardError: string | null;
  protocolOutput: string | null;
  protocolComplete: boolean;
  hardlockReason: string | null;
  knowledgeGapDetected?: boolean;
}

interface ComparisonGroupStatus {
  comparisonGroupId: string;
  sessions: ComparisonSessionResult[];
  allComplete: boolean;
}

interface CrossModelSummary {
  summary: string;
  modelRankings: { provider: string; strengths: string[]; weaknesses: string[] }[];
  bestModel: { provider: string; reason: string } | null;
  keyDifferences: string[];
  vocabularyAnalysis: string;
}

// ── Shared ETA hook ──────────────────────────────────────────────────────────

function useEta(completedCount: number, elapsedSeconds: number, routePhaseCount: number, runState: RunState) {
  const etaRef = useRef<{ targetSecs: number; snapshotElapsed: number; lastCompleted: number } | null>(null);

  return useMemo(() => {
    if (runState !== "running") {
      etaRef.current = null;
      return null;
    }
    const remaining = routePhaseCount - completedCount;
    if (remaining <= 0) return null;

    if (completedCount <= 0 || elapsedSeconds <= 0) {
      return remaining * DEFAULT_SECS_PER_PHASE;
    }

    const rawEta = Math.round((elapsedSeconds / completedCount) * remaining);
    if (!etaRef.current || etaRef.current.lastCompleted !== completedCount) {
      etaRef.current = { targetSecs: rawEta, snapshotElapsed: elapsedSeconds, lastCompleted: completedCount };
    }
    const { targetSecs, snapshotElapsed } = etaRef.current;
    const delta = elapsedSeconds - snapshotElapsed;
    return Math.max(0, targetSecs - delta);
  }, [completedCount, elapsedSeconds, routePhaseCount, runState]);
}

// ── Animated Background ───────────────────────────────────────────────────────

function AnimatedBackground() {
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
      <div className="absolute inset-0 neural-grid" />
      <div className="absolute top-[-5%] left-[15%] w-[600px] h-[500px] ambient-glow-gold" />
      <div className="absolute bottom-[10%] right-[10%] w-[500px] h-[400px] ambient-glow-amber" />
      <div className="absolute top-[50%] left-[60%] w-[400px] h-[300px] ambient-glow-warm" />
    </div>
  );
}

// ── Circular Gauge ────────────────────────────────────────────────────────────

function CircularGauge({ score, label, size = 108 }: { score: number | null; label: string; size?: number }) {
  const r = 40;
  const circ = 2 * Math.PI * r;
  const safeScore = score ?? 0;
  const offset = score === null ? circ : circ * (1 - safeScore / 100);
  const color = score === null ? "rgba(255,255,255,0.1)"
    : safeScore === 100 ? "#4ade80"
    : safeScore >= 80  ? "#fbbf24"
    : safeScore > 0    ? "#e11d48"
    : "#ef4444";
  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 100 100" className="absolute inset-0">
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="7" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="7"
          strokeDasharray={circ} strokeDashoffset={offset}
          strokeLinecap="round" transform="rotate(-90 50 50)" className="gauge-circle" />
      </svg>
      <div className="relative text-center select-none">
        <div className="font-bold font-mono leading-none" style={{ fontSize: size < 90 ? 14 : 18, color }}>
          {score === null ? "—" : `${safeScore}%`}
        </div>
        <div className="text-sm uppercase tracking-wider text-white/55 mt-0.5">{label}</div>
      </div>
    </div>
  );
}

// ── Pipeline Timeline ─────────────────────────────────────────────────────────

function nodeClass(s: StageState) {
  switch (s) {
    case "complete":   return "node-complete" + " border border-[#00e5ff]/40 bg-[#1a1200]/60";
    case "processing": return "node-active" + " border border-[#66f0ff]/70 bg-[#1a1200]/40";
    case "retry":      return "node-retry" + " border border-yellow-500/60 bg-yellow-950/50";
    case "hardlock":   return "node-hardlock" + " border border-destructive/60 bg-red-950/50";
    case "skipped":    return "border border-white/5 bg-white/[0.01] opacity-35";
    default:           return "border border-white/8 bg-white/[0.02]";
  }
}
function nodeTextClass(s: StageState) {
  switch (s) {
    case "complete":   return "text-[#00e5ff]/80";
    case "processing": return "text-[#66f0ff]";
    case "retry":      return "text-yellow-400/80";
    case "hardlock":   return "text-destructive";
    case "skipped":    return "text-white/40 line-through";
    default:           return "text-white/50";
  }
}
function connectorClass(s: StageState) {
  switch (s) {
    case "complete":   return "bg-[#00e5ff]/30 connector-active";
    case "processing": return "bg-[#00e5ff]/30 connector-processing";
    case "hardlock":   return "bg-destructive/30";
    case "skipped":    return "bg-white/[0.03]";
    default:           return "bg-white/5";
  }
}
function NodeIcon({ state }: { state: StageState }) {
  const cls = "w-3.5 h-3.5";
  switch (state) {
    case "complete":   return <CheckCircle2 className={`${cls} text-[#00e5ff]`} />;
    case "processing": return <Loader2 className={`${cls} animate-spin`} style={{ color: "#00e5ff" }} />;
    case "retry":      return <RefreshCw className={`${cls} text-yellow-400 animate-spin`} />;
    case "hardlock":   return <Lock className={`${cls} text-destructive`} />;
    case "skipped":    return <div className="w-1.5 h-0.5 rounded-full bg-white/15" />;
    default:           return <div className="w-2 h-2 rounded-full bg-white/15" />;
  }
}

function PipelineTimeline({ stages }: { stages: TimelineStage[] }) {
  return (
    <div className="w-full overflow-x-auto">
      <div className="flex items-start gap-0 min-w-max mx-auto py-1">
        {stages.map((stage, idx) => (
          <div key={stage.name} className="flex items-center">
            <div className="flex flex-col items-center gap-2">
              <div className="relative">
                <div className={`w-9 h-9 rounded-full border-2 flex items-center justify-center transition-all duration-500 ${nodeClass(stage.state)}`}
                  data-testid={`pipeline-node-${idx + 1}`}>
                  <NodeIcon state={stage.state} />
                </div>
                {(stage.retries ?? 0) > 0 && stage.state !== "skipped" && (
                  <div className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-yellow-500 border border-black/40 flex items-center justify-center z-10">
                    <span className="text-[12px] font-bold text-black leading-none">{stage.retries}</span>
                  </div>
                )}
              </div>
              <span className={`text-sm uppercase tracking-wider transition-colors duration-300 ${nodeTextClass(stage.state)}`}>
                {stage.name}
              </span>
            </div>
            {idx < stages.length - 1 && (
              <div className={`w-14 h-[2px] mx-2 mb-5 rounded-full transition-all duration-500 ${connectorClass(stage.state)}`} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Right Telemetry Panel ─────────────────────────────────────────────────────

function PhaseExecutionTimeline({ phases }: { phases: PhaseTimelineEntry[] }) {
  const stateColor: Record<string, string> = {
    complete: "rgba(0,229,255,0.95)",
    processing: "rgba(0,229,255,0.90)",
    pending: "rgba(255,255,255,0.12)",
    skipped: "rgba(255,255,255,0.06)",
    hardlock: "rgba(255,92,92,0.7)",
    retry: "rgba(225,29,72,0.7)",
  };
  const stateLabel: Record<string, string> = {
    complete: "Done", processing: "Running", pending: "Waiting",
    skipped: "Skipped", hardlock: "Blocked", retry: "Rechecked",
  };

  return (
    <SystemBundleCard title="Step Execution Timeline" icon={Activity}>
      <div className="grid grid-cols-4 sm:grid-cols-7 gap-1">
        {phases.map(p => (
          <div key={p.phaseNumber} className="flex flex-col items-center gap-0.5">
            <div className="w-6 h-6 rounded flex items-center justify-center text-[12px] font-mono font-bold"
              style={{ background: stateColor[p.state] || "rgba(255,255,255,0.08)", color: p.state === "skipped" || p.state === "pending" ? "rgba(255,255,255,0.55)" : "#0a0e14" }}>
              {p.phaseNumber}
            </div>
            <span className="text-[12px] font-mono" style={{ color: stateColor[p.state] || "rgba(255,255,255,0.2)" }}>
              {stateLabel[p.state] || p.state}
            </span>
            {p.retries > 0 && (
              <span className="text-[12px] font-mono" style={{ color: "rgba(225,29,72,0.6)" }}>×{p.retries}</span>
            )}
          </div>
        ))}
      </div>
    </SystemBundleCard>
  );
}

const TRACE_PHASE_NAMES: Record<string, string> = {
  "1": "Content Reading",
  "2": "Structural Examination",
  "3": "Voice & Style Detection",
  "4": "Emotional Tone Calibration",
  "5": "Deep Pattern Scan",
  "6": "Theme & Motif Matching",
  "7": "Perspective Analysis",
  "8": "Fact Cross-Check",
  "9": "Consistency Review",
  "9b": "Evidence Credibility Check",
  "10": "Contextual Reference Mapping",
  "11": "In-Depth Analysis",
  "12": "Idea Flow Tracing",
  "13": "Source Evaluation",
  "14": "Depth & Quality Assessment",
  "15": "Quality Benchmarking",
  "15b": "Signal Combination",
  "16": "Validation Checks",
  "17": "Review Pass",
  "18": "Quality Assurance",
  "19": "Verification Generation",
  "20": "Results Assembly",
  "21": "Final Quality Gate",
  "22": "Weak Point Localization",
  "23": "Residual Signal Extraction",
  "24": "Output Delivery",
  "P1": "Literal Observation Cataloguing",
  "P2": "Symbolic Structure Parsing",
  "P3": "Emotional Tone Mapping",
  "P4": "Experiential Signal Detection",
  "P5": "Identity Layer Detection",
  "P6": "Resonance Mapping",
  "P7": "Readiness Assessment",
  "P8": "Experiential Sequence Analysis",
  "P9": "Psychological Synthesis",
  "P10": "Profile Compilation",
};

function humanizeReason(reason: string): string {
  if (/prerequisite.*has not passed/i.test(reason)) {
    return "Waiting for a prior analysis step to complete";
  }
  if (/dependency.*not met/i.test(reason)) {
    return "Required earlier steps have not finished yet";
  }
  if (/timeout/i.test(reason)) {
    return "This step took longer than expected and was stopped";
  }
  if (/skipped.*not required/i.test(reason) || /not applicable/i.test(reason)) {
    return "This step was not needed for your content";
  }
  if (/skipped.*optional/i.test(reason)) {
    return "This optional step was bypassed";
  }
  if (/hardlock/i.test(reason)) {
    return "A content boundary prevented this step from completing";
  }
  if (/empty.*output/i.test(reason) || /no.*output/i.test(reason)) {
    return "This step did not produce results for your content";
  }
  if (/retry.*exceeded/i.test(reason) || /max.*retries/i.test(reason)) {
    return "Quality standards could not be met after multiple attempts";
  }
  if (/input.*too.*short/i.test(reason) || /insufficient.*input/i.test(reason)) {
    return "Not enough content was available for this analytical step";
  }
  if (/phase_\w+|phase \d+/i.test(reason)) {
    return "Waiting for a prior analysis step to finish";
  }
  return "This step could not complete due to internal validation conditions";
}

function getPhaseGroupSummary(signals: ExecutionTraceSignal[]): string | null {
  const passedIds = new Set(
    signals
      .filter(s => s.status === "PASS")
      .map(s => s.phaseId ? s.phaseId.replace(/^phase_/, "") : String(s.phase))
  );
  const structuralIds = ["1", "2", "3", "4"];
  const deepAnalysisIds = ["5", "6", "7", "8", "9"];
  const synthesisIds = ["10", "11", "12", "13", "14"];
  const validationIds = ["15", "16"];

  const allStructural = structuralIds.every(id => passedIds.has(id));
  const allDeep = deepAnalysisIds.every(id => passedIds.has(id));
  const allSynthesis = synthesisIds.every(id => passedIds.has(id));
  const allValidation = validationIds.every(id => passedIds.has(id));

  if (allValidation) return "All core analysis and validation complete";
  if (allSynthesis) return "Synthesis and integration complete — moving to validation";
  if (allDeep) return "Deep analysis complete — entering synthesis stage";
  if (allStructural) return "Structural analysis complete — beginning deep analysis";
  return null;
}

function ExecutionTracePanel({ signals }: { signals: ExecutionTraceSignal[] }) {
  const statusColors: Record<string, string> = {
    PASS: "rgba(0,229,255,0.95)",
    FAILED: "rgba(255,92,92,0.8)",
    BLOCKED: "rgba(225,29,72,0.7)",
    SKIPPED: "rgba(255,255,255,0.2)",
    PARTIAL: "rgba(139,92,246,0.7)",
  };

  const coreSignals = signals.filter(s => s.pipeline === "core");
  const packagingSignals = signals.filter(s => s.pipeline === "packaging");

  const expectedCoreCount = 16;
  const passedCoreCount = coreSignals.filter(s => s.status === "PASS").length;
  const hasIncompleteCore = passedCoreCount < expectedCoreCount || coreSignals.some(s => s.status !== "PASS" && s.status !== "SKIPPED");

  const coreGroupSummary = getPhaseGroupSummary(coreSignals);

  const normalizePhaseKey = (signal: ExecutionTraceSignal): string => {
    if (signal.phaseId) {
      const normalized = signal.phaseId.replace(/^phase_/, "");
      if (TRACE_PHASE_NAMES[normalized]) return normalized;
    }
    return String(signal.phase);
  };

  const renderSignalRow = (s: ExecutionTraceSignal, idx: number) => {
    const phaseKey = normalizePhaseKey(s);
    const phaseName = TRACE_PHASE_NAMES[phaseKey] || s.phaseName || `Step ${s.phase}`;
    const displayReason = s.blockReason ? humanizeReason(s.blockReason) : s.failureReason ? humanizeReason(s.failureReason) : s.skipReason ? humanizeReason(s.skipReason) : null;

    return (
      <div key={`${s.phaseId}-${s.started}-${idx}`} className="flex flex-col gap-0.5 py-1" style={{ borderBottom: "1px solid rgba(0,229,255,0.04)" }}>
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded flex items-center justify-center text-[12px] font-mono font-bold shrink-0"
            style={{ background: statusColors[s.status] || "rgba(255,255,255,0.08)", color: s.status === "SKIPPED" ? "rgba(255,255,255,0.3)" : "#0a0e14" }}>
            {s.phase}
          </div>
          <span className="text-[12px] font-mono font-bold shrink-0 w-12" style={{ color: statusColors[s.status] || "rgba(255,255,255,0.3)" }}>
            {s.status}
          </span>
          <span className="text-[12px] font-mono text-white/55 flex-1 truncate">{phaseName}</span>
          <span className="text-[12px] font-mono text-white/55 shrink-0">
            {s.dependenciesVerified ? "ok" : "check"}
          </span>
          <span className="text-[12px] font-mono text-white/55 shrink-0">
            {s.finished - s.started}ms
          </span>
        </div>
        {displayReason && (
          <span className="text-[12px] font-mono pl-7 truncate" style={{ color: s.blockReason ? "rgba(225,29,72,0.5)" : s.failureReason ? "rgba(255,92,92,0.5)" : "rgba(255,255,255,0.15)" }}>
            {displayReason}
          </span>
        )}
      </div>
    );
  };

  return (
    <SystemBundleCard title="Step Execution Trace" icon={Activity}>
      {coreSignals.length > 0 && (
        <div>
          <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Core Analysis (1-16)</div>
          {coreSignals.map(renderSignalRow)}
          {coreGroupSummary && (
            <div className="text-[12px] font-mono px-2 py-1.5 mt-1 rounded" style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.12)", color: "rgba(0,229,255,0.7)" }}>
              {coreGroupSummary}
            </div>
          )}
        </div>
      )}
      {packagingSignals.length > 0 && (
        <div className="mt-2">
          <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Quality Assurance (17-21)</div>
          {hasIncompleteCore && (
            <div className="text-[12px] font-mono px-2 py-1 rounded mb-1" style={{ background: "rgba(225,29,72,0.08)", border: "1px solid rgba(225,29,72,0.15)", color: "rgba(225,29,72,0.6)" }}>
              Quality checks running on partial analysis results
            </div>
          )}
          {packagingSignals.map(renderSignalRow)}
        </div>
      )}
      {signals.length === 0 && (
        <div className="text-[12px] font-mono text-white/55">No execution signals recorded yet.</div>
      )}
    </SystemBundleCard>
  );
}

function ExecutionProofPanel({ proof, integrityScore }: { proof: ExecutionProof; integrityScore?: number }) {
  return (
    <SystemBundleCard title="Verification / Checksums" icon={Shield}>
      <SystemBundleField label="Run ID" value={proof.runId} />
      <SystemBundleField label="Version" value={proof.protocolVersion} />
      <SystemBundleField label="Provider" value={proof.provider} />
      <SystemBundleField label="Input Hash" value={proof.inputHash} />
      <SystemBundleField label="Verification ID" value={proof.executionHash} />
      <SystemBundleField label="Quality Score" value={integrityScore != null ? `${(integrityScore * 100).toFixed(1)}%` : undefined} />
      <SystemBundleField label="Quality Checks" value={String(proof.totalRetries)} />
      <SystemBundleField label="Paused Steps" value={String(proof.hardlocks)} />
      <SystemBundleField label="Result" value={proof.validationResult} />
    </SystemBundleCard>
  );
}

// ── Command Input ─────────────────────────────────────────────────────────────

function ProviderPanel({
  selectedProvider, onSelectProvider, byokKeys, onSaveKey, onClearKey,
  multiSelectMode, selectedProviders, onToggleProvider, onSetMultiSelectMode,
  adminIntegratedProviders,
}: {
  selectedProvider: ProviderName;
  onSelectProvider: (p: ProviderName) => void;
  byokKeys: Record<string, string>;
  onSaveKey: (provider: ProviderName, key: string) => void;
  onClearKey: (provider: ProviderName) => void;
  multiSelectMode: boolean;
  selectedProviders: ProviderName[];
  onToggleProvider: (p: ProviderName) => void;
  onSetMultiSelectMode: (enabled: boolean) => void;
  adminIntegratedProviders: string[];
}) {
  const [editTarget, setEditTarget] = useState<ProviderName | null>(null);
  const [keyInput, setKeyInput] = useState("");

  const isEffectivelyIntegrated = (pid: string) => {
    const pInfo = PROVIDER_LIST.find(x => x.id === pid);
    return pInfo?.integrated || adminIntegratedProviders.includes(pid);
  };

  const handleSelect = (p: ProviderName) => {
    if (!isEffectivelyIntegrated(p) && !byokKeys[p]) {
      setEditTarget(p); setKeyInput("");
      return;
    }
    if (multiSelectMode) {
      onToggleProvider(p);
    } else {
      onSelectProvider(p); setEditTarget(null);
    }
  };

  const handleSave = () => {
    if (!editTarget || !keyInput.trim()) return;
    onSaveKey(editTarget, keyInput.trim());
    if (multiSelectMode) {
      onToggleProvider(editTarget);
    } else {
      onSelectProvider(editTarget);
    }
    setEditTarget(null); setKeyInput("");
  };

  const handleClear = (p: ProviderName, e: React.MouseEvent) => {
    e.stopPropagation();
    onClearKey(p);
    if (!multiSelectMode && selectedProvider === p) onSelectProvider("openai");
    if (editTarget === p) setEditTarget(null);
  };

  const isProviderSelected = (p: ProviderName) =>
    multiSelectMode ? selectedProviders.includes(p) : selectedProvider === p;

  return (
    <div className="glass-panel rounded-xl overflow-hidden" style={{ border: "1px solid rgba(168,130,255,0.10)" }}>
      <div className="px-3 sm:px-4 py-1.5 sm:py-2 border-b flex items-center gap-2" style={{ borderColor: "rgba(168,130,255,0.08)", background: "rgba(168,130,255,0.02)" }}>
        <Settings2 className="w-3 h-3 shrink-0" style={{ color: "rgba(168,130,255,0.88)" }} />
        <span className="text-xs uppercase tracking-widest text-white/55 truncate">AI Model</span>
        <HelpIcon testId="help-provider-config" text={multiSelectMode ? "Select up to 3 models to compare side-by-side" : "Choose which AI model analyzes your content"} />
        <div className="ml-auto flex items-center gap-2 shrink-0">
          <button
            data-testid="button-toggle-compare-mode"
            onClick={() => onSetMultiSelectMode(!multiSelectMode)}
            className={`flex items-center gap-1.5 text-xs px-2 py-0.5 rounded transition-all ${
              multiSelectMode
                ? "border border-purple-400/40 text-purple-300/80"
                : "border border-white/10 text-white/55 hover:border-white/20 hover:text-white/65"
            }`}
            style={multiSelectMode ? { background: "rgba(168,130,255,0.08)" } : {}}
          >
            <ArrowLeftRight className="w-2.5 h-2.5" />
            {multiSelectMode ? "Compare Mode" : "Compare"}
          </button>
        </div>
      </div>
      {multiSelectMode && (
        <div className="px-3 py-1.5 border-b border-white/5 flex items-center gap-2" style={{ background: "rgba(168,130,255,0.03)" }}>
          <Layers className="w-2.5 h-2.5" style={{ color: "rgba(168,130,255,0.85)" }} />
          <span className="text-xs" style={{ color: "rgba(168,130,255,0.85)" }}>
            Select up to 3 models · {selectedProviders.length}/3 selected
          </span>
        </div>
      )}
      <div className="p-2.5 grid grid-cols-3 gap-2">
        {PROVIDER_LIST.map(p => {
          const selected = isProviderSelected(p.id);
          const effectiveIntegrated = isEffectivelyIntegrated(p.id);
          const hasKey = effectiveIntegrated || !!byokKeys[p.id];
          const disabled = multiSelectMode && !selected && selectedProviders.length >= 3;
          return (
            <button
              key={p.id}
              data-testid={`button-provider-${p.id}`}
              onClick={() => !disabled && handleSelect(p.id)}
              className={`text-left rounded-lg border p-2 transition-all duration-200 relative ${
                selected
                  ? "border-purple-400/40 shadow-[0_0_10px_rgba(168,130,255,0.12)]"
                  : disabled
                  ? "border-white/5 bg-white/[0.01] opacity-40 cursor-not-allowed"
                  : "border-white/8 bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]"
              }`}
            >
              {multiSelectMode && (
                <div className={`absolute top-1.5 right-1.5 w-3.5 h-3.5 rounded border flex items-center justify-center transition-all ${
                  selected ? "border-purple-400/60 bg-purple-400/20" : "border-white/15 bg-white/[0.02]"
                }`}>
                  {selected && <CheckCheck className="w-2 h-2" style={{ color: "#a882ff" }} />}
                </div>
              )}
              <div className="flex items-start justify-between gap-1 mb-1">
                <span className="text-xs font-medium text-white/70">{p.label}</span>
                {!effectiveIntegrated && hasKey && !multiSelectMode && (
                  <button
                    data-testid={`button-clear-key-${p.id}`}
                    onClick={(e) => handleClear(p.id, e)}
                    className="text-white/50 hover:text-red-400/70 transition-colors"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
              <div className="text-[11px] text-white/50 mb-1 truncate">{p.model}</div>
              {p.integrated ? (
                <div className="flex items-center gap-1 text-[11px]" style={{ color: "rgba(168,130,255,0.70)" }}>
                  <CheckCheck className="w-2 h-2" />
                  Ready
                </div>
              ) : adminIntegratedProviders.includes(p.id) ? (
                <div data-testid={`status-admin-key-${p.id}`} className="flex items-center gap-1 text-[11px]" style={{ color: "rgba(168,130,255,0.70)" }}>
                  <Key className="w-2 h-2" />
                  Available
                </div>
              ) : hasKey ? (
                <div className="flex items-center gap-1 text-[11px]" style={{ color: "rgba(168,130,255,0.85)" }}>
                  <Key className="w-2 h-2" />
                  Key Active
                </div>
              ) : (
                <div className="flex items-center gap-1 text-[11px] text-white/45">
                  <Lock className="w-2 h-2" />
                  Needs API Key
                </div>
              )}
            </button>
          );
        })}
      </div>
      {editTarget && (
        <div className="px-3 pb-3 border-t border-white/5 pt-3">
          <div className="text-xs mb-1.5 flex items-center gap-1.5" style={{ color: "rgba(229,233,240,0.68)" }}>
            <Key className="w-2.5 h-2.5" style={{ color: "rgba(168,130,255,0.85)" }} />
            Enter {editTarget.toUpperCase()} API Key
          </div>
          <div className="text-[11px] text-white/50 mb-1">
            Your key is used only in this browser session and is never stored on our servers.
          </div>
          {editTarget === "anthropic" && (
            <div className="text-[11px] mb-2" style={{ color: "rgba(168,130,255,0.88)" }}>
              Get your API key at <span style={{ color: "rgba(168,130,255,0.85)" }}>console.anthropic.com</span> → API Keys
            </div>
          )}
          {editTarget === "gemini" && (
            <div className="text-[11px] mb-2" style={{ color: "rgba(168,130,255,0.88)" }}>
              Get your API key at <span style={{ color: "rgba(168,130,255,0.85)" }}>aistudio.google.com</span> → Get API Key
            </div>
          )}
          {editTarget !== "anthropic" && editTarget !== "gemini" && (
            <div className="mb-2" />
          )}
          <div className="flex gap-2">
            <input
              data-testid={`input-apikey-${editTarget}`}
              type="password"
              placeholder={`${editTarget === "anthropic" ? "sk-ant-..." : "AIzaSy..."}`}
              value={keyInput}
              onChange={e => setKeyInput(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") handleSave(); }}
              className="flex-1 rounded-md px-2.5 py-1 text-xs font-mono text-white/70 placeholder:text-white/50 focus:outline-none"
              style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(168,130,255,0.15)", fontSize: "16px" }}
            />
            <Button
              data-testid={`button-save-key-${editTarget}`}
              onClick={handleSave}
              disabled={!keyInput.trim()}
              size="sm"
              className="text-xs shrink-0"
              style={{ background: "rgba(168,130,255,0.85)", color: "#0b0f14" }}
            >
              Save Key
            </Button>
            <Button
              data-testid="button-cancel-key"
              onClick={() => setEditTarget(null)}
              size="sm"
              variant="outline"
              className="text-xs border-white/10 text-white/55 hover:text-white/70 shrink-0"
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

const CONTENT_TYPE_OPTIONS: { value: "auto" | "interpretive" | "factual"; label: string; desc: string }[] = [
  { value: "auto",         label: "Auto-Detect",      desc: "Detected from input" },
  { value: "factual",      label: "Factual",           desc: "Documents, news, technical" },
  { value: "interpretive", label: "Interpretive / Art",desc: "Art, dreams, poetry, creative" },
];

const IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".gif", ".webp"];
const TEXT_EXTS = [".txt", ".md", ".csv", ".json"];
const IMAGE_ACCEPT = IMAGE_EXTS.join(",");
const TEXT_ACCEPT = TEXT_EXTS.join(",");
const ALL_ACCEPT = `${TEXT_ACCEPT},${IMAGE_ACCEPT}`;

const ACCEPTED_FILE_TYPES: Record<ProviderName, { exts: string[]; accept: string }> = {
  openai:    { exts: [...TEXT_EXTS, ...IMAGE_EXTS], accept: ALL_ACCEPT },
  anthropic: { exts: [...TEXT_EXTS, ...IMAGE_EXTS], accept: ALL_ACCEPT },
  gemini:    { exts: [...TEXT_EXTS, ...IMAGE_EXTS], accept: ALL_ACCEPT },
};

const INPUT_LIMIT = 10000;

// ── AnalysisTypeSelector ──────────────────────────────────────────────────────

function AnalysisTypeSelector({
  analysisType,
  setAnalysisType,
  disabled,
}: {
  analysisType: SelectedAnalysisType | null;
  setAnalysisType: (v: SelectedAnalysisType | null) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<AnalysisCategory | null>(null);
  const { categories: dynamicCategories } = useRuntimeStats();

  function selectType(cat: AnalysisCategory, typeId: string, typeName: string) {
    setAnalysisType({
      categoryId: cat.id,
      typeId,
      typeName,
      categoryShortName: cat.shortName,
      contentType: cat.contentType,
      minTime: cat.minTime,
      maxTime: cat.maxTime,
      timeColor: cat.timeColor,
    });
    setActiveCategory(null);
    setOpen(false);
  }

  function handleOpenChange(next: boolean) {
    if (disabled) return;
    setOpen(next);
    if (!next) setActiveCategory(null);
  }

  return (
    <div className="flex items-center gap-2">
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <button
            data-testid="button-analysis-type-selector"
            disabled={disabled}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all min-w-0 flex-1 cursor-pointer ${
              analysisType
                ? "border-[#00e5ff]/25 bg-[#00e5ff]/[0.06] text-white/80 hover:border-[#00e5ff]/40 hover:bg-[#00e5ff]/[0.09]"
                : "border-white/15 bg-white/[0.05] text-white/70 hover:border-white/25 hover:bg-white/[0.08] hover:text-white/80"
            } disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            {analysisType ? (
              <>
                <span className="text-white/60 shrink-0 font-medium">{analysisType.categoryShortName}</span>
                <span className="text-white/40 shrink-0">·</span>
                <span className="text-white/80 flex-1 truncate text-left">{analysisType.typeName}</span>
                <span className="text-white/40 shrink-0">·</span>
                <span className={`font-bold shrink-0 ${analysisType.timeColor}`}>{analysisType.minTime}–{analysisType.maxTime} min</span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-white/50" />
              </>
            ) : (
              <>
                <span className="flex-1 text-left text-white/70">Auto — Default</span>
                <span className="text-sm text-white/50 shrink-0">may take longer</span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-white/50" />
              </>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align="start"
          sideOffset={4}
          className="w-[min(380px,calc(100vw-2rem))] p-0 bg-[#0d0d0d] border border-white/10 shadow-2xl"
        >
          {activeCategory ? (
            <>
              <div className="px-3 py-2.5 border-b border-white/5 flex items-center gap-2">
                <button
                  data-testid="button-back-categories"
                  onClick={() => setActiveCategory(null)}
                  className="text-white/55 hover:text-white/70 transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-sm text-white/60 flex-1">{activeCategory.fullName}</span>
                <span className={`text-sm font-bold ${activeCategory.timeColor}`}>
                  {activeCategory.minTime}–{activeCategory.maxTime} min
                </span>
              </div>
              <div className="px-3 py-2 border-b border-white/5">
                <p className="text-sm text-white/55 leading-relaxed">{activeCategory.description}</p>
              </div>
              <div className="divide-y divide-white/[0.04] max-h-56 overflow-y-auto">
                {activeCategory.types.map(type => (
                  <button
                    key={type.id}
                    data-testid={`analysis-type-${type.id}`}
                    onClick={() => selectType(activeCategory, type.id, type.name)}
                    className="w-full text-left px-3 py-2.5 hover:bg-white/[0.04] transition-colors group"
                  >
                    <div className="text-sm text-white/70 group-hover:text-white/80 transition-colors">{type.name}</div>
                    <div className="text-sm text-white/50 mt-0.5 leading-relaxed">{type.description}</div>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 p-2 max-h-[70vh] overflow-y-auto">
              {dynamicCategories.map(cat => (
                <button
                  key={cat.id}
                  data-testid={`analysis-category-${cat.id}`}
                  onClick={() => {
                    if (cat.isFullProtocol) {
                      selectType(cat, cat.types[0].id, cat.types[0].name);
                    } else {
                      setActiveCategory(cat);
                    }
                  }}
                  className={`relative text-left px-3 py-2.5 rounded-lg border transition-all group ${
                    cat.isFullProtocol
                      ? "border-[#00e5ff]/35 hover:border-[#00e5ff]/55 shadow-[0_0_12px_rgba(0,229,255,0.08)]"
                      : "border-white/8 bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/15"
                  }`}
                  style={cat.isFullProtocol ? { background: "rgba(0,229,255,0.04)" } : undefined}
                >
                  <div className="text-sm text-white/75 group-hover:text-white/80 transition-colors mb-0.5 font-medium">{cat.shortName}</div>
                  <div className="text-sm text-white/50 leading-relaxed line-clamp-2">{cat.description}</div>
                  <div className={`text-sm font-bold mt-1.5 ${cat.timeColor}`}>{cat.minTime}–{cat.maxTime} min</div>
                </button>
              ))}
            </div>
          )}
        </PopoverContent>
      </Popover>
      {analysisType && !disabled && (
        <button
          data-testid="button-clear-analysis-type"
          onClick={() => setAnalysisType(null)}
          className="text-white/50 hover:text-white/65 transition-colors shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

// ── CommandInput ──────────────────────────────────────────────────────────────

function CommandInput({ input, setInput, onRun, runState, selectedProvider, contentType, setContentType, imageData, setImageData, viewOnly, isAdmin, analysisType, setAnalysisType, notifyEmail, setNotifyEmail, disableMemory, setDisableMemory }: {
  input: string; setInput: (v: string) => void;
  onRun: () => void; runState: RunState;
  selectedProvider: ProviderName;
  contentType: "auto" | "interpretive" | "factual";
  setContentType: (v: "auto" | "interpretive" | "factual") => void;
  imageData: string | null;
  setImageData: (v: string | null) => void;
  viewOnly?: boolean;
  isAdmin?: boolean;
  analysisType: SelectedAnalysisType | null;
  setAnalysisType: (v: SelectedAnalysisType | null) => void;
  notifyEmail: string;
  setNotifyEmail: (v: string) => void;
  disableMemory: boolean;
  setDisableMemory: (v: boolean) => void;
}) {
  const isRunning = runState === "running";
  const selectedOption = CONTENT_TYPE_OPTIONS.find(o => o.value === contentType)!;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const fileConfig = ACCEPTED_FILE_TYPES[selectedProvider];
  const suggestions = useSmartSuggestions();
  const [isInputFocused, setIsInputFocused] = useState(false);
  const showSuggestionOverlay = !input.trim() && !isRunning && !isInputFocused;
  const { tierTimes } = useRuntimeStats();
  const { toast } = useToast();

  const isImageFile = (file: File) => file.type.startsWith("image/");

  function handleSetAnalysisType(v: SelectedAnalysisType | null) {
    setAnalysisType(v);
    if (v) setContentType(v.contentType);
  }

  const MAX_FILE_SIZE_MB = 10;
  const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_FILE_SIZE_BYTES) {
      toast({
        title: "File too large",
        description: `The selected file exceeds the ${MAX_FILE_SIZE_MB}MB limit. Please choose a smaller file.`,
        variant: "destructive",
      });
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    if (isImageFile(file)) {
      reader.onload = (ev) => {
        const dataUrl = (ev.target?.result as string) ?? "";
        setImageData(dataUrl);
        setInput("");
        setUploadedFileName(file.name);
      };
      reader.readAsDataURL(file);
    } else {
      reader.onload = (ev) => {
        const text = (ev.target?.result as string) ?? "";
        setInput(isAdmin ? text : text.slice(0, INPUT_LIMIT));
        setImageData(null);
        setUploadedFileName(file.name);
      };
      reader.readAsText(file);
    }
    e.target.value = "";
  }

  function clearUpload() {
    setInput("");
    setImageData(null);
    setUploadedFileName(null);
  }

  return (
    <div className="glass-panel rounded-xl overflow-hidden command-input" style={{ border: "1px solid rgba(74,222,128,0.10)" }}>
      <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-b flex flex-wrap items-center gap-x-2 gap-y-1 justify-between" style={{ borderColor: "rgba(74,222,128,0.08)", background: "rgba(74,222,128,0.02)" }}>
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(74,222,128,0.88)" }} />
          <span className="text-sm font-semibold uppercase tracking-wider shrink-0" style={{ color: "rgba(229,233,240,0.60)" }}>Your Content</span>
          <span className="hidden sm:inline text-sm" style={{ color: "rgba(74,222,128,0.38)" }} data-testid="text-runtime-tagline">— Paste text or upload a file to analyze</span>
          <HelpIcon testId="help-submit-input" text="Paste or type the content you want analyzed, or upload a file" />
        </div>
        <div className="flex items-center gap-2 text-[12px] font-mono border px-2 sm:px-3 py-1 rounded-md shrink-0" style={{ borderColor: "rgba(74,222,128,0.12)", color: "rgba(229,233,240,0.65)" }}>
          <div className="w-1.5 h-1.5 rounded-full" style={{ background: "rgba(74,222,128,0.90)", boxShadow: "0 0 4px rgba(74,222,128,0.80)" }} />
          {PROVIDER_LIST.find(p => p.id === selectedProvider)?.label ?? "OpenAI"}
        </div>
      </div>
      {!input.trim() && !isRunning && (
        <div className="px-3 sm:px-5 py-2.5 border-b border-white/5" data-testid="section-getting-started">
          <p className="text-[13px] font-mono leading-relaxed mb-2" style={{ color: "rgba(229,233,240,0.72)" }}>
            Paste any text, upload a document, or describe something personal. Choose an analysis type and content type, then hit Analyze.
          </p>
          <div className="space-y-1.5">
            <div className="flex items-start gap-2">
              <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
              <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>Select a provider below or bring your own API key</span>
            </div>
            <div className="flex items-start gap-2">
              <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
              <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>Enter your content in the command input area</span>
            </div>
            <div className="flex items-start gap-2">
              <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
              <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>Results arrive in 3–12 minutes depending on depth</span>
            </div>
          </div>
        </div>
      )}
      {/* Analysis type selector */}
      <div className="px-3 sm:px-5 py-2.5 border-b border-white/5 flex items-center gap-2 sm:gap-3 min-w-0">
        <span className="text-sm font-semibold uppercase tracking-wider shrink-0" style={{ color: "rgba(74,222,128,0.65)" }}>Focus Area</span>
        <HelpIcon testId="help-analysis" text="Choose a specific focus area for targeted analysis depth, or leave on Auto for general analysis. Deeper modes take longer but uncover more." />
        <AnalysisTypeSelector
          analysisType={analysisType}
          setAnalysisType={handleSetAnalysisType}
          disabled={isRunning}
        />
      </div>
      {/* File upload row */}
      <div className="px-3 sm:px-5 py-2 border-b border-white/5 flex items-center gap-2 flex-wrap">
        <input
          ref={fileInputRef}
          type="file"
          accept={fileConfig.accept}
          className="hidden"
          data-testid="input-file-upload"
          onChange={handleFileChange}
          disabled={isRunning}
        />
        <button
          data-testid="button-upload-file"
          onClick={() => !isRunning && fileInputRef.current?.click()}
          disabled={isRunning}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[12px] font-mono tracking-wide border border-white/10 text-white/55 hover:text-white/75 hover:border-white/20 transition-all disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
        >
          <Upload className="w-3 h-3" />
          Upload File
        </button>
        <HelpIcon testId="help-upload" text="Upload text files (.txt, .md, .csv, .json) or images (.jpg, .png, .webp, .gif) for analysis. You can also paste content directly." />
        {uploadedFileName ? (
          <div className="flex items-center gap-2 text-[12px] font-mono min-w-0" style={{ color: "rgba(74,222,128,0.88)" }}>
            {imageData ? (
              <img src={imageData} alt="preview" className="w-6 h-6 rounded object-cover border border-white/10 shrink-0" data-testid="img-upload-preview" />
            ) : (
              <FileText className="w-3 h-3 shrink-0" />
            )}
            <span className="truncate max-w-[180px]">{uploadedFileName}</span>
            <button
              data-testid="button-clear-upload"
              onClick={clearUpload}
              disabled={isRunning}
              className="text-white/55 hover:text-white/75 transition-colors ml-0.5 shrink-0"
            >
              <XCircle className="w-3 h-3" />
            </button>
          </div>
        ) : (
          <span className="text-[12px] font-mono text-white/55">
            Text (.txt .md .csv .json) or image (.jpg .png .webp .gif)
          </span>
        )}
      </div>
      <div className="m-3 sm:m-4 rounded-lg" style={{ background: "rgba(74,222,128,0.03)", border: "1px solid rgba(74,222,128,0.12)", boxShadow: "inset 0 1px 0 rgba(74,222,128,0.05), inset 0 2px 8px rgba(0, 0, 0, 0.3)" }}>
        {showSuggestionOverlay && (
          <div className="px-4 pt-3 pb-1 pointer-events-none flex flex-col gap-1" data-testid="suggestion-overlay">
            <span
              className="text-base transition-opacity duration-500 ease-in-out"
              style={{ opacity: suggestions.visible ? 0.50 : 0, color: "rgba(74,222,128,0.90)" }}
              data-testid="text-suggestion-main"
            >
              {suggestions.current.main}
            </span>
          </div>
        )}
        <Textarea
          data-testid="input-subject"
          placeholder={suggestions.visible ? suggestions.current.helper : "Paste or type your text here..."}
          value={input}
          autoComplete="off"
          onChange={e => {
            setInput(e.target.value);
            suggestions.onInputChange(e.target.value);
          }}
          onFocus={() => {
            setIsInputFocused(true);
            suggestions.onFocus();
          }}
          onBlur={() => {
            setIsInputFocused(false);
            suggestions.onBlur(input);
          }}
          disabled={isRunning}
          className="resize-none h-32 border-0 bg-transparent text-base focus-visible:ring-0 rounded-none text-white/80 placeholder:text-white/50"
          style={{ fontSize: "16px" }}
        />
      </div>
      {/* Content type selector */}
      <div className="px-3 sm:px-5 py-2.5 border-t border-white/5 flex items-center gap-2 sm:gap-3 flex-wrap">
        <span className="text-sm text-white/55 uppercase tracking-wider shrink-0">Content Type</span>
        <HelpIcon testId="help-content-type" text="Auto-Detect figures out your content type automatically. Factual is for news, research, and documents. Interpretive/Art is for poetry, fiction, dreams, and creative writing." />
        <div className="flex items-center gap-1 flex-wrap" data-testid="toggle-content-type">
          {CONTENT_TYPE_OPTIONS.map(opt => (
            <button
              key={opt.value}
              data-testid={`content-type-${opt.value}`}
              onClick={() => !isRunning && setContentType(opt.value)}
              disabled={isRunning}
              className={`px-2 sm:px-2.5 py-1 rounded text-[12px] sm:text-[12px] font-mono tracking-wide transition-all ${
                contentType === opt.value
                  ? "border"
                  : "text-white/55 border border-white/8 hover:text-white/65 hover:border-white/15"
              }`}
          style={contentType === opt.value ? { background: "rgba(74,222,128,0.15)", color: "rgba(74,222,128,0.95)", borderColor: "rgba(74,222,128,0.88)" } : undefined}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <span className="text-[12px] font-mono text-white/50 ml-1 hidden sm:inline">{selectedOption.desc}</span>
      </div>
      {!isRunning && !viewOnly && (
        <div className="px-3 sm:px-5 py-2 border-t border-white/5 flex items-center gap-2">
          <Mail className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(74,222,128,0.45)" }} />
          <input
            type="email"
            data-testid="input-notify-email"
            placeholder="Email for notification when done (optional)"
            value={notifyEmail}
            onChange={e => setNotifyEmail(e.target.value)}
            className="flex-1 bg-transparent text-xs font-mono text-white/70 placeholder:text-white/30 outline-none border-none"
            style={{ fontSize: "16px", lineHeight: "1.5" }}
          />
          {notifyEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) && (
            <span className="text-[10px] font-mono text-red-400/60 shrink-0">Invalid email</span>
          )}
        </div>
      )}
      <div className="px-3 sm:px-5 py-1.5 border-t border-white/5 flex items-center gap-3">
        <label className="flex items-center gap-2 cursor-pointer select-none" data-testid="toggle-disable-memory">
          <input
            type="checkbox"
            checked={disableMemory}
            onChange={e => setDisableMemory(e.target.checked)}
            className="w-3.5 h-3.5 accent-cyan-500 rounded"
          />
          <span className="text-[11px] font-mono text-white/50">Run without memory</span>
        </label>
      </div>
      <div className="px-3 sm:px-5 py-1.5 border-t border-white/5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className={`text-[12px] font-mono tabular-nums transition-colors ${!isAdmin && input.length >= INPUT_LIMIT ? "text-red-400/70" : !isAdmin && input.length > INPUT_LIMIT * 0.9 ? "text-yellow-400/60" : "text-white/55"}`}>
            {input.length.toLocaleString()}{!isAdmin ? ` / ${INPUT_LIMIT.toLocaleString()}` : ""}
          </span>
          {!isAdmin && <HelpIcon testId="help-char-limit" text="Maximum input length is 10,000 characters. Longer content can be uploaded as a file." />}
        </div>
        {!isAdmin && input.length >= INPUT_LIMIT && (
          <span className="text-[12px] font-mono text-red-400/60">Input limit reached</span>
        )}
      </div>
      <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-t border-white/5 flex items-center justify-between gap-2 sm:gap-3">
        {viewOnly ? (
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[12px] sm:text-[12px] font-mono font-bold px-2 py-0.5 rounded border tracking-widest shrink-0"
              style={{ background: "rgba(74,222,128,0.08)", borderColor: "rgba(74,222,128,0.38)", color: "rgba(74,222,128,0.90)" }}
              data-testid="badge-view-only">VIEW ONLY</span>
            <span className="text-[12px] sm:text-[12px] font-mono hidden sm:inline" style={{ color: "rgba(229,233,240,0.68)" }}>Results from your run are displayed below.</span>
          </div>
        ) : (
          <div className="text-[12px] sm:text-[12px] font-mono text-white/50 flex items-center gap-2">
            <div className="w-1 h-1 rounded-full" style={isRunning ? { background: "rgba(74,222,128,0.95)", boxShadow: "0 0 4px rgba(74,222,128,0.88)" } : { background: "rgba(255,255,255,0.20)" }} />
            {isRunning ? "EXECUTING..." : "READY"}
          </div>
        )}
        <Button
          data-testid="button-run-protocol"
          onClick={viewOnly ? undefined : onRun}
          disabled={viewOnly || (!input.trim() && !imageData) || isRunning || (!isAdmin && input.length > INPUT_LIMIT)}
          size="sm"
          className="font-orbitron tracking-widest text-sm min-w-[120px] sm:min-w-[160px] shrink-0"
          style={viewOnly
            ? { background: "rgba(74,222,128,0.08)", color: "rgba(74,222,128,0.92)", cursor: "not-allowed", boxShadow: "none" }
            : { background: "rgba(74,222,128,0.95)", color: "#0b0f14", boxShadow: isRunning ? "none" : "0 0 20px rgba(74,222,128,0.38)" }}>
          {isRunning
            ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />ANALYZING...</>
            : <><Zap className="w-3.5 h-3.5 mr-2" />ANALYZE</>}
        </Button>
      </div>
      {isRunning && (
        <div className="px-3 sm:px-5 py-2 border-t border-white/[0.03] space-y-1" data-testid="background-run-notice">
          <div className="flex items-center justify-center gap-2 text-[12px] font-mono" style={{ color: "rgba(74,222,128,0.65)" }}>
            <Shield className="w-3 h-3 shrink-0" />
            <span>Running server-side — you can safely close this tab and return later to view results.</span>
          </div>
          <div className="flex items-center justify-center gap-2 text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>
            <span data-testid="text-email-notification-info">
            {notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim())
              ? `Notification will be sent to ${notifyEmail.trim()} when complete.`
              : "Email notification will be sent when your analysis completes (if configured)."}
          </span>
          </div>
        </div>
      )}
      {!isRunning && (
        <div className="px-3 sm:px-5 py-2 border-t border-white/[0.03] space-y-1.5">
          <div className="flex items-center justify-center gap-1.5 text-[12px] sm:text-[12px] font-mono text-white/50">
            <Clock className="w-3 h-3 shrink-0" />
            {analysisType ? (
              <>
                <span className="hidden sm:inline">{analysisType.typeName}</span>
                <span className="hidden sm:inline text-white/55">·</span>
                <span className={`font-bold ${analysisType.timeColor}`}>{analysisType.minTime}–{analysisType.maxTime} min</span>
                <span className="text-white/55">·</span>
                <span>Do not refresh</span>
              </>
            ) : (
              <span>Select an analysis type above · {tierTimes.analysis.min}–{tierTimes.full.max} min range · Do not refresh</span>
            )}
          </div>
          <div className="text-[12px] sm:text-[12px] font-mono text-center" style={{ color: "rgba(229,233,240,0.62)" }}>
            Uncover insights other AI tools miss — verified, traceable, and uniquely yours
          </div>
        </div>
      )}
    </div>
  );
}

// ── Comparison Panels ─────────────────────────────────────────────────────────

const PHASE_STATE_INFO: Record<string, { label: string; desc: string }> = {
  pending:    { label: "Queued",              desc: "This analysis stage is queued and waiting to begin." },
  processing: { label: "In Progress",         desc: "This stage is actively being processed right now." },
  complete:   { label: "Complete",            desc: "This stage completed successfully with no issues." },
  retry:      { label: "Correction Applied",  desc: "An output quality check required a correction. This stage re-ran to meet quality standards." },
  hardlock:   { label: "Review Required",     desc: "This stage required additional review. Output was held for compliance assessment." },
  skipped:    { label: "Not Run",             desc: "This stage was not required for the selected analysis type." },
};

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

function PhaseDotGrid({ phaseTimeline }: { phaseTimeline: PhaseTimelineEntry[] }) {
  return (
    <div className="flex flex-wrap gap-1.5 px-4 pb-3" data-testid="phase-dot-grid">
      {phaseTimeline.map(entry => (
        <PhaseDot key={entry.phaseNumber} {...entry} />
      ))}
    </div>
  );
}

import { DiffPanel } from "@/components/diff-panel";

type OutputMode = "user" | "system";


function SystemBundleField({ label, value }: { label: string; value: string | number | boolean | null | undefined }) {
  const display = value === null || value === undefined || value === "" ? (
    <span style={{ color: "rgba(229,233,240,0.60)" }}>—</span>
  ) : (
    <span style={{ color: "rgba(229,233,240,0.72)" }}>{String(value)}</span>
  );
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>{label}</span>
      <p className="text-[12px] font-mono leading-relaxed">{display}</p>
    </div>
  );
}

function SystemBundleList({ label, items }: { label: string; items: string[] | undefined }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>{label}</span>
      {!items?.length ? (
        <span className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.60)" }}>—</span>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {items.map((item, i) => (
            <span key={i} className="text-[12px] font-mono px-1.5 py-0.5 rounded"
              style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.12)", color: "rgba(229,233,240,0.90)" }}>
              {item}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function SystemBundleCard({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <div className="rounded-xl overflow-hidden" style={{ background: "rgba(11,15,20,0.6)", border: "1px solid rgba(0,229,255,0.08)" }}>
      <div className="px-4 py-2.5 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(0,229,255,0.06)" }}>
        <Icon className="w-3 h-3" style={{ color: "rgba(0,229,255,0.95)" }} />
        <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.90)" }}>{title}</span>
      </div>
      <div className="p-4 space-y-2">
        {children}
      </div>
    </div>
  );
}

function RawPhaseOutputs({ sessionId, accessToken }: { sessionId: number; accessToken: string | null }) {
  const { data, isLoading } = useQuery<{ phaseOutputs: { phaseId: string | null; output: string | null; createdAt: string }[] }>({
    queryKey: ["/api/public/sessions", sessionId, "phases"],
    queryFn: async () => {
      const res = await fetch(`/api/public/sessions/${sessionId}/phases`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Phases not available");
      return res.json();
    },
    enabled: !!sessionId && !!accessToken,
    staleTime: 60000,
  });

  if (isLoading) {
    return (
      <div className="glass-panel rounded-xl p-4 flex items-center gap-3 animate-fade-up" data-testid="panel-raw-phases-loading">
        <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(0,229,255,0.92)" }} />
        <span className="text-xs font-mono" style={{ color: "rgba(0,229,255,0.95)" }}>Loading raw phase outputs…</span>
      </div>
    );
  }

  const outputs = data?.phaseOutputs ?? [];
  if (outputs.length === 0) return null;

  return (
    <div className="space-y-3 animate-fade-up" data-testid="panel-raw-phase-outputs">
      <div className="flex items-center gap-2 px-1">
        <ScrollText className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.90)" }} />
        <span className="text-[12px] font-mono uppercase tracking-[0.2em] font-semibold" style={{ color: "rgba(0,229,255,0.92)" }}>
          RAW STEP OUTPUTS
        </span>
      </div>
      <div className="space-y-3">
        {outputs.map((phase, i) => (
          <div key={i} className="glass-panel rounded-xl border border-white/5 overflow-hidden">
            <div className="px-4 py-2 border-b border-white/5 bg-white/[0.02] flex items-center justify-between">
              <span className="text-[12px] font-mono text-white/55 tracking-widest uppercase">
                {`Step ${i + 1}`}
              </span>
              {phase.createdAt && (
                <span className="text-[12px] font-mono" style={{ color: "rgba(0,229,255,0.38)" }}>
                  {new Date(phase.createdAt).toLocaleTimeString()}
                </span>
              )}
            </div>
            <pre className="p-4 text-[12px] font-mono text-white/70 whitespace-pre-wrap leading-relaxed max-h-[400px] overflow-y-auto">
              {phase.output ?? "—"}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}

function SystemModeArtifacts({ sessionId, accessToken }: { sessionId: number; accessToken: string | null }) {
  const { data: bundle, isLoading, isError } = useQuery<OutputBundle>({
    queryKey: ["/api/sessions", sessionId, "output-bundle"],
    queryFn: async () => {
      const res = await fetch(`/api/sessions/${sessionId}/output-bundle`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Bundle not available");
      return res.json();
    },
    enabled: !!sessionId && !!accessToken,
    staleTime: 60000,
  });

  if (isLoading) {
    return (
      <div className="glass-panel rounded-xl p-6 flex items-center justify-center gap-3 animate-fade-up" data-testid="panel-system-artifacts-loading">
        <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(0,229,255,0.92)" }} />
        <span className="text-xs font-mono" style={{ color: "rgba(0,229,255,0.95)" }}>Assembling system artifacts…</span>
      </div>
    );
  }

  if (isError || !bundle) {
    return (
      <div className="glass-panel rounded-xl p-4 flex items-center gap-3 animate-fade-up" style={{ borderColor: "rgba(255,92,92,0.15)" }} data-testid="panel-system-artifacts-error">
        <AlertCircle className="w-4 h-4 shrink-0" style={{ color: "rgba(255,92,92,0.50)" }} />
        <span className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.62)" }}>System artifacts not available for this session.</span>
      </div>
    );
  }

  const litObs = bundle.literalObservation;
  const symInt = bundle.symbolicInterpretation;
  const copy = bundle.copyVariants;
  const tags = bundle.tagBlocks;

  return (
    <div className="space-y-3 animate-fade-up" data-testid="panel-system-artifacts">
      <div className="flex items-center gap-2 px-1">
        <Database className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.90)" }} />
        <span className="text-[12px] font-mono uppercase tracking-[0.2em] font-semibold" style={{ color: "rgba(0,229,255,0.92)" }}>
          SYSTEM ARTIFACTS — SESSION {sessionId}
        </span>
        <span className="text-[12px] font-mono ml-auto" style={{ color: "rgba(0,229,255,0.92)" }}>
          {bundle.generatedAt ? new Date(bundle.generatedAt).toLocaleString() : ""}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <SystemBundleCard title="Validation Record" icon={CheckCircle2}>
          <SystemBundleField label="Passed" value={String(bundle.validationResult?.passed)} />
          <SystemBundleField label="Corrections Applied" value={bundle.validationResult?.correctionsApplied} />
          <SystemBundleField label="Repass Triggered" value={String(bundle.validationResult?.repassTriggered)} />
          <SystemBundleList label="Errors" items={bundle.validationResult?.errors} />
        </SystemBundleCard>

        <SystemBundleCard title="Isolation Check" icon={Lock}>
          <SystemBundleField label="Contamination Detected" value={String(bundle.isolationCheck?.contaminationDetected)} />
          <SystemBundleField label="Memory Reference Used" value={String(bundle.isolationCheck?.memoryReferenceUsed)} />
          <SystemBundleField label="Execution Integrity" value={String(bundle.isolationCheck?.executionIntegrity)} />
        </SystemBundleCard>

        <SystemBundleCard title="Audit Summary" icon={Activity}>
          <SystemBundleField label="Timestamp" value={bundle.auditLog?.timestamp} />
          <SystemBundleField label="Asset ID" value={bundle.auditLog?.assetId} />
          <SystemBundleField label="Passes Completed" value={bundle.auditLog?.passesCompleted} />
          <SystemBundleField label="Corrections" value={bundle.auditLog?.corrections} />
          <SystemBundleField label="Paused Steps" value={bundle.auditLog?.hardlocks} />
          <SystemBundleField label="User Overrides" value={bundle.auditLog?.userOverrides} />
          <SystemBundleField label="Logic Tests" value={bundle.auditLog?.logicTests} />
          <SystemBundleField label="Final Status" value={bundle.auditLog?.finalStatus} />
        </SystemBundleCard>

        <SystemBundleCard title="Asset Identity" icon={Package}>
          <SystemBundleField label="Asset ID" value={bundle.asset?.assetId} />
          <SystemBundleField label="Version" value={bundle.asset?.protocolVersion} />
          <SystemBundleField label="Source Type" value={bundle.asset?.sourceType} />
          <SystemBundleField label="Created" value={bundle.asset?.createdAt} />
          <SystemBundleField label="Source Reference" value={bundle.asset?.sourceReference} />
        </SystemBundleCard>

        <SystemBundleCard title="Content Reading" icon={FileText}>
          <SystemBundleField label="Surface Layer" value={litObs?.surfaceLayer} />
          <SystemBundleField label="Structural Layer" value={litObs?.structuralLayer} />
          <SystemBundleField label="Contextual Layer" value={litObs?.contextualLayer} />
          <SystemBundleField label="Compositional Analysis" value={litObs?.compositionalAnalysis} />
          <SystemBundleField label="Detail Inventory" value={litObs?.detailInventory} />
        </SystemBundleCard>

        <SystemBundleCard title="Deep Interpretation" icon={Layers}>
          <SystemBundleField label="Irony & Contradiction" value={symInt?.ironyAndContradiction} />
          <SystemBundleField label="Nostalgia & Memory" value={symInt?.nostalgiaAndMemory} />
          <SystemBundleField label="Identity Subtext" value={symInt?.identitySubtext} />
          <SystemBundleField label="Protest & Defiance" value={symInt?.protestAndDefiance} />
          <SystemBundleField label="Metaphorical Content" value={symInt?.metaphoricalContent} />
          <SystemBundleField label="Emotional Projection" value={symInt?.emotionalProjection} />
          <SystemBundleField label="Symbolic Thesis" value={symInt?.symbolicThesis} />
        </SystemBundleCard>

        <SystemBundleCard title="Copy Variants" icon={Type}>
          <SystemBundleField label="Variant A" value={copy?.variantA} />
          <SystemBundleField label="Variant B" value={copy?.variantB} />
          <SystemBundleField label="Variant C" value={copy?.variantC} />
        </SystemBundleCard>

        <SystemBundleCard title="Title Suggestions" icon={Type}>
          <SystemBundleList label="Titles" items={bundle.titleSuggestions?.titles} />
        </SystemBundleCard>

        <SystemBundleCard title="Tag Blocks" icon={Hash}>
          <SystemBundleList label="UWP Tags" items={tags?.uwpTags} />
          <SystemBundleList label="Stealth Tags" items={tags?.stealthTags} />
          <SystemBundleList label="Wix Tags" items={tags?.wixTags} />
          <SystemBundleList label="Instagram Hashtags" items={tags?.instagramHashtags} />
        </SystemBundleCard>

        <SystemBundleCard title="Identity Status" icon={Shield}>
          <SystemBundleField label="Tier" value={bundle.identityStatus?.tier} />
          <SystemBundleField label="Confidence" value={bundle.identityStatus?.confidence} />
          <SystemBundleField label="Rationale" value={bundle.identityStatus?.rationale} />
        </SystemBundleCard>

        <SystemBundleCard title="Legal Tier" icon={Scale}>
          <SystemBundleField label="Tier" value={bundle.legalTier?.tier} />
          <SystemBundleField label="Rationale" value={bundle.legalTier?.rationale} />
          <SystemBundleList label="Warnings" items={bundle.legalTier?.warnings} />
          <SystemBundleList label="Routing Flags" items={bundle.legalTier?.routingFlags} />
        </SystemBundleCard>
      </div>
    </div>
  );
}



function MultiModelComparisonView({
  groupStatus, elapsedSeconds, crossModelSummary, onRequestSummary, summaryLoading,
}: {
  groupStatus: ComparisonGroupStatus | null;
  elapsedSeconds: number;
  crossModelSummary: CrossModelSummary | null;
  onRequestSummary: () => void;
  summaryLoading: boolean;
}) {
  if (!groupStatus) return null;

  const fmtTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return m > 0 ? `${m}m ${s.toString().padStart(2, "0")}s` : `${s}s`;
  };

  const getProviderLabel = (p: string) => PROVIDER_LIST.find(x => x.id === p)?.label ?? p;
  const allDone = groupStatus.allComplete;
  const completedOrDoneCount = groupStatus.sessions.filter(s => s.status !== "running").length;

  return (
    <div className="space-y-4 animate-fade-up" data-testid="panel-multimodel-comparison">
      <div className="flex items-center gap-3 px-1">
        <ArrowLeftRight className="w-4 h-4" style={{ color: "rgba(0,229,255,0.88)" }} />
        <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>
          Multi-Model Comparison · {completedOrDoneCount}/{groupStatus.sessions.length} complete
        </span>
        {!allDone && (
          <span className="text-[12px] font-mono text-white/50 ml-auto">{fmtTime(elapsedSeconds)} elapsed</span>
        )}
      </div>

      <div className={`grid gap-4 ${
        groupStatus.sessions.length === 1 ? "grid-cols-1 lg:grid-cols-2" :
        groupStatus.sessions.length === 2 ? "grid-cols-1 lg:grid-cols-2" :
        "grid-cols-1 lg:grid-cols-3"
      }`}>
        {groupStatus.sessions.map((session) => {
          const isRunning = session.status === "running";
          const isFailed = session.status === "failed";
          const isHardlocked = session.status === "hardlocked";
          const isCompleted = session.status === "completed";
          const isKnowledgeGap = session.status === "knowledge_gap";
          const progress = session.routePhaseCount > 0 ? session.completedCount / session.routePhaseCount : 0;

          return (
            <div key={session.sessionId} className="space-y-3" data-testid={`comparison-model-${session.provider}`}>
              <div className={`rounded-xl overflow-hidden flex flex-col border transition-all duration-500 ${
                isFailed ? "border-red-500/20 bg-red-950/5" :
                isHardlocked ? "border-red-500/15 bg-red-950/5" :
                isKnowledgeGap ? "border-amber-500/20" :
                isCompleted ? "border-[#00e5ff]/20" :
                isRunning ? "border-[#00e5ff]/15" : "border-white/8"
              }`} style={isCompleted ? { background: "rgba(26, 18, 0, 0.12)" } : isKnowledgeGap ? { background: "rgba(30, 20, 0, 0.12)" } : {}}>
                <div className="px-3 py-2 border-b border-white/5 flex items-center justify-between" style={{ background: "rgba(255,255,255,0.02)" }}>
                  <div className="flex items-center gap-2">
                    <div className={`w-1.5 h-1.5 rounded-full ${isRunning ? "animate-pulse" : ""}`}
                      style={{ background: isFailed ? "#ef4444" : isHardlocked ? "#ef4444" : isKnowledgeGap ? "#f59e0b" : isCompleted ? "#00e5ff" : isRunning ? "#00e5ff" : "rgba(255,255,255,0.2)" }} />
                    <span className="text-[12px] font-mono font-bold text-white/65">{getProviderLabel(session.provider)}</span>
                    <span className="text-[12px] font-mono text-white/50">BASELINE</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isFailed && (
                      <span className="text-[12px] font-mono font-bold px-1.5 py-0.5 rounded bg-red-950/40 border border-red-500/30 text-red-400" data-testid={`badge-failed-${session.provider}`}>
                        FAILED
                      </span>
                    )}
                    {isHardlocked && (
                      <span className="text-[12px] font-mono font-bold px-1.5 py-0.5 rounded bg-red-950/40 border border-red-500/30 text-red-400">
                        REVIEW REQUIRED
                      </span>
                    )}
                    {isKnowledgeGap && (
                      <span className="text-[12px] font-mono font-bold px-1.5 py-0.5 rounded" style={{ background: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.30)", color: "rgba(245,158,11,0.75)" }}
                        data-testid={`badge-knowledge-gap-${session.provider}`}>
                        KNOWLEDGE GAP
                      </span>
                    )}
                    {isCompleted && (
                      <span className="text-[12px] font-mono px-1.5 py-0.5 rounded" style={{ background: "rgba(0,229,255,0.1)", border: "1px solid rgba(0,229,255,0.38)", color: "rgba(0,229,255,0.7)" }}>
                        DONE
                      </span>
                    )}
                    {isRunning && (
                      <span className="text-[12px] font-mono px-1.5 py-0.5 rounded animate-pulse" style={{ background: "rgba(0,229,255,0.08)", border: "1px solid rgba(0,229,255,0.2)", color: "rgba(0,229,255,0.88)" }}>
                        <Loader2 className="w-2 h-2 animate-spin inline mr-1" />{session.completedCount}/{session.routePhaseCount}
                      </span>
                    )}
                  </div>
                </div>
                <div className="p-3 min-h-[120px] flex flex-col">
                  {session.standardError && !session.standardOutput ? (
                    <div className="flex items-center gap-2 text-[12px] text-white/55 m-auto font-mono">{session.standardError}</div>
                  ) : session.standardLoading ? (
                    <div className="flex items-center gap-2 text-[12px] text-white/55 m-auto font-mono">
                      <Loader2 className="w-3 h-3 animate-spin" />Generating...
                    </div>
                  ) : session.standardOutput ? (
                    <pre className="text-[12px] font-mono text-white/70 whitespace-pre-wrap break-words leading-relaxed flex-1 max-h-[300px] overflow-y-auto">
                      {session.standardOutput}
                    </pre>
                  ) : isRunning ? (
                    <div className="flex flex-col items-center justify-center flex-1 gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(0,229,255,0.90)" }} />
                      <div className="w-full h-0.5 rounded-full overflow-hidden" style={{ background: "rgba(0,229,255,0.06)" }}>
                        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.max(5, progress * 100)}%`, background: "rgba(0,229,255,0.92)" }} />
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center flex-1 text-[12px] font-mono text-white/55">No output</div>
                  )}
                </div>
              </div>

              <div className={`rounded-xl overflow-hidden flex flex-col border transition-all duration-500 ${
                isFailed ? "border-red-500/10 bg-red-950/5" :
                isHardlocked ? "border-red-500/15" :
                isCompleted ? "border-[#00e5ff]/25 shadow-[0_0_20px_rgba(0,229,255,0.06)]" :
                "border-[#00e5ff]/10"
              }`} style={isCompleted ? { background: "rgba(26,18,0,0.15)" } : {}}>
                <div className={`px-3 py-2 border-b flex items-center justify-between ${isHardlocked ? "border-red-500/10 bg-red-950/10" : "border-[#00e5ff]/8"}`}
                  style={!isHardlocked ? { background: "rgba(0,229,255,0.03)" } : {}}>
                  <div className="flex items-center gap-2">
                    <Shield className="w-3 h-3" style={{ color: isHardlocked ? "#ef4444" : "#00e5ff" }} />
                    <span className="text-[12px] font-mono font-bold" style={{ color: isHardlocked ? "rgba(239,68,68,0.7)" : "rgba(0,229,255,0.7)" }}>
                      {getProviderLabel(session.provider)}
                    </span>
                    <span className="text-sm" style={{ color: "rgba(0,229,255,0.92)" }}>Analysis</span>
                  </div>
                  {session.protocolComplete && (
                    <span className="text-sm px-1.5 py-0.5 rounded" style={{ background: "rgba(0,229,255,0.1)", border: "1px solid rgba(0,229,255,0.38)", color: "#00e5ff" }}>
                      <CheckCircle2 className="w-2 h-2 inline mr-1" />Complete
                    </span>
                  )}
                </div>
                <div className="p-3 min-h-[120px] flex flex-col">
                  {isHardlocked && !session.protocolOutput ? (
                    <div className="flex flex-col items-center justify-center flex-1 gap-2 text-center">
                      <Lock className="w-4 h-4 text-red-400/70" />
                      <span className="text-[12px] font-mono text-red-400/60">Content could not be approved</span>
                    </div>
                  ) : session.protocolOutput ? (
                    <pre className="text-[12px] font-mono text-white/65 whitespace-pre-wrap break-words leading-relaxed flex-1 max-h-[300px] overflow-y-auto">
                      {session.protocolOutput}
                    </pre>
                  ) : isFailed ? (
                    <div className="flex flex-col items-center justify-center flex-1 gap-2">
                      <AlertCircle className="w-4 h-4 text-red-400/50" />
                      <span className="text-[12px] font-mono text-red-400/40">Execution failed</span>
                    </div>
                  ) : isRunning ? (
                    <div className="flex flex-col items-center justify-center flex-1 gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(0,229,255,0.90)" }} />
                      <span className="text-[12px] font-mono" style={{ color: "rgba(0,229,255,0.92)" }}>
                        Step {session.completedCount}/{session.routePhaseCount}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center flex-1 text-[12px] font-mono text-white/55">Awaiting...</div>
                  )}
                </div>
              </div>

            </div>
          );
        })}
      </div>

      {allDone && completedOrDoneCount >= 2 && !crossModelSummary && (
        <div className="flex justify-center pt-2">
          <Button
            data-testid="button-cross-model-summary"
            onClick={onRequestSummary}
            disabled={summaryLoading}
            className="text-xs font-mono gap-2"
            style={{ background: "rgba(0,229,255,0.15)", border: "1px solid rgba(0,229,255,0.3)", color: "#00e5ff" }}
          >
            {summaryLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
            {summaryLoading ? "Generating Cross-Model Analysis..." : "Generate Cross-Model Analysis"}
          </Button>
        </div>
      )}

      {crossModelSummary && (
        <div className="glass-panel rounded-xl overflow-hidden border border-[#00e5ff]/15" data-testid="panel-cross-model-summary" style={{ background: "rgba(0,229,255,0.03)" }}>
          <div className="px-4 py-2.5 border-b border-[#00e5ff]/10 flex items-center gap-2" style={{ background: "rgba(0,229,255,0.04)" }}>
            <Zap className="w-3.5 h-3.5" style={{ color: "#00e5ff" }} />
            <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.7)" }}>Cross-Model Analysis</span>
          </div>
          <div className="p-4 space-y-4">
            <div>
              <div className="text-[12px] font-mono uppercase tracking-widest text-white/55 mb-2">Summary</div>
              <p className="text-xs font-mono text-white/75 leading-relaxed">{crossModelSummary.summary}</p>
            </div>

            {crossModelSummary.keyDifferences.length > 0 && (
              <div>
                <div className="text-[12px] font-mono uppercase tracking-widest text-white/55 mb-2">Key Differences</div>
                <ul className="space-y-1.5">
                  {crossModelSummary.keyDifferences.map((diff, i) => (
                    <li key={i} className="text-[12px] font-mono text-white/65 flex gap-2">
                      <span style={{ color: "rgba(0,229,255,0.90)" }}>·</span>
                      <span>{diff}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {crossModelSummary.modelRankings.length > 0 && (
              <div className={`grid gap-3 grid-cols-1 ${crossModelSummary.modelRankings.length <= 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3"}`}>
                {crossModelSummary.modelRankings.map((ranking) => (
                  <div key={ranking.provider} className="rounded-lg p-3 border border-white/5" style={{ background: "rgba(255,255,255,0.02)" }}>
                    <div className="text-[12px] font-mono font-bold text-white/65 mb-2">{getProviderLabel(ranking.provider)}</div>
                    {ranking.strengths.length > 0 && (
                      <div className="mb-2">
                        <div className="text-[12px] font-mono uppercase text-green-400/40 mb-1">Strengths</div>
                        {ranking.strengths.map((s, i) => (
                          <div key={i} className="text-[12px] font-mono text-green-400/50">+ {s}</div>
                        ))}
                      </div>
                    )}
                    {ranking.weaknesses.length > 0 && (
                      <div>
                        <div className="text-[12px] font-mono uppercase text-red-400/40 mb-1">Weaknesses</div>
                        {ranking.weaknesses.map((w, i) => (
                          <div key={i} className="text-[12px] font-mono text-red-400/50">- {w}</div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {crossModelSummary.bestModel && (
              <div className="rounded-lg p-3 border" style={{ borderColor: "rgba(0,229,255,0.2)", background: "rgba(0,229,255,0.04)" }}>
                <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(0,229,255,0.90)" }}>Recommended Model</div>
                <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.8)" }}>{getProviderLabel(crossModelSummary.bestModel.provider)}</div>
                <div className="text-[12px] font-mono text-white/55 mt-1">{crossModelSummary.bestModel.reason}</div>
              </div>
            )}

            {crossModelSummary.vocabularyAnalysis && (
              <div>
                <div className="text-[12px] font-mono uppercase tracking-widest text-white/55 mb-1">Vocabulary Analysis</div>
                <p className="text-[12px] font-mono text-white/60 leading-relaxed">{crossModelSummary.vocabularyAnalysis}</p>
              </div>
            )}
          </div>
        </div>
      )}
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

function PhaseBreakdownSection({ phaseTimeline }: { phaseTimeline: PhaseTimelineEntry[] }) {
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

function ComparisonPanels({ status, runState, elapsedSeconds, sessionId, isAdmin, activeTab, etaSecs }: {
  status: PublicStatus | null; runState: RunState; elapsedSeconds: number; sessionId: number | null; isAdmin?: boolean; activeTab?: ResultTab; etaSecs: number | null;
}) {
  const [generatedImage, setGeneratedImage] = useState<{ imageBase64: string; prompt: string } | null>(null);
  const [showIpModal, setShowIpModal] = useState(false);
  const [ipDocument, setIpDocument] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"baseline" | "protocol">("baseline");

  const generateVisualMutation = useMutation({
    mutationFn: async (force: boolean = false) => {
      const url = `/api/sessions/${sessionId}/generate-visual${force ? "?force=true" : ""}`;
      const res = await apiRequest("POST", url);
      return res.json();
    },
    onSuccess: (data) => {
      setGeneratedImage({ imageBase64: data.imageBase64, prompt: data.prompt });
    },
  });

  const ipProtectionMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/sessions/${sessionId}/ip-protection`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to fetch IP document");
      return res.json();
    },
    onSuccess: (data) => {
      setIpDocument(data.document);
      setShowIpModal(true);
    },
  });


  const completedCount = status?.completedCount ?? 0;
  const routePhaseCount = status?.routePhaseCount ?? TOTAL_PHASES;
  const hasProgressiveOutput = !!status?.protocolOutput && !status?.protocolComplete && runState !== "hardlocked";

  const fmtTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return m > 0 ? `${m}m ${s.toString().padStart(2, "0")}s` : `${s}s`;
  };

  const smoothProgress = useMemo(() => {
    if (routePhaseCount <= 0) return 0;
    if (runState !== "running") return completedCount / routePhaseCount;
    return Math.min((completedCount + 0.5) / routePhaseCount, 1);
  }, [completedCount, routePhaseCount, runState]);

  const displayedRevealRef = useRef(0);
  const revealAnimRef = useRef<number | null>(null);
  const [displayedRevealCount, setDisplayedRevealCount] = useState(0);
  const prevRunStateRef = useRef(runState);

  useEffect(() => {
    if (prevRunStateRef.current !== "running" && runState === "running") {
      displayedRevealRef.current = 0;
      setDisplayedRevealCount(0);
    }
    prevRunStateRef.current = runState;
  }, [runState]);

  const fullStandardWords = useMemo(() => {
    const full = status?.standardOutput ?? null;
    if (!full) return null;
    return full.split(/(\s+)/);
  }, [status?.standardOutput]);

  const standardLoading = status?.standardLoading;

  useEffect(() => {
    if (revealAnimRef.current) { cancelAnimationFrame(revealAnimRef.current); revealAnimRef.current = null; }

    if (!fullStandardWords) return;

    if (runState !== "running") {
      displayedRevealRef.current = fullStandardWords.length;
      setDisplayedRevealCount(fullStandardWords.length);
      return;
    }

    if (standardLoading) return;

    const totalTokens = fullStandardWords.length;
    const wordCount = fullStandardWords.filter(t => t.trim().length > 0).length;

    if (wordCount < 100) {
      displayedRevealRef.current = totalTokens;
      setDisplayedRevealCount(totalTokens);
      return;
    }

    const wordsPerSecond = wordCount < 300 ? 80 : 25;
    const tokensPerWord = totalTokens / Math.max(wordCount, 1);
    const tokensPerSecond = wordsPerSecond * tokensPerWord;

    let lastTime = 0;
    const animate = (time: number) => {
      if (!lastTime) lastTime = time;
      const delta = time - lastTime;
      lastTime = time;

      const current = displayedRevealRef.current;
      if (current < totalTokens) {
        const increment = Math.max(1, Math.floor((delta / 1000) * tokensPerSecond));
        const next = Math.min(current + increment, totalTokens);
        displayedRevealRef.current = next;
        setDisplayedRevealCount(next);
        revealAnimRef.current = requestAnimationFrame(animate);
      } else {
        revealAnimRef.current = null;
      }
    };
    revealAnimRef.current = requestAnimationFrame(animate);
    return () => { if (revealAnimRef.current) { cancelAnimationFrame(revealAnimRef.current); revealAnimRef.current = null; } };
  }, [runState, fullStandardWords, standardLoading]);

  const revealedStandardOutput = useMemo(() => {
    if (!fullStandardWords) return null;
    if (runState === "completed" || runState === "hardlocked" || runState === "knowledge_gap") {
      return fullStandardWords.join("");
    }
    if (runState === "running") {
      return fullStandardWords.slice(0, displayedRevealCount).join("") || null;
    }
    return fullStandardWords.join("");
  }, [fullStandardWords, runState, displayedRevealCount]);

  const isTerminal = runState === "completed" || runState === "hardlocked" || runState === "knowledge_gap";
  const showSection = (tab: ResultTab) => !activeTab || activeTab === tab;

  const baselinePanel = (
    <div className="rounded-lg overflow-hidden flex flex-col transition-all duration-500"
      style={{
        background: "rgba(10,12,18,0.65)",
        border: `1px solid ${runState === "running" ? "rgba(0,229,255,0.18)" : "rgba(255,255,255,0.06)"}`,
        boxShadow: runState === "running" ? "0 0 20px rgba(0,229,255,0.04)" : "none",
      }}
      data-testid="panel-standard-ai">
      <div className="px-3 py-2 border-b flex items-center justify-between shrink-0"
        style={{ borderColor: runState === "running" ? "rgba(0,229,255,0.10)" : "rgba(255,255,255,0.04)", background: "rgba(0,0,0,0.15)" }}>
        <div className="flex items-center gap-2">
          <div className={`w-1.5 h-1.5 rounded-full transition-all duration-500 ${runState === "running" ? "animate-pulse" : ""}`}
            style={{ background: runState === "running" ? "rgba(0,229,255,0.88)" : "rgba(255,255,255,0.15)" }} />
          <span className="text-sm font-semibold tracking-wide" style={{ color: runState === "running" ? "rgba(0,229,255,0.90)" : "rgba(255,255,255,0.50)" }}>Standard AI</span>
        </div>
        {runState === "running" ? (
          <span className="inline-flex items-center gap-1 text-[12px] font-mono px-1.5 py-0.5 rounded"
            style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.92)" }}>
            <Loader2 className="w-2 h-2 animate-spin" />STREAMING
          </span>
        ) : (
          <span className="text-[12px] font-mono px-1.5 py-0.5 rounded" style={{ color: "rgba(255,255,255,0.18)", border: "1px solid rgba(255,255,255,0.06)" }}>RAW</span>
        )}
      </div>
        <div className="flex-1 p-3 min-h-[120px] flex flex-col overflow-auto" style={{ maxHeight: "600px" }}>
          {status?.standardError && !status?.standardOutput ? (
            <div className="flex items-center gap-2 text-xs text-white/55 m-auto font-mono">
              <span className="opacity-60">{status.standardError}</span>
            </div>
          ) : status?.standardLoading ? (
            <div className="flex items-center gap-2 text-[12px] text-white/55 m-auto font-mono">
              <Loader2 className="w-3 h-3 animate-spin" />Generating...
            </div>
          ) : revealedStandardOutput ? (
            <pre className="text-[12px] font-mono text-white/70 whitespace-pre-wrap break-words leading-relaxed flex-1">
              {revealedStandardOutput}
              {runState === "running" && revealedStandardOutput !== status?.standardOutput && (
                <span className="animate-pulse text-white/50">▋</span>
              )}
            </pre>
          ) : runState === "running" ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2">
              <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(0,229,255,0.95)" }} />
              <span className="text-[12px] font-mono" style={{ color: "rgba(0,229,255,0.88)" }}>
                {completedCount < 1 ? "Generating..." : "Processing..."}
              </span>
              <div className="w-full h-0.5 rounded-full overflow-hidden" style={{ background: "rgba(0,229,255,0.06)" }}>
                <div className="h-full rounded-full transition-all duration-700"
                  style={{ width: `${Math.max(5, smoothProgress * 100)}%`, background: "rgba(0,229,255,0.88)" }} />
              </div>
            </div>
          ) : isTerminal ? (
            <div className="flex items-center justify-center flex-1 text-[12px] font-mono text-white/50">
              Standard AI output was not available for this session.
            </div>
          ) : (
            <div className="flex items-center justify-center flex-1 text-[12px] font-mono text-white/55">Awaiting input...</div>
          )}
        </div>
        <div className="px-3 pb-2.5 flex items-center gap-2">
          {[["Speed", "Fast"], ["Structure", "None"], ["Validation", "None"]].map(([l, v]) => (
            <div key={l} className="flex-1 py-1 rounded text-center" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.04)" }}>
              <div className="text-[12px] font-mono text-white/50 uppercase tracking-wider">{l}</div>
              <div className="text-[12px] font-mono text-white/55 font-semibold">{v}</div>
            </div>
          ))}
        </div>
      </div>
  );

  const protocolPanel = (
      <div className="rounded-lg overflow-hidden flex flex-col transition-all duration-500"
        style={{
          background: runState === "hardlocked" ? "rgba(30,8,8,0.5)" : runState === "knowledge_gap" ? "rgba(30,20,0,0.5)" : "rgba(10,12,18,0.65)",
          border: `1px solid ${runState === "hardlocked" ? "rgba(239,68,68,0.18)" : runState === "knowledge_gap" ? "rgba(245,158,11,0.22)" : runState === "completed" ? "rgba(0,229,255,0.88)" : "rgba(0,229,255,0.10)"}`,
          boxShadow: runState === "completed" ? "0 0 24px rgba(0,229,255,0.06)" : runState === "hardlocked" ? "0 0 24px rgba(239,68,68,0.04)" : runState === "knowledge_gap" ? "0 0 24px rgba(245,158,11,0.04)" : "none",
        }}
        data-testid="panel-resonance">
        <div className="px-3 py-2 border-b flex items-center justify-between shrink-0"
          style={{
            borderColor: runState === "hardlocked" ? "rgba(239,68,68,0.12)" : runState === "knowledge_gap" ? "rgba(245,158,11,0.12)" : "rgba(0,229,255,0.08)",
            background: runState === "hardlocked" ? "rgba(30,8,8,0.3)" : runState === "knowledge_gap" ? "rgba(30,20,0,0.3)" : "rgba(0,229,255,0.03)",
          }}>
          <div className="flex items-center gap-2">
            <Shield className="w-3 h-3" style={{ color: runState === "hardlocked" ? "rgba(239,68,68,0.65)" : runState === "knowledge_gap" ? "rgba(245,158,11,0.65)" : "rgba(0,229,255,0.88)" }} />
            <span className="font-orbitron text-sm tracking-wider" style={{ color: runState === "hardlocked" ? "rgba(239,68,68,0.7)" : runState === "knowledge_gap" ? "rgba(245,158,11,0.7)" : "rgba(0,229,255,0.88)" }}>
              {!isAdmin && status?.protocolComplete ? "Structured Analysis Output" : "Analysis"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {runState === "hardlocked" && (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono font-bold px-1.5 py-0.5 rounded"
                style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)", color: "rgba(239,68,68,0.75)" }}>
                <Lock className="w-2 h-2" />LOCKED
              </span>
            )}
            {runState === "knowledge_gap" && (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono font-bold px-1.5 py-0.5 rounded"
                style={{ background: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.30)", color: "rgba(245,158,11,0.85)" }}
                data-testid="badge-knowledge-gap">
                <AlertTriangle className="w-2 h-2" />KNOWLEDGE GAP
              </span>
            )}
            {status?.protocolComplete && (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono font-bold px-1.5 py-0.5 rounded"
                style={{ background: "rgba(0,229,255,0.10)", border: "1px solid rgba(0,229,255,0.38)", color: "rgba(0,229,255,0.92)" }}>
                <CheckCircle2 className="w-2 h-2" />CERTIFIED
              </span>
            )}
            {runState === "running" && !hasProgressiveOutput && (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono px-1.5 py-0.5 rounded"
                style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.88)" }}>
                <Loader2 className="w-2 h-2 animate-spin" />EXECUTING
              </span>
            )}
            {runState === "running" && hasProgressiveOutput && (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-mono px-1.5 py-0.5 rounded"
                style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.88)" }}>
                {completedCount}/{routePhaseCount}
                {elapsedSeconds > 0 && <span className="opacity-50">{fmtTime(elapsedSeconds)}</span>}
              </span>
            )}
          </div>
        </div>
        <div className="flex-1 p-3 min-h-[120px] flex flex-col overflow-auto" style={{ maxHeight: "600px" }}>
          {runState === "knowledge_gap" ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-3 text-center px-4">
              <AlertTriangle className="w-6 h-6" style={{ color: "rgba(245,158,11,0.6)" }} />
              <span className="text-[12px] font-mono font-bold" style={{ color: "rgba(245,158,11,0.7)" }}>Knowledge Gap Detected</span>
              <span className="text-[12px] font-mono max-w-full sm:max-w-[300px] leading-relaxed" style={{ color: "rgba(245,158,11,0.45)" }}>
                The AI model does not have sufficient training data on this subject. This is not a content violation — the model simply lacks information about this topic.
              </span>
              {status?.standardOutput && (
                <div className="mt-2 w-full text-left rounded-lg p-3" style={{ background: "rgba(245,158,11,0.04)", border: "1px solid rgba(245,158,11,0.12)" }}>
                  <span className="text-[12px] font-mono font-bold block mb-1.5" style={{ color: "rgba(245,158,11,0.5)" }}>MODEL RESPONSE</span>
                  <pre className="text-[12px] font-mono whitespace-pre-wrap break-words leading-relaxed" style={{ color: "rgba(255,255,255,0.55)" }}>{status.standardOutput}</pre>
                </div>
              )}
            </div>
          ) : runState === "hardlocked" && !status?.protocolOutput && !isAdmin && status?.standardOutput ? (
            <div className="flex flex-col flex-1 gap-2">
              <pre className="text-[12px] font-mono text-white/70 whitespace-pre-wrap break-words leading-relaxed flex-1">{status.standardOutput}</pre>
              <div className="rounded-lg px-2.5 py-1.5 flex items-center gap-2 mt-1" style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.10)" }}>
                <AlertTriangle className="w-3 h-3 shrink-0" style={{ color: "rgba(239,68,68,0.4)" }} />
                <span className="text-[12px] font-mono" style={{ color: "rgba(239,68,68,0.45)" }}>Unvalidated — review did not complete</span>
              </div>
            </div>
          ) : runState === "hardlocked" && !status?.protocolOutput ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2 text-center">
              <Lock className="w-6 h-6" style={{ color: "rgba(239,68,68,0.5)" }} />
              <span className="text-[12px] font-mono font-bold" style={{ color: "rgba(239,68,68,0.6)" }}>Content Rejected</span>
              <span className="text-[12px] text-white/50 font-mono max-w-full sm:max-w-[260px]">This submission could not be cleared for output.</span>
            </div>
          ) : status?.protocolOutput ? (
            <>
              <pre className="text-[12px] font-mono text-white/70 whitespace-pre-wrap break-words leading-relaxed flex-1">{status.protocolOutput}</pre>
              {hasProgressiveOutput && (
                <div className="mt-2 pt-2 flex items-center justify-between gap-2 text-[12px] font-mono" style={{ borderTop: "1px solid rgba(0,229,255,0.06)", color: "rgba(0,229,255,0.88)" }}>
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="w-2.5 h-2.5 animate-spin" style={{ color: "rgba(0,229,255,0.92)" }} />
                    {completedCount}/{routePhaseCount} · updating
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    {elapsedSeconds > 0 && <span className="text-white/55">{fmtTime(elapsedSeconds)} elapsed</span>}
                    {etaSecs !== null && etaSecs > 5 && <span style={{ color: "rgba(0,229,255,0.38)" }}>~{fmtTime(etaSecs)} left</span>}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center justify-center flex-1 gap-2">
              <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(0,229,255,0.90)" }} />
              <span className="text-[12px] font-mono" style={{ color: "rgba(0,229,255,0.92)" }}>
                {completedCount < 1 ? "Initializing..."
                  : completedCount < Math.ceil(routePhaseCount * 0.3) ? "Early validation..."
                  : completedCount < Math.ceil(routePhaseCount * 0.65) ? "Structural analysis..."
                  : "Integrity checks..."}
              </span>
              <div className="w-full h-0.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.04)" }}>
                <div className="h-full rounded-full transition-all duration-700"
                  data-testid="progress-bar"
                  style={{ width: `${smoothProgress * 100}%`, background: "rgba(0,229,255,0.90)" }} />
              </div>
              {elapsedSeconds > 0 && (
                <div className="flex items-center gap-3 text-[12px] font-mono text-white/55">
                  <span>{fmtTime(elapsedSeconds)} elapsed</span>
                  {etaSecs !== null && etaSecs > 5 && <span style={{ color: "rgba(0,229,255,0.38)" }}>~{fmtTime(etaSecs)} left</span>}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="px-3 pb-2.5 flex items-center gap-2">
          {[["Validation", "Enforced"], ["Output", "Verified"]].map(([l, v]) => (
            <div key={l} className="flex-1 py-1 rounded text-center" style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.08)" }}>
              <div className="text-[12px] font-mono text-white/50 uppercase tracking-wider">{l}</div>
              <div className="text-[12px] font-mono font-semibold" style={{ color: runState === "completed" ? "rgba(0,229,255,0.88)" : runState === "hardlocked" ? "rgba(239,68,68,0.45)" : "rgba(0,229,255,0.88)" }}>{v}</div>
            </div>
          ))}
        </div>
      </div>
  );

  return (
    <div className="animate-fade-up space-y-3">
      {showSection("results") && (
        <>
          <div className="lg:hidden flex rounded-lg overflow-hidden mb-2" style={{ border: "1px solid rgba(255,255,255,0.08)" }}>
            <button
              data-testid="tab-baseline"
              onClick={() => setMobileTab("baseline")}
              className="flex-1 py-2 text-[12px] font-mono font-semibold tracking-wide text-center transition-colors"
              style={{
                background: mobileTab === "baseline" ? "rgba(0,229,255,0.10)" : "rgba(255,255,255,0.02)",
                color: mobileTab === "baseline" ? "rgba(0,229,255,0.92)" : "rgba(255,255,255,0.50)",
                borderRight: "1px solid rgba(255,255,255,0.08)",
              }}
            >
              BASELINE
            </button>
            <button
              data-testid="tab-protocol"
              onClick={() => setMobileTab("protocol")}
              className="flex-1 py-2 text-[12px] font-mono font-semibold tracking-wide text-center transition-colors"
              style={{
                background: mobileTab === "protocol" ? "rgba(0,229,255,0.10)" : "rgba(255,255,255,0.02)",
                color: mobileTab === "protocol" ? "rgba(0,229,255,0.92)" : "rgba(255,255,255,0.50)",
              }}
            >
              DEEP ANALYSIS
            </button>
          </div>

          <div className="hidden lg:grid lg:grid-cols-2 gap-3" style={{ alignItems: "stretch" }}>
            {baselinePanel}
            {protocolPanel}
          </div>

          <div className="lg:hidden">
            {mobileTab === "baseline" ? baselinePanel : protocolPanel}
          </div>
        </>
      )}

      {/* Certification Seal */}
      {showSection("results") && (runState === "completed" || runState === "hardlocked" || runState === "knowledge_gap") && (
        <div className="flex items-center justify-center gap-3 py-3" data-testid="certification-seal">
          <div className={`w-14 h-14 rounded-full border flex items-center justify-center shrink-0`}
            style={{
              borderColor: runState === "knowledge_gap" ? "rgba(245,158,11,0.30)" : runState === "completed" ? "rgba(0,229,255,0.92)" : "rgba(239,68,68,0.30)",
              background: runState === "knowledge_gap" ? "rgba(245,158,11,0.05)" : runState === "completed" ? "rgba(0,229,255,0.05)" : "rgba(239,68,68,0.05)",
              boxShadow: runState === "completed" ? "0 0 30px rgba(0,229,255,0.10)" : "0 0 30px rgba(239,68,68,0.08)",
            }}>
            {runState === "completed"
              ? <Shield className="w-6 h-6" style={{ color: "rgba(0,229,255,0.92)" }} />
              : <Lock className="w-6 h-6" style={{ color: "rgba(239,68,68,0.60)" }} />}
          </div>
          <div>
            <div className="font-orbitron text-[12px] tracking-[0.25em] font-bold"
              style={{ color: runState === "completed" ? "rgba(0,229,255,0.95)" : "rgba(239,68,68,0.70)" }}>
              {runState === "completed" ? "CERTIFIED" : "REVIEW REQUIRED"}
            </div>
            {status?.integrityScore != null && (
              <div className="text-[12px] font-mono mt-0.5" style={{ color: "rgba(255,255,255,0.55)" }}>
                Integrity: {typeof status.integrityScore === 'number' && status.integrityScore <= 1 ? `${(status.integrityScore * 100).toFixed(0)}%` : `${status.integrityScore}%`}
              </div>
            )}
          </div>
        </div>
      )}

      {showSection("results") && (runState === "completed" || runState === "hardlocked" || runState === "knowledge_gap") && (
        <p className="text-[11px] text-center italic leading-relaxed px-4" style={{ color: "rgba(255,255,255,0.35)" }} data-testid="text-ai-disclaimer-home">
          This system is engineered for structured, high-confidence analysis with built-in validation layers. As with all AI systems, rare imperfections are possible, but safeguards are in place to minimize them.
        </p>
      )}

      {/* Differential Analysis */}
      {showSection("analysis") && runState === "completed" && status?.standardOutput && status?.protocolOutput && (
        <DiffPanel baseline={status.standardOutput} protocol={status.protocolOutput} sessionId={sessionId} isAdmin={isAdmin} />
      )}


      {/* Public actions: Download Certification */}
      {showSection("actions") && (runState === "completed" || runState === "hardlocked" || runState === "knowledge_gap") && sessionId && (
        <div className="flex gap-2" data-testid="results-actions">
          <button
            data-testid="button-download-cert"
            onClick={() => {
              const proof = status?.proof;
              const timestamp = new Date().toISOString();
              const phaseLines: string[] = [];
              if (status?.phaseTimeline && Array.isArray(status.phaseTimeline)) {
                (status.phaseTimeline as PhaseTimelineEntry[]).forEach((p: PhaseTimelineEntry) => {
                  const stateLabel = p.retries > 0 && p.state === "complete" ? "CHECKED→PASS" : p.state === "hardlock" ? "PAUSED" : p.state.toUpperCase();
                  if (isAdmin) {
                    const info = PHASE_INFO[p.phaseNumber];
                    phaseLines.push(`  Step ${String(p.phaseNumber).padStart(2," ")}  ${(info?.name || "Unknown").padEnd(28)} ${stateLabel}${p.retries > 0 ? ` (${p.retries} checks)` : ""}`);
                  } else {
                    phaseLines.push(`  Step ${String(p.phaseNumber).padStart(2," ")}  ${"—".padEnd(28)} ${stateLabel}${p.retries > 0 ? ` (${p.retries} checks)` : ""}`);
                  }
                });
              }
              const lines = [
                "╔══════════════════════════════════════════════════════════════╗",
                "║           RESONANCE — ANALYSIS REPORT                        ║",
                "╚══════════════════════════════════════════════════════════════╝",
                "",
                `Run ID:            ${proof?.runId || `RUN-${String(sessionId).padStart(5,"0")}`}`,
                `Session ID:        ${sessionId}`,
                `Version:           ${proof?.protocolVersion || "1.1"}`,
                `Provider/Model:    ${status?.provider || "openai"} / gpt-4o-mini`,
                `Cert Generated:    ${timestamp}`,
                `Status:            ${runState === "completed" ? "CERTIFIED" : "REVIEW REQUIRED"}`,
                "",
                "─── EXECUTION METRICS ────────────────────────────────────────",
                "",
                `Quality Score:     ${status?.integrityScore ?? "N/A"}%`,
                `Steps Completed:   ${status?.completedCount ?? "?"}/${status?.routePhaseCount ?? "?"}`,
                ...(isAdmin
                  ? [`Quality Checks:    ${status?.totalRetries ?? 0}${(status?.externalConstraintRetries ?? 0) > 0 ? ` (${status?.externalConstraintRetries} external constraint, not penalized)` : ""}`]
                  : [`Validation Pass:   ${runState === "completed" ? "Complete" : "Incomplete — review required"}`]),
                "",
                "─── STEP SUMMARY ─────────────────────────────────────────────",
                "",
                ...(isAdmin
                  ? (phaseLines.length > 0 ? phaseLines : ["  [Step data unavailable]"])
                  : [runState === "completed"
                    ? "  Full protocol execution: Complete — all validation stages passed"
                    : "  Protocol execution: Incomplete — not all validation stages passed"]),
                "",
                "─── VERIFICATION ─────────────────────────────────────────────",
                "",
                `Input Hash:        ${proof?.inputHash || "N/A"}`,
                `Verification ID:    ${proof?.executionHash || "N/A"}`,
                `Validation:        ${proof?.validationResult || "N/A"}`,
                "",
                "─── VALIDATED OUTPUT ──────────────────────────────────────────",
                "",
                status?.protocolOutput || "[OUTPUT WITHHELD]",
                "",
                "──────────────────────────────────────────────────────────────",
                "Generated by RESONANCE Protocol Runtime Engine v1.1",
                "",
                "This system is engineered for structured, high-confidence",
                "analysis with built-in validation layers. As with all AI",
                "systems, rare imperfections are possible, but safeguards",
                "are in place to minimize them.",
                "──────────────────────────────────────────────────────────────",
              ];
              const blob = new Blob([lines.join("\n")], { type: "text/plain" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `resonance-cert-${proof?.runId || sessionId}.txt`;
              a.style.display = "none";
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              URL.revokeObjectURL(url);
            }}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-mono transition-all duration-200 hover:opacity-80"
            style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.90)" }}
          >
            <FileText className="w-3.5 h-3.5" /> Download Certificate
          </button>
        </div>
      )}

      {/* Phase Breakdown Accordion — admin only (methodology is not exposed to public users) */}
      {showSection("certification") && isAdmin && (runState === "completed" || runState === "hardlocked" || runState === "knowledge_gap") && status?.phaseTimeline && (
        <PhaseBreakdownSection phaseTimeline={status.phaseTimeline} />
      )}

      {showSection("actions") && isAdmin && runState === "completed" && sessionId && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <button
              data-testid="button-generate-visual"
              onClick={() => {
                if (!generatedImage) generateVisualMutation.mutate(false);
              }}
              disabled={generateVisualMutation.isPending}
              className="flex-1 flex items-center justify-between px-5 py-3 rounded-xl glass-panel border-white/5 hover:border-violet-400/20 text-white/55 hover:text-white/75 transition-all duration-200 group disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <div className="flex items-center gap-2.5">
                {generateVisualMutation.isPending
                  ? <Loader2 className="w-4 h-4 animate-spin" />
                  : <ImageIcon className="w-4 h-4 group-hover:text-violet-400 transition-colors" />}
                <span className="text-xs font-mono">
                  {generateVisualMutation.isPending
                    ? "Generating symbolic visual…"
                    : generatedImage
                    ? "Visual Generated"
                    : "Generate Symbolic Visual"}
                </span>
              </div>
              {!generateVisualMutation.isPending && !generatedImage && (
                <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
              )}
              {generatedImage && !generateVisualMutation.isPending && (
                <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.90)" }}>Ready</span>
              )}
            </button>
            {generateVisualMutation.isError && (
              <span className="text-xs font-mono text-red-400/60 self-center">Generation failed</span>
            )}
          </div>

          {/* Generated image display */}
          {generatedImage && (
            <div className="glass-panel rounded-xl overflow-hidden border border-violet-500/10">
              <img
                src={generatedImage.imageBase64}
                alt="Generated symbolic visual"
                className="w-full object-cover rounded-t-xl"
                data-testid="img-generated-visual"
              />
              <div className="px-4 py-2 bg-black/20 flex items-center justify-between gap-3">
                <span className="text-[12px] font-mono text-white/50 truncate">
                  {generatedImage.prompt.slice(0, 80)}…
                </span>
                <button
                  data-testid="button-regenerate-visual"
                  onClick={() => generateVisualMutation.mutate(true)}
                  disabled={generateVisualMutation.isPending}
                  className="shrink-0 flex items-center gap-1 text-[12px] font-mono text-white/55 hover:text-violet-400/70 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {generateVisualMutation.isPending
                    ? <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    : <RefreshCw className="w-2.5 h-2.5" />}
                  Regenerate
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {showSection("actions") && isAdmin && runState === "completed" && sessionId && (
        <div>
          <button
            data-testid="button-ip-protection"
            onClick={() => {
              if (ipDocument) {
                setShowIpModal(true);
              } else {
                ipProtectionMutation.mutate();
              }
            }}
            disabled={ipProtectionMutation.isPending}
            className="w-full flex items-center justify-between px-5 py-3 rounded-xl glass-panel border-white/5 hover:border-amber-400/20 text-white/55 hover:text-white/75 transition-all duration-200 group disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <div className="flex items-center gap-2.5">
              {ipProtectionMutation.isPending
                ? <Loader2 className="w-4 h-4 animate-spin" />
                : <ScrollText className="w-4 h-4 group-hover:text-amber-400 transition-colors" />}
              <span className="text-xs font-mono">
                {ipProtectionMutation.isPending ? "Building IP Record…" : "IP Protection Document"}
              </span>
            </div>
            {!ipProtectionMutation.isPending && (
              <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            )}
          </button>
          {ipProtectionMutation.isError && (
            <span className="text-xs font-mono text-red-400/60 ml-2">Failed to generate document</span>
          )}
        </div>
      )}

      {isAdmin && showIpModal && ipDocument && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          data-testid="modal-ip-protection"
        >
          <div className="relative w-full max-w-[min(42rem,calc(100vw-2rem))] max-h-[85vh] flex flex-col rounded-2xl glass-panel border border-amber-400/20 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/5 shrink-0">
              <div className="flex items-center gap-2.5">
                <ScrollText className="w-4 h-4 text-amber-400" />
                <span className="text-sm font-bold tracking-wider">Certified IP Record</span>
              </div>
              <button
                data-testid="button-close-ip-modal"
                onClick={() => setShowIpModal(false)}
                className="text-white/55 hover:text-white/75 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="flex-1 overflow-y-auto p-5 text-[12px] font-mono text-white/65 whitespace-pre-wrap leading-relaxed">
              {ipDocument}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Section: Runtime Overview ─────────────────────────────────────────────────

const USE_CASES = [
  {
    icon: Shield,
    title: "Content Review",
    audience: "Enterprise / Compliance",
    color: "text-blue-400",
    border: "border-blue-500/10",
    bg: "bg-blue-500/[0.04]",
    desc: "Automatically validate AI-generated content against structured governance rules before it reaches your audience. Every output is signed with a cryptographic proof of compliance.",
  },
  {
    icon: Activity,
    title: "Creative & Symbolic Analysis",
    audience: "Writers / Artists / Researchers",
    color: "text-violet-400",
    border: "border-violet-500/10",
    bg: "bg-violet-500/[0.04]",
    desc: "Uncover the hidden architecture of any creative work — its symbolic layers, subtext, cultural encoding, and ideological framing — across 21 analytical dimensions.",
  },
  {
    icon: CheckCheck,
    title: "AI Output Verification",
    audience: "Developers / QA / Auditors",
    color: "text-[#00e5ff]",
    border: "border-[#00e5ff]/10",
    bg: "bg-[#00e5ff]/[0.03]",
    desc: "Compare raw model output against the reviewed output side by side. Spot hallucination, bias, and inconsistencies in real time with an immutable audit trail for every run.",
  },
  {
    icon: ArrowLeftRight,
    title: "Differential Analysis",
    audience: "Analysts / Policy / Media",
    color: "text-amber-400",
    border: "border-amber-500/10",
    bg: "bg-amber-500/[0.04]",
    desc: "See exactly what changed between the AI's initial output and its refined result. Understand which steps were involved and how quality checks shaped the final output.",
  },
];

const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Submit Your Content",
    desc: "Paste text, upload a file, or attach an image. Any content type is accepted — fiction, journalism, research, AI outputs, social media, or raw data.",
  },
  {
    step: "02",
    title: "Deep Analysis Runs",
    desc: "RESONANCE thoroughly examines your content from multiple angles — surfacing hidden meaning, verifying findings, and building a complete picture no surface-level tool can match.",
  },
  {
    step: "03",
    title: "Certified Output Delivered",
    desc: "You receive the original baseline response alongside the verified version. An execution proof records exactly what happened and what the integrity score was.",
  },
];

function TelemetryConsole({ runState, completedCount, totalPhases, elapsedSeconds, provider }: {
  runState: RunState;
  completedCount: number;
  totalPhases: number;
  elapsedSeconds?: number;
  provider?: string;
}) {
  const isRunning = runState === "running";
  const isComplete = runState === "completed";
  const isLocked = runState === "hardlocked";
  const isIdle = runState === "idle" || runState === "error";

  const stateLabel = isRunning ? "ANALYZING" : isComplete ? "APPROVED" : isLocked ? "BLOCKED" : "READY";
  const stateColor = isRunning ? "rgba(102,240,255,0.85)" : isComplete ? "rgba(0,229,255,0.95)" : isLocked ? "rgba(255,92,92,0.80)" : "rgba(0,229,255,0.88)";
  const protoState = isRunning ? "PROCESSING" : isComplete ? "COMPLETE" : isLocked ? "ERROR" : "STANDBY";

  const sealFilled = isIdle ? 0 : Math.round(8 * Math.min(1, completedCount / totalPhases));

  const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  const modules = [
    { label: "ENGINE STATUS", value: stateLabel, color: stateColor },
    { label: "ANALYSIS STATE", value: protoState, color: isRunning ? "rgba(102,240,255,0.70)" : "rgba(0,229,255,0.92)" },
    { label: "STEP PROGRESS", value: isIdle ? "READY" : `${completedCount} / ${totalPhases}`, color: "rgba(0,229,255,0.62)" },
    { label: "SECTION 0", value: "ENFORCED", color: "rgba(0,229,255,0.88)" },
    { label: "RUNTIME", value: elapsedSeconds !== undefined && elapsedSeconds > 0 ? fmtTime(elapsedSeconds) : "ACTIVE", color: "rgba(0,229,255,0.88)" },
  ];

  const sealSegments = Array.from({ length: 8 }, (_, i) => {
    const filled = i < sealFilled;
    return (
      <div key={i} style={{
        width: 6, height: 10, borderRadius: 1,
        background: filled
          ? (isRunning ? "rgba(225,29,72,0.85)" : isComplete ? "rgba(0,229,255,0.88)" : "rgba(0,229,255,0.88)")
          : "rgba(0,229,255,0.10)",
        boxShadow: filled ? `0 0 4px ${isRunning ? "rgba(225,29,72,0.40)" : "rgba(0,229,255,0.38)"}` : "none",
        transition: "background 0.3s ease",
      }} />
    );
  });

  return (
    <div className="shrink-0 flex flex-wrap" style={{ background: "#06080c", borderTop: "1px solid rgba(0,229,255,0.88)" }}>
      {modules.map(({ label, value, color }) => (
        <div key={label} className="telem-module" style={{ minWidth: 0 }}>
          <div className="text-[12px] sm:text-[12px] font-mono font-semibold uppercase tracking-[0.08em] sm:tracking-[0.16em] mb-0.5 whitespace-nowrap" style={{ color: "rgba(0,229,255,0.90)" }}>
            {label}
          </div>
          <div
            className={`font-mono text-[12px] sm:text-[12px] font-bold whitespace-nowrap ${isRunning ? "animate-telemetry" : ""}`}
            style={{ color, fontFamily: "'JetBrains Mono', monospace", letterSpacing: "0.08em" }}
          >
            {value}
          </div>
        </div>
      ))}
      <div className="telem-module" style={{ minWidth: 0 }} title="Completion seal — fills as analysis progresses">
        <div className="text-[12px] sm:text-[12px] font-mono font-semibold uppercase tracking-[0.08em] sm:tracking-[0.16em] mb-0.5 whitespace-nowrap" style={{ color: "rgba(0,229,255,0.90)" }}>
          SEAL
        </div>
        <div className="flex items-center gap-[2px]">
          {sealSegments}
        </div>
      </div>
    </div>
  );
}

function EngineTelemetryStrip({ runState, completedCount, totalPhases, elapsedSeconds, provider, executionHash, hasRetried, stopping, onStop, sessionId, etaSecs }: {
  runState: RunState;
  completedCount: number;
  totalPhases: number;
  elapsedSeconds: number;
  provider: string;
  executionHash?: string | null;
  hasRetried?: boolean;
  stopping?: boolean;
  onStop?: () => void;
  sessionId?: number | null;
  etaSecs?: number | null;
}) {
  const isRunning = runState === "running";
  const isComplete = runState === "completed";
  const isLocked = runState === "hardlocked";

  const stateLabel = isRunning ? "ANALYZING" : isComplete ? "APPROVED" : isLocked ? "BLOCKED" : "READY";
  const stateColor = isRunning ? "rgba(102,240,255,0.85)" : isComplete ? "rgba(0,229,255,0.92)" : isLocked ? "rgba(255,92,92,0.80)" : "rgba(0,229,255,0.95)";

  const sealFilled = Math.round(8 * Math.min(1, completedCount / totalPhases));

  const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  const providerShort = provider === "openai" ? "GPT-5" : provider === "anthropic" ? "CLAUDE" : provider === "google" ? "GEMINI" : provider.toUpperCase().slice(0, 6);

  const sep = <span style={{ color: "rgba(0,229,255,0.14)", margin: "0 10px" }}>|</span>;

  const sealSegmentsStrip = Array.from({ length: 8 }, (_, i) => {
    const filled = i < sealFilled;
    return (
      <div key={i} style={{
        width: 5, height: 8, borderRadius: 1,
        background: filled
          ? (isRunning ? "rgba(225,29,72,0.85)" : isComplete ? "rgba(0,229,255,0.88)" : "rgba(0,229,255,0.88)")
          : "rgba(0,229,255,0.10)",
        boxShadow: filled ? `0 0 3px ${isRunning ? "rgba(225,29,72,0.40)" : "rgba(0,229,255,0.38)"}` : "none",
        transition: "background 0.3s ease",
      }} />
    );
  });

  return (
    <div className="shrink-0 flex items-center px-5 py-2 flex-wrap gap-y-1" style={{ background: "#06080c", borderTop: "1px solid rgba(0,229,255,0.12)" }}>
      <div className="flex items-center flex-wrap gap-y-1">
        <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>SYSTEM</span>
        <span className="text-[12px] font-mono font-bold ml-1.5" style={{ color: stateColor }}>
          {stateLabel}
        </span>
        {sep}
        <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>PHASE</span>
        <span className={`text-[12px] font-mono ml-1.5 ${isRunning ? "animate-telemetry" : ""}`} style={{ color: "rgba(0,229,255,0.90)" }}>
          {completedCount}/{totalPhases}
        </span>
        {sep}
        <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>ELAPSED</span>
        <span className={`text-[12px] font-mono ml-1.5 ${isRunning ? "animate-telemetry" : ""}`} style={{ color: "rgba(0,229,255,0.92)" }}>
          {elapsedSeconds > 0 ? fmtTime(elapsedSeconds) : "--:--"}
        </span>
        {isRunning && etaSecs != null && etaSecs > 0 && (
          <>
            {sep}
            <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>ETA</span>
            <span className="text-[12px] font-mono ml-1.5 animate-telemetry" data-testid="text-eta" style={{ color: "rgba(0,229,255,0.92)" }}>
              {etaSecs <= 60 ? "< 1m" : fmtTime(etaSecs)}
            </span>
          </>
        )}
        {sep}
        <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>ENGINE</span>
        <span className="text-[12px] font-mono ml-1.5" style={{ color: "rgba(0,229,255,0.92)" }}>{providerShort}</span>
        {sep}
        <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>SEAL</span>
        <span className="flex items-center gap-[1.5px] ml-1.5" title="Completion seal — fills as analysis progresses">
          {sealSegmentsStrip}
        </span>
        {sessionId != null && (
          <>{sep}<span className="text-[13px] font-mono font-bold uppercase tracking-widest px-1.5 py-0.5 rounded" data-testid="text-session-id" style={{ color: "rgba(0,229,255,1)", background: "rgba(0,229,255,0.08)", border: "1px solid rgba(0,229,255,0.18)" }}>SID {sessionId}</span></>
        )}
        {hasRetried && (
          <>{sep}<span className="text-[12px] font-mono" style={{ color: "rgba(251,191,36,0.65)" }}>RETRY ACTIVE</span></>
        )}
      </div>
      {isRunning && onStop && (
        <button
          onClick={onStop}
          disabled={stopping}
          data-testid="button-stop-run"
          className="ml-auto flex items-center gap-1 text-red-400/50 hover:text-red-400/80 border border-red-500/20 hover:border-red-500/40 px-2 py-0.5 rounded transition-colors font-mono text-[12px] uppercase tracking-widest shrink-0"
        >
          <Square className="w-2.5 h-2.5 fill-current" />Stop
        </button>
      )}
    </div>
  );
}

function RuntimeOverviewSection({ onGoToExecution }: { onGoToExecution: () => void }) {
  const { tierTimes } = useRuntimeStats();

  return (
    <div className="h-full flex flex-col animate-fade-up" style={{ background: "#0b0f14" }}>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6 sm:space-y-8">

          {/* ── R.E.S.O.N.A.N.C.E Header Plaque ── */}
          <div className="metal-plate relative shrink-0 text-center rounded px-3 sm:px-4 py-1.5 sm:py-2" data-testid="resonance-header-plaque">
            {([
              { top: "5px", left: "5px" },
              { top: "5px", right: "5px" },
              { bottom: "5px", left: "5px" },
              { bottom: "5px", right: "5px" },
            ] as {top?:string;bottom?:string;left?:string;right?:string}[]).map((pos, i) => (
              <div key={i} className="absolute w-2 h-2 rounded-full flex items-center justify-center"
                style={{
                  ...pos,
                  background: "radial-gradient(circle at 32% 32%, rgba(0,229,255,0.92), rgba(0,229,255,0.88))",
                  border: "1px solid rgba(0,229,255,0.92)",
                  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.10), inset 0 -1px 0 rgba(0,0,0,0.50), 0 0 6px rgba(0,229,255,0.92), 0 1px 4px rgba(0,0,0,0.60)"
                }}>
                <div className="w-0.5 h-0.5 rounded-full" style={{ background: "rgba(0,229,255,0.70)" }} />
              </div>
            ))}
            <div className="text-sm tracking-[0.32em] uppercase mb-0.5"
              style={{ color: "rgba(0,229,255,0.82)" }} data-testid="text-urban-wolf-protocol">
              URBAN WOLF PROTOCOL
            </div>
            <div className="ornate-divider mx-6 mt-0.5 mb-1" />
            <div className="flex items-center justify-center gap-[6px] sm:gap-[10px] md:gap-[14px]">
              {["R","E","S","O","N","A","N","C","E"].map((letter, i) => (
                <div key={i} className="flex items-center gap-[6px] sm:gap-[10px] md:gap-[14px]">
                  <span className="font-orbitron font-bold text-[16px] sm:text-[18px] md:text-[20px] leading-none"
                    style={{ color: "rgba(0,229,255,0.97)", textShadow: "0 0 22px rgba(0,229,255,0.88), 0 0 8px rgba(0,229,255,0.16)" }}>
                    {letter}
                  </span>
                  {i < 8 && (
                    <span className="text-[7px] sm:text-[8px] leading-none align-middle" style={{ color: "rgba(0,229,255,0.92)" }}>◆</span>
                  )}
                </div>
              ))}
            </div>
            <div className="mx-4 sm:mx-8 mt-1 mb-1" style={{ borderTop: "1px solid rgba(0,229,255,0.88)" }} />
            <div className="text-center px-2 sm:px-4 leading-snug flex flex-col sm:flex-row sm:flex-wrap justify-center items-center gap-y-0.5">
              <span className="inline-flex items-center whitespace-nowrap">
                <span className="text-[7px] leading-none mr-1.5 align-middle" style={{ color: "rgba(0,229,255,0.92)" }}>◆</span>
                <span className="text-sm tracking-wider uppercase" style={{ color: "rgba(229,233,240,0.88)" }}>
                  Recursive Emotional Symbolism
                </span>
              </span>
              <span className="inline-block mx-[5px] sm:mx-[8px] text-[7px] align-middle" style={{ color: "rgba(0,229,255,0.92)" }}>◆</span>
              <span className="whitespace-nowrap text-sm tracking-wider uppercase" style={{ color: "rgba(229,233,240,0.88)" }}>
                Output Navigation Architecture
              </span>
              <span className="inline-block mx-[5px] sm:mx-[8px] text-[7px] align-middle" style={{ color: "rgba(0,229,255,0.92)" }}>◆</span>
              <span className="whitespace-nowrap text-sm tracking-wider uppercase" style={{ color: "rgba(229,233,240,0.88)" }}>
                Neural Cognition Expression
              </span>
            </div>
          </div>

          {/* ── Small Engine Accent ── */}
          <div className="flex justify-center">
            <CircularProtocolEngine phaseTimeline={[]} runState="idle" completedCount={0} size={200} />
          </div>

          {/* ── What is RESONANCE ── */}
          <div className="space-y-3 text-center" data-testid="section-what-is-resonance">
            <h2 className="font-orbitron text-[12px] tracking-[0.18em] uppercase" style={{ color: "rgba(0,229,255,0.90)" }}>What is RESONANCE</h2>
            <p className="text-sm sm:text-base font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.80)" }}>
              RESONANCE delivers insights that surface-level AI consistently misses — hidden patterns, verified findings, and depth you can trust.
              Where standard tools stop at the obvious, RESONANCE keeps going until the full picture emerges.
            </p>
            <p className="text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.65)" }}>
              Works with songs, essays, legal documents, journal entries, messages, social media posts, creative writing, and more.
            </p>
          </div>

          {/* ── How It Works ── */}
          <div className="glass-panel rounded-xl overflow-hidden" style={{ border: "1px solid rgba(0,229,255,0.10)" }} data-testid="section-how-it-works">
            <div className="px-4 py-2.5 border-b flex items-center gap-2" style={{ borderColor: "rgba(0,229,255,0.08)", background: "rgba(0,229,255,0.03)" }}>
              <Terminal className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.90)" }} />
              <span className="font-orbitron text-[12px] tracking-[0.12em] uppercase" style={{ color: "rgba(0,229,255,0.92)" }}>How It Works</span>
            </div>
            <div className="px-4 py-3 space-y-2.5">
              <div className="space-y-1.5">
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                  <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>Paste any text, upload a document, or describe something personal</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                  <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>Choose a <span style={{ color: "rgba(0,229,255,0.92)" }}>Focus Area</span> for targeted depth, or leave it on Auto</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                  <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>Select a <span style={{ color: "rgba(0,229,255,0.92)" }}>Content Type</span> so the engine knows what it's reading</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                  <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>Hit <span style={{ color: "rgba(0,229,255,0.92)" }}>Analyze</span> and results arrive in <span style={{ color: "rgba(0,229,255,0.92)" }}>3–12 minutes</span> depending on depth</span>
                </div>
              </div>
            </div>
          </div>

          {/* ── CTA Button ── */}
          <div className="flex justify-center pt-2 pb-4">
            <Button
              onClick={onGoToExecution}
              data-testid="button-begin-execution"
              className="font-orbitron tracking-[0.2em] text-[12px] sm:text-[12px] px-7 sm:px-10 font-bold h-10 sm:h-11 transition-all duration-200 hover:scale-[1.03]"
              style={{
                background: "linear-gradient(135deg, #00e5ff 0%, #e5c070 50%, #00e5ff 100%)",
                color: "#0b0f14",
                boxShadow: "0 0 28px rgba(0,229,255,0.88), 0 0 56px rgba(0,229,255,0.12), inset 0 1px 0 rgba(255,255,255,0.20)",
                border: "1px solid rgba(102,240,255,0.50)",
              }}>
              <Zap className="w-4 h-4 mr-2" />START ANALYZING
            </Button>
          </div>

          {/* ── What Makes This Different ── */}
          <div className="glass-panel rounded-xl overflow-hidden" style={{ border: "1px solid rgba(251,191,36,0.12)" }} data-testid="section-what-makes-different">
            <div className="px-4 py-2.5 border-b flex items-center gap-2" style={{ borderColor: "rgba(251,191,36,0.08)", background: "rgba(251,191,36,0.03)" }}>
              <Zap className="w-3.5 h-3.5" style={{ color: "rgba(251,191,36,0.92)" }} />
              <span className="font-orbitron text-[12px] tracking-[0.12em] uppercase" style={{ color: "rgba(251,191,36,0.90)" }}>What Makes This Different</span>
            </div>
            <div className="px-4 py-3 space-y-3">
              <p className="text-[13px] font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.68)" }}>
                Standard AI skims the surface. RESONANCE goes deeper — uncovering meaning, context, and connections that other tools consistently miss. The result is insight you can verify and trust.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-2.5">
                <div className="rounded-lg p-3 min-w-0 overflow-hidden" style={{ background: "rgba(251,191,36,0.03)", border: "1px solid rgba(251,191,36,0.08)" }}>
                  <div className="text-[12px] font-orbitron tracking-wide mb-1.5" style={{ color: "rgba(251,191,36,0.88)" }}>Deeper Understanding</div>
                  <div className="text-[12px] font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.60)" }}>See what others miss — subtext, contradictions, and layered meaning that change how you understand your content.</div>
                </div>
                <div className="rounded-lg p-3 min-w-0 overflow-hidden" style={{ background: "rgba(251,191,36,0.03)", border: "1px solid rgba(251,191,36,0.08)" }}>
                  <div className="text-[12px] font-orbitron tracking-wide mb-1.5" style={{ color: "rgba(251,191,36,0.88)" }}>Proof You Can Check</div>
                  <div className="text-[12px] font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.60)" }}>Every finding comes with a tamper-proof verification report — so you never have to take AI at its word.</div>
                </div>
                <div className="rounded-lg p-3 min-w-0 overflow-hidden" style={{ background: "rgba(251,191,36,0.03)", border: "1px solid rgba(251,191,36,0.08)" }}>
                  <div className="text-[12px] font-orbitron tracking-wide mb-1.5" style={{ color: "rgba(251,191,36,0.88)" }}>Your Content Stays Yours</div>
                  <div className="text-[12px] font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.60)" }}>Nothing is stored, shared, or used for training. Your results belong to you alone.</div>
                </div>
              </div>
            </div>
          </div>

          {/* ── Analysis Modes ── */}
          <TooltipProvider>
            <div className="rounded flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 px-3 sm:px-4 py-1.5 sm:py-2" data-testid="analysis-categories-overview"
              style={{ border: "1px solid rgba(0,229,255,0.10)", background: "rgba(0,229,255,0.03)" }}>
              <span className="font-mono text-[12px] tracking-[0.18em] uppercase shrink-0 hidden sm:inline"
                style={{ color: "rgba(0,229,255,0.92)" }}>MODES</span>
              {[
                { label: "Psychology", depth: "Focused", time: `${tierTimes.analysis.min}–${tierTimes.analysis.max}m`, color: "rgba(74,222,128,0.7)", tip: "Core interpretation, emotional depth, and personal insight" },
                { label: "Creative", depth: "Expanded", time: `${tierTimes.creative.min}–${tierTimes.creative.max}m`, color: "rgba(251,191,36,0.8)", tip: "Creative analysis with voice, identity, and artistic depth" },
                { label: "Full", depth: "Comprehensive", time: `${tierTimes.full.min}–${tierTimes.full.max}m`, color: "rgba(0,229,255,0.9)", tip: "Maximum depth — the most comprehensive analysis available" },
              ].map((tier, i) => (
                <Tooltip key={tier.label}>
                  <TooltipTrigger asChild>
                    <span className="inline-flex items-center gap-1.5 cursor-default font-mono text-[12px]">
                      {i > 0 && <span className="text-[12px] mr-0.5 hidden sm:inline" style={{ color: "rgba(0,229,255,0.38)" }}>●</span>}
                      <span className="text-white/65">{tier.label}</span>
                      <span className="font-bold text-[12px]" style={{ color: tier.color }}>{tier.time}</span>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="font-mono text-[12px] max-w-[220px] border-amber-500/20 bg-[#0b1018] text-amber-200/70">
                    {tier.tip}
                  </TooltipContent>
                </Tooltip>
              ))}
            </div>
          </TooltipProvider>

        </div>
      </div>
    </div>
  );
}

// ── Sidebar ───────────────────────────────────────────────────────────────────

const NAV_ITEMS = [
  { key: "runtime"   as Section, icon: Activity, label: "Overview",  tip: "See how the analysis engine works" },
  { key: "execution" as Section, icon: Play,     label: "Analyze",   tip: "Submit content to be analyzed" },
] as const;

const REVIEWS_NAV = { icon: Star, label: "Reviews", tip: "What others are saying", path: "/reviews" } as const;

function PublicSidebar({ activeSection, onSelect, onCogClick, onApiAccessClick, isAuthenticated, onLogout }: { activeSection: Section; onSelect: (s: Section) => void; onCogClick: () => void; onApiAccessClick: () => void; isAuthenticated: boolean; onLogout: () => void }) {
  const [, setLocation] = useLocation();
  return (
    <Sidebar style={{ background: "#060910", borderRight: "1px solid rgba(0,229,255,0.08)" }}>
      <SidebarHeader style={{
        borderBottom: "1px solid rgba(0,229,255,0.15)",
        padding: 0,
        background: "linear-gradient(180deg, #0a1018 0%, #070c14 100%)",
      }}>
        <button
          onClick={onCogClick}
          className="w-full group transition-all duration-300"
          style={{ padding: "16px 16px 14px" }}
          data-testid="button-cog-home"
          title="Return to home"
        >
          <div className="flex items-center gap-3 w-full">
            <div className="shrink-0 w-8 h-8 rounded-md flex items-center justify-center"
              style={{
                background: "rgba(0,229,255,0.06)",
                border: "1px solid rgba(0,229,255,0.15)",
                boxShadow: "0 0 12px rgba(0,229,255,0.05)",
              }}>
              <svg width="16" height="16" viewBox="0 0 22 22" fill="none">
                <circle cx="11" cy="11" r="6" fill="rgba(7,10,16,0.90)" stroke="#00e5ff" strokeOpacity="0.4" strokeWidth="0.8" />
                {Array.from({ length: 8 }, (_, i) => {
                  const ba = (i / 8) * 2 * Math.PI;
                  const rh = 12 * (Math.PI / 180); const th = 8 * (Math.PI / 180);
                  const rR = 6; const tR = 9.5;
                  const p1x = 11 + rR * Math.cos(ba - rh), p1y = 11 + rR * Math.sin(ba - rh);
                  const p2x = 11 + tR * Math.cos(ba - th), p2y = 11 + tR * Math.sin(ba - th);
                  const p3x = 11 + tR * Math.cos(ba + th), p3y = 11 + tR * Math.sin(ba + th);
                  const p4x = 11 + rR * Math.cos(ba + rh), p4y = 11 + rR * Math.sin(ba + rh);
                  return <polygon key={i} points={`${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}`} fill="#00e5ff" fillOpacity="0.55" />;
                })}
                <circle cx="11" cy="11" r="2.5" fill="rgba(7,10,16,0.95)" stroke="#00e5ff" strokeOpacity="0.5" strokeWidth="0.7" />
              </svg>
            </div>
            <div className="flex flex-col min-w-0">
              <span data-testid="text-sidebar-branding" className="font-orbitron text-[13px] font-bold tracking-[0.14em] uppercase leading-tight" style={{ color: "#00e5ff" }}>
                RESONANCE
              </span>
              <span className="text-[10px] font-mono tracking-[0.15em] uppercase mt-0.5" style={{ color: "rgba(0,229,255,0.45)" }}>
                AI Content Analysis
              </span>
            </div>
          </div>
          <div data-testid="status-sidebar-online" className="flex items-center gap-1.5 mt-3 ml-0.5">
            <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "#00e5ff", boxShadow: "0 0 8px rgba(0,229,255,0.7)" }} />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em]" style={{ color: "rgba(0,229,255,0.6)" }}>ONLINE</span>
          </div>
        </button>
      </SidebarHeader>

      <SidebarContent style={{ paddingTop: "12px" }}>
        <div className="mx-4 mb-2">
          <span className="block text-[10px] font-mono font-medium tracking-[0.2em] uppercase" style={{ color: "rgba(0,229,255,0.4)" }}>
            NAVIGATION
          </span>
        </div>

        <SidebarGroup style={{ padding: "0 8px" }}>
          <SidebarGroupContent>
            <SidebarMenu>
              <TooltipProvider delayDuration={400}>
                {NAV_ITEMS.map((item) => {
                  const isActive = activeSection === item.key;
                  return (
                    <SidebarMenuItem key={item.key}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <SidebarMenuButton
                            isActive={isActive}
                            onClick={() => onSelect(item.key)}
                            data-testid={`nav-${item.key}`}
                            className="font-mono text-[11px] tracking-wider transition-all duration-250 rounded-sm my-0.5"
                            style={isActive ? {
                              borderLeft: "2px solid #00e5ff",
                              background: "linear-gradient(90deg, rgba(0,229,255,0.10) 0%, rgba(0,229,255,0.02) 100%)",
                              color: "#00e5ff",
                              paddingLeft: "10px",
                            } : {
                              borderLeft: "2px solid transparent",
                              color: "rgba(229,233,240,0.55)",
                              paddingLeft: "10px",
                            }}
                          >
                            <item.icon className="w-3.5 h-3.5 shrink-0" style={isActive ? { color: "#00e5ff" } : { color: "rgba(0,229,255,0.45)" }} />
                            <span className="uppercase tracking-[0.1em] text-[11px] font-semibold">{item.label}</span>
                          </SidebarMenuButton>
                        </TooltipTrigger>
                        <TooltipContent side="right" className="font-mono text-[11px] border-cyan-500/10 bg-[#0a0f18] text-cyan-200/60">
                          {item.tip}
                        </TooltipContent>
                      </Tooltip>
                    </SidebarMenuItem>
                  );
                })}
                <SidebarMenuItem>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <SidebarMenuButton
                        isActive={false}
                        onClick={() => setLocation(REVIEWS_NAV.path)}
                        data-testid="nav-reviews"
                        className="font-mono text-[11px] tracking-wider transition-all duration-250 rounded-sm my-0.5"
                        style={{
                          borderLeft: "2px solid transparent",
                          color: "rgba(229,233,240,0.55)",
                          paddingLeft: "10px",
                        }}
                      >
                        <REVIEWS_NAV.icon className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(0,229,255,0.45)" }} />
                        <span className="uppercase tracking-[0.1em] text-[11px] font-semibold">{REVIEWS_NAV.label}</span>
                      </SidebarMenuButton>
                    </TooltipTrigger>
                    <TooltipContent side="right" className="font-mono text-[11px] border-cyan-500/10 bg-[#0a0f18] text-cyan-200/60">
                      {REVIEWS_NAV.tip}
                    </TooltipContent>
                  </Tooltip>
                </SidebarMenuItem>
              </TooltipProvider>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter style={{ borderTop: "1px solid rgba(0,229,255,0.10)", padding: "12px 14px 14px" }}>
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-mono font-medium uppercase tracking-[0.2em]" style={{ color: "rgba(0,229,255,0.4)" }}>Status</span>
            <div className="flex items-center gap-1.5">
              <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "#00e5ff", boxShadow: "0 0 6px rgba(0,229,255,0.7)" }} />
              <span className="text-[10px] font-mono font-semibold" style={{ color: "rgba(0,229,255,0.7)" }}>Ready</span>
            </div>
          </div>
          <div className="h-px" style={{ background: "rgba(0,229,255,0.08)" }} />
          <button
            data-testid="button-request-api-access"
            onClick={onApiAccessClick}
            className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-1.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
            style={{ color: "rgba(0,229,255,0.55)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
          >
            <Terminal className="w-3 h-3" />
            <span>API Access</span>
          </button>
          <button
            data-testid="link-admin-access"
            onClick={() => setLocation("/admin")}
            className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-1.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
            style={{ color: "rgba(0,229,255,0.55)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
          >
            <KeyRound className="w-3 h-3" />
            <span>Admin Access</span>
          </button>
          {isAuthenticated && (
            <>
              <div className="h-px" style={{ background: "rgba(0,229,255,0.08)" }} />
              <button
                data-testid="link-my-profile"
                onClick={() => setLocation("/profile")}
                className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-1.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
                style={{ color: "rgba(0,229,255,0.55)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
              >
                <History className="w-3 h-3" />
                <span>Profile</span>
              </button>
              <button
                data-testid="button-logout"
                onClick={onLogout}
                className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-1.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(220,80,80,0.05)]"
                style={{ color: "rgba(220,80,80,0.45)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(220,80,80,0.85)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(220,80,80,0.45)")}
              >
                <LogOut className="w-3 h-3" />
                <span>Logout</span>
              </button>
            </>
          )}
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}

// ── Review Gate (structured mandatory post-run review) ────────────────────────

const USE_CASE_OPTIONS = [
  "Creative writing / fiction",
  "Research or journalism",
  "Personal exploration",
  "Professional / enterprise content",
  "AI output testing",
  "Other",
];

const COMPARISON_OPTIONS = [
  "Much better",
  "Somewhat better",
  "About the same",
  "Somewhat worse",
  "Much worse",
  "Not sure",
];

const RECOMMEND_OPTIONS = ["Absolutely", "Yes", "Maybe", "Probably not", "No"] as const;

const RATING_CATEGORIES = [
  { key: "accuracy", label: "Accuracy", question: "How accurate or truthful did the analysis feel?", low: "Mostly wrong", high: "Highly accurate" },
  { key: "depth", label: "Depth", question: "How deep or thorough was the analysis?", low: "Surface-level", high: "Exceptionally deep" },
  { key: "usefulness", label: "Usefulness", question: "How useful were the results to you?", low: "Not useful", high: "Extremely useful" },
  { key: "clarity", label: "Clarity", question: "How clear and understandable was the output?", low: "Confusing", high: "Crystal clear" },
  { key: "overall", label: "Overall Experience", question: "How would you rate the overall experience?", low: "Poor", high: "Excellent" },
] as const;

function getDeviceInfo() {
  const ua = navigator.userAgent;
  let browser = "Unknown";
  if (ua.includes("Firefox/")) browser = "Firefox " + (ua.match(/Firefox\/(\S+)/)?.[1] ?? "");
  else if (ua.includes("Edg/")) browser = "Edge " + (ua.match(/Edg\/(\S+)/)?.[1] ?? "");
  else if (ua.includes("Chrome/")) browser = "Chrome " + (ua.match(/Chrome\/(\S+)/)?.[1] ?? "");
  else if (ua.includes("Safari/") && !ua.includes("Chrome")) browser = "Safari " + (ua.match(/Version\/(\S+)/)?.[1] ?? "");

  let os = "Unknown";
  if (ua.includes("Windows NT")) os = "Windows";
  else if (ua.includes("Mac OS X")) os = "macOS " + (ua.match(/Mac OS X ([0-9_]+)/)?.[1]?.replace(/_/g, ".") ?? "");
  else if (ua.includes("Android")) os = "Android " + (ua.match(/Android ([0-9.]+)/)?.[1] ?? "");
  else if (/iPhone|iPad|iPod/.test(ua)) os = "iOS " + (ua.match(/OS ([0-9_]+)/)?.[1]?.replace(/_/g, ".") ?? "");
  else if (ua.includes("Linux")) os = "Linux";

  const w = window.screen.width;
  const deviceType = w < 768 ? "mobile" : w < 1024 ? "tablet" : "desktop";

  return {
    browser: browser.trim(),
    os: os.trim(),
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    deviceType,
    userAgent: ua.slice(0, 500),
  };
}

function ReviewGate({ sessionId, accessToken, onSubmitted }: { sessionId: number | null; accessToken: string | null; onSubmitted: () => void }) {
  const [useCase, setUseCase]           = useState("");
  const [ratings, setRatings]           = useState<Record<string, number | null>>({ accuracy: null, depth: null, usefulness: null, clarity: null, overall: null });
  const [finding, setFinding]           = useState("");
  const [comparison, setComparison]     = useState("");
  const [recommend, setRecommend]       = useState("");
  const [extra, setExtra]               = useState("");
  const [bugReport, setBugReport]       = useState("");
  const [contentFeedback, setContentFeedback] = useState("");
  const [featureRequest, setFeatureRequest]   = useState("");
  const [loading, setLoading]           = useState(false);
  const [submitted, setSubmitted]       = useState(false);
  const [validationErr, setValidationErr] = useState<string | null>(null);

  const setRating = (key: string, value: number) => setRatings(prev => ({ ...prev, [key]: value }));

  const handleSubmit = async () => {
    if (!useCase) return setValidationErr("Please select a use case.");
    const missingRating = RATING_CATEGORIES.find(c => !ratings[c.key]);
    if (missingRating) return setValidationErr(`Please rate "${missingRating.label}".`);
    if (finding.trim().length < 20) return setValidationErr("Please describe the most valuable finding (min 20 characters).");
    if (!comparison) return setValidationErr("Please compare this to standard AI.");
    if (!recommend) return setValidationErr("Please select a recommendation answer.");
    setValidationErr(null);
    setLoading(true);
    try {
      const answers = { useCase, ratings, usefulness: ratings.usefulness, finding: finding.trim(), comparison, recommend, extra: extra.trim() || null, bugReport: bugReport.trim() || null, contentFeedback: contentFeedback.trim() || null, featureRequest: featureRequest.trim() || null };
      const feedbackRes = await fetch("/api/public/feedback", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, rating: ratings.overall, comment: JSON.stringify(answers) }),
      });
      if (!feedbackRes.ok) {
        throw new Error("Failed to submit feedback");
      }
      setSubmitted(true);
      onSubmitted();
    } catch (err: any) {
      setValidationErr(err?.message || "Something went wrong submitting your review. Please try again.");
    }
    finally { setLoading(false); }
  };

  if (submitted) {
    return (
      <div className="glass-panel rounded-xl p-5 flex items-center gap-3 animate-fade-up" style={{ borderColor: "rgba(0,229,255,0.20)" }} data-testid="widget-review-thanks">
        <CheckCircle2 className="w-5 h-5 shrink-0" style={{ color: "rgba(0,229,255,0.92)" }} />
        <div>
          <div className="text-sm font-mono font-bold" style={{ color: "rgba(0,229,255,0.92)" }}>Review submitted. Thank you.</div>
          <div className="text-[12px] font-mono text-white/55 mt-0.5">Your response helps others understand what this tool is capable of.</div>
        </div>
      </div>
    );
  }

  const fieldClass = "w-full bg-white/[0.03] border border-white/8 rounded-md px-3 py-2 text-base font-mono text-white/70 placeholder:text-white/50 focus:outline-none transition-colors";
  const selectClass = `${fieldClass} appearance-none cursor-pointer`;

  return (
    <div className="glass-panel rounded-xl p-5 space-y-4 animate-fade-up" style={{ borderColor: "rgba(0,229,255,0.10)" }} data-testid="widget-review">
      <div className="flex items-start gap-3">
        <div className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 mt-0.5"
          style={{ border: "1px solid rgba(0,229,255,0.92)", background: "rgba(0,229,255,0.08)" }}>
          <Star className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.70)" }} />
        </div>
        <div>
          <div className="text-sm font-mono font-bold text-white/70">Before you continue — leave a review</div>
          <div className="text-[12px] font-mono text-white/55 mt-0.5">Your honest experience helps others understand what this tool does. Required before starting a new run.</div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="space-y-1.5">
          <label className="text-[12px] font-mono text-white/55 uppercase tracking-widest">What did you use this for? *</label>
          <select data-testid="select-use-case" value={useCase} onChange={e => setUseCase(e.target.value)} className={selectClass} style={{ background: "rgba(255,255,255,0.03)" }}>
            <option value="" disabled>Select a category...</option>
            {USE_CASE_OPTIONS.map(o => <option key={o} value={o} style={{ background: "#0a0f1a" }}>{o}</option>)}
          </select>
        </div>

        {RATING_CATEGORIES.map(cat => (
          <div key={cat.key} className="space-y-1.5">
            <label className="text-[12px] font-mono text-white/55 uppercase tracking-widest">{cat.label} *</label>
            <div className="text-[12px] font-mono text-white/55 -mt-0.5">{cat.question}</div>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map(n => (
                <button
                  key={n}
                  data-testid={`review-${cat.key}-${n}`}
                  onClick={() => setRating(cat.key, n)}
                  className={`flex-1 h-8 rounded-md border text-xs font-mono font-bold transition-all duration-150 ${
                    ratings[cat.key] === n
                      ? "border"
                      : "border-white/8 bg-white/[0.02] text-white/55 hover:border-white/20 hover:text-white/65"
                  }`}
                  style={ratings[cat.key] === n ? { borderColor: "rgba(0,229,255,0.90)", background: "rgba(0,229,255,0.15)", color: "#00e5ff" } : undefined}
                >
                  {n}
                </button>
              ))}
            </div>
            <div className="flex justify-between text-[12px] font-mono text-white/50 px-0.5">
              <span>{cat.low}</span><span>{cat.high}</span>
            </div>
          </div>
        ))}

        <div className="space-y-1.5">
          <label className="text-[12px] font-mono text-white/55 uppercase tracking-widest">Most surprising or valuable finding? * <span className="text-white/50 normal-case tracking-normal">(min 20 chars)</span></label>
          <textarea
            data-testid="input-review-finding"
            placeholder="What stood out or surprised you most about the analysis?"
            value={finding}
            onChange={e => setFinding(e.target.value)}
            rows={3}
            className={`${fieldClass} resize-none`}
          />
          <div className="text-[12px] font-mono text-white/50 text-right">{finding.trim().length} chars</div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[12px] font-mono text-white/55 uppercase tracking-widest">Compared to standard AI (no quality checks)? *</label>
          <select data-testid="select-comparison" value={comparison} onChange={e => setComparison(e.target.value)} className={selectClass} style={{ background: "rgba(255,255,255,0.03)" }}>
            <option value="" disabled>Select...</option>
            {COMPARISON_OPTIONS.map(o => <option key={o} value={o} style={{ background: "#0a0f1a" }}>{o}</option>)}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-[12px] font-mono text-white/55 uppercase tracking-widest">Would you recommend this to someone in your field? *</label>
          <div className="flex gap-2">
            {RECOMMEND_OPTIONS.map(o => (
              <button
                key={o}
                data-testid={`review-recommend-${o.toLowerCase().replace(/\s+/g, "-")}`}
                onClick={() => setRecommend(o)}
                className={`flex-1 py-1.5 rounded-md border text-[12px] font-mono font-bold transition-all duration-150 ${
                  recommend === o
                    ? "border"
                    : "border-white/8 bg-white/[0.02] text-white/55 hover:border-white/20 hover:text-white/65"
                }`}
                style={recommend === o ? { borderColor: "rgba(0,229,255,0.90)", background: "rgba(0,229,255,0.15)", color: "#00e5ff" } : undefined}
              >
                {o}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[12px] font-mono text-white/55 uppercase tracking-widest">Anything else? <span className="text-white/50 normal-case tracking-normal">(optional)</span></label>
          <textarea
            data-testid="input-review-extra"
            placeholder="Any other thoughts..."
            value={extra}
            onChange={e => setExtra(e.target.value)}
            rows={2}
            className={`${fieldClass} resize-none`}
          />
        </div>

        <div className="pt-2 border-t border-white/5 space-y-3">
          <div className="text-[12px] font-mono text-white/55 uppercase tracking-widest">Additional feedback <span className="text-white/55 normal-case tracking-normal">(all optional)</span></div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-mono text-white/55 uppercase tracking-widest">Did you experience any bugs? <span className="text-white/50 normal-case tracking-normal">(optional)</span></label>
            <textarea
              data-testid="input-review-bug-report"
              placeholder="Any glitches, errors, or things that didn't work right..."
              value={bugReport}
              onChange={e => setBugReport(e.target.value)}
              rows={2}
              className={`${fieldClass} resize-none`}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-mono text-white/55 uppercase tracking-widest">Thoughts on the delivery content or the system itself? <span className="text-white/50 normal-case tracking-normal">(optional)</span></label>
            <textarea
              data-testid="input-review-content-feedback"
              placeholder="Feedback on the quality/relevance of what was delivered and how the tool works..."
              value={contentFeedback}
              onChange={e => setContentFeedback(e.target.value)}
              rows={2}
              className={`${fieldClass} resize-none`}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-mono text-white/55 uppercase tracking-widest">What would you like to see added or changed? <span className="text-white/50 normal-case tracking-normal">(optional)</span></label>
            <textarea
              data-testid="input-review-feature-request"
              placeholder="Feature requests, improvement ideas, things you wish were different..."
              value={featureRequest}
              onChange={e => setFeatureRequest(e.target.value)}
              rows={2}
              className={`${fieldClass} resize-none`}
            />
          </div>
        </div>
      </div>

      {validationErr && (
        <div className="flex items-center gap-2 text-[12px] font-mono text-yellow-400/70 bg-yellow-950/20 border border-yellow-500/20 rounded-md px-3 py-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          {validationErr}
        </div>
      )}

      <Button
        data-testid="button-submit-review"
        onClick={handleSubmit}
        disabled={loading}
        className="w-full font-orbitron text-[12px] tracking-widest"
        style={{ background: "#00e5ff", color: "#0b0f14", boxShadow: "0 0 16px rgba(0,229,255,0.20)" }}
      >
        {loading ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />Submitting...</> : "SUBMIT REVIEW"}
      </Button>
    </div>
  );
}

// ── Trace Stream ──────────────────────────────────────────────────────────────

type TraceEvent = { id: number; time: string; type: "phase" | "system" | "error" | "activity"; message: string };

function TraceStream({ runState, completedCount, phaseTimeline, tickerMessages, hardlockReason, sessionId }: {
  runState: RunState;
  completedCount: number;
  phaseTimeline: PhaseTimelineEntry[];
  tickerMessages: string[];
  hardlockReason: string | null;
  sessionId?: number | null;
}) {
  const [events, setEvents] = useState<TraceEvent[]>([]);
  const traceRef = useRef<HTMLDivElement>(null);
  const prevCountRef = useRef(0);
  const eventIdRef = useRef(0);

  const nowStr = () => new Date().toLocaleTimeString("en-US", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });

  useEffect(() => {
    if (runState === "idle" || runState === "error") {
      setEvents([]);
      prevCountRef.current = 0;
      return;
    }
    if (runState === "running" && prevCountRef.current === 0 && completedCount === 0) {
      setEvents([{ id: ++eventIdRef.current, time: nowStr(), type: "system", message: "Analysis initiated — deep scan sequence armed" }]);
    }
  }, [runState]);

  useEffect(() => {
    if (completedCount > prevCountRef.current) {
      const newEvents: TraceEvent[] = [];
      for (let i = prevCountRef.current + 1; i <= completedCount; i++) {
        const entry = phaseTimeline.find(p => p.phaseNumber === i);
        const type = entry?.state === "hardlock" ? "error" : "phase";
        newEvents.push({
          id: ++eventIdRef.current,
          time: nowStr(),
          type,
          message: `Analysis step complete.`,
        });
      }
      setEvents(prev => [...prev, ...newEvents].slice(-40));
      prevCountRef.current = completedCount;
    }
  }, [completedCount]);

  useEffect(() => {
    if (runState === "completed") {
      setEvents(prev => [...prev, { id: ++eventIdRef.current, time: nowStr(), type: "system", message: "ANALYSIS COMPLETE — RESULTS APPROVED" }]);
    } else if (runState === "hardlocked") {
      setEvents(prev => [...prev, { id: ++eventIdRef.current, time: nowStr(), type: "error", message: `NEEDS REVIEW — ${hardlockReason ?? "Output held back for quality check"}` }]);
    }
  }, [runState]);

  useEffect(() => {
    if (tickerMessages.length > 0 && runState === "running") {
      const msg = tickerMessages[0];
      setEvents(prev => {
        if (prev.length > 0 && prev[prev.length - 1].type === "activity") {
          const updated = [...prev];
          updated[updated.length - 1] = { id: updated[updated.length - 1].id, time: nowStr(), type: "activity" as const, message: msg };
          return updated;
        }
        return [...prev, { id: ++eventIdRef.current, time: nowStr(), type: "activity" as const, message: msg }].slice(-40);
      });
    }
  }, [tickerMessages.length]);

  useEffect(() => {
    if (traceRef.current) {
      traceRef.current.scrollTop = traceRef.current.scrollHeight;
    }
  }, [events.length]);

  return (
    <div className="rounded-xl overflow-hidden" style={{ background: "#080b10", border: "1px solid rgba(0,229,255,0.10)" }} data-testid="panel-trace-stream">
      <div className="px-4 py-2 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(0,229,255,0.08)", background: "#0b0f14" }}>
        <Activity className="w-3 h-3" style={{ color: "rgba(0,229,255,0.95)" }} />
        <span className="font-orbitron text-[12px] uppercase tracking-[0.22em]" style={{ color: "rgba(0,229,255,0.95)" }}>Trace Stream</span>
        {sessionId != null && (
          <span className="font-mono text-[12px] font-bold tracking-wider px-1.5 py-0.5 rounded" data-testid="trace-session-id" style={{ color: "rgba(0,229,255,0.95)", background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)" }}>SID {sessionId}</span>
        )}
        {runState === "running" && (
          <div className="w-1.5 h-1.5 rounded-full animate-pulse ml-1" style={{ background: "#00e5ff", boxShadow: "0 0 4px rgba(0,229,255,0.88)" }} />
        )}
      </div>
      <div ref={traceRef} className="overflow-y-auto overflow-x-hidden px-4 py-2 space-y-0.5 font-mono" style={{ minHeight: 36, maxHeight: 72, scrollbarWidth: "none" }}>
        {events.length === 0 ? (
          <div className="text-[12px] py-2" style={{ color: "rgba(229,233,240,0.62)" }}>Awaiting analysis activation...</div>
        ) : events.map(ev => (
          <div key={ev.id} className="flex items-baseline gap-2 trace-row">
            <span className="shrink-0 text-[12px]" style={{ color: "rgba(0,229,255,0.38)" }}>[{ev.time}]</span>
            <span className={`text-[12px] min-w-0 break-words uppercase tracking-wider ${
              ev.type === "phase" ? "" : ev.type === "error" ? "" : ev.type === "activity" ? "" : ""
            }`} style={{
              color: ev.type === "phase" ? "rgba(0,229,255,0.90)"
                : ev.type === "error" ? "rgba(255,92,92,0.75)"
                : ev.type === "system" ? "rgba(102,240,255,0.60)"
                : "rgba(229,233,240,0.62)"
            }}>
              {ev.message}
            </span>
          </div>
        ))}
        {runState === "running" && (
          <span className="text-[12px] animate-trace-blink" style={{ color: "rgba(0,229,255,0.90)" }}>_</span>
        )}
      </div>
    </div>
  );
}

// ── Hardlock Panel ────────────────────────────────────────────────────────────

function HardlockPanel({ hardlockReason, isAdmin }: { hardlockReason: string | null; isAdmin?: boolean }) {
  const [expanded, setExpanded] = useState(false);

  if (isAdmin) {
    return (
      <div className="glass-panel rounded-xl p-4 space-y-3 border-destructive/20 bg-red-950/10 animate-fade-up" data-testid="panel-hardlock">
        <div className="flex items-start gap-3">
          <Lock className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-bold text-destructive font-mono mb-1">Analysis Terminated — Output Withheld</div>
            <div className="text-xs text-white/55 leading-relaxed">
              {hardlockReason ?? "The quality review determined that this content cannot be processed to completion. The analysis has concluded without output release."}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg animate-fade-up" style={{ background: "rgba(239,68,68,0.03)", border: "1px solid rgba(239,68,68,0.10)" }} data-testid="panel-hardlock">
      <button
        data-testid="button-hardlock-expand"
        onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:opacity-80 transition-opacity"
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(239,68,68,0.5)" }} />
        <span className="text-[12px] font-mono font-semibold flex-1" style={{ color: "rgba(239,68,68,0.55)" }}>
          Protocol review did not complete
        </span>
        {expanded ? <ChevronUp className="w-3 h-3" style={{ color: "rgba(239,68,68,0.35)" }} /> : <ChevronDown className="w-3 h-3" style={{ color: "rgba(239,68,68,0.35)" }} />}
      </button>
      {expanded && (
        <div className="px-3 pb-3 space-y-2 border-t" style={{ borderColor: "rgba(239,68,68,0.06)" }}>
          <p className="text-[12px] text-white/55 leading-relaxed pt-2">
            {hardlockReason ?? "The quality review could not certify this output. The standard AI response is shown above instead."}
          </p>
          <p className="text-[12px] text-white/55 leading-relaxed">
            <span className="text-white/55 font-medium">What does this mean?</span> The multi-layer review could not clear this content for certified output. The response above comes directly from the AI model without multi-layer validation.
          </p>
          <p className="text-[12px] text-white/55 leading-relaxed">
            <span className="text-white/55 font-medium">What to do next:</span> You may rephrase, reduce ambiguity, or narrow the scope of your request and try again.
          </p>
        </div>
      )}
    </div>
  );
}

// ── Invite Gate ────────────────────────────────────────────────────────────────

function getRandomSuggestion(): { main: string; category: string } | null {
  try {
    const active = welcomeSuggestions.filter(s => s.active);
    if (active.length === 0) return null;
    const pick = active[Math.floor(Math.random() * active.length)];
    return { main: pick.main, category: pick.category };
  } catch {
    return null;
  }
}

interface CertificateOnlyData {
  certificate: { sessionId: number; document: string; generatedAt: string; sessionStatus: string } | null;
  sessionStatus: string | null;
}

function CertificateOnlyView({ data }: { data: CertificateOnlyData }) {
  const handleDownload = () => {
    if (!data.certificate) return;
    const blob = new Blob([data.certificate.document], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `resonance-certificate-${data.certificate.sessionId}.txt`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const isPending = !data.certificate && data.sessionStatus && ["running", "pending", "queued"].includes(data.sessionStatus);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4"
      style={{ background: "rgba(4,8,14,0.97)" }}
      data-testid="view-certificate-only"
    >
      <div
        className="relative w-full max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl animate-fade-up"
        style={{
          background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
          border: "1px solid rgba(0,229,255,0.26)",
          boxShadow: "0 0 60px rgba(0,229,255,0.10), 0 0 0 1px rgba(0,229,255,0.06), inset 0 1px 0 rgba(0,229,255,0.08), inset 0 -1px 0 rgba(0,0,0,0.40)",
        }}
      >
        <div className="px-5 py-6 sm:px-8 sm:py-8">
          <div className="text-center mb-6">
            <div className="flex justify-center mb-4">
              <div
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center"
                style={{
                  border: "2px solid rgba(0,229,255,0.45)",
                  boxShadow: "0 0 24px rgba(0,229,255,0.20), inset 0 0 12px rgba(0,229,255,0.06)",
                  background: "rgba(0,229,255,0.06)",
                }}
              >
                <FileText className="w-7 h-7 sm:w-8 sm:h-8" style={{ color: "rgba(0,229,255,0.80)" }} />
              </div>
            </div>
            <div className="font-orbitron text-[12px] tracking-[0.25em] uppercase leading-none mb-1.5" style={{ color: "rgba(0,229,255,0.95)" }}>
              urbanwolfprotocol.com
            </div>
            <div className="font-orbitron text-base sm:text-lg tracking-[0.12em] leading-tight mb-1" style={{ color: "rgba(229,233,240,0.90)" }}>
              EXECUTION CERTIFICATE
            </div>
            <div className="text-[12px] font-mono mt-2" style={{ color: "rgba(229,233,240,0.55)" }}>
              Your invite code has been fully used. Your certificate is below.
            </div>
          </div>

          {isPending ? (
            <div className="rounded-lg px-4 py-6 text-center" style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.15)" }}>
              <Loader2 className="w-8 h-8 mx-auto mb-3 animate-spin" style={{ color: "rgba(0,229,255,0.70)" }} />
              <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.75)" }} data-testid="text-certificate-pending">
                Your session is still processing. The certificate will be available once the analysis is complete.
              </div>
              <div className="text-[11px] font-mono mt-2" style={{ color: "rgba(229,233,240,0.45)" }}>
                Status: {data.sessionStatus?.toUpperCase()}
              </div>
            </div>
          ) : data.certificate ? (
            <>
              <div
                className="rounded-lg overflow-hidden mb-5"
                style={{ border: "1px solid rgba(0,229,255,0.15)", background: "rgba(6,8,12,0.80)" }}
              >
                <pre
                  className="text-[11px] sm:text-xs font-mono leading-relaxed p-4 sm:p-5 overflow-x-auto whitespace-pre-wrap break-words"
                  style={{ color: "rgba(229,233,240,0.82)" }}
                  data-testid="text-certificate-content"
                >
                  {data.certificate.document}
                </pre>
              </div>
              <div className="flex justify-center">
                <Button
                  onClick={handleDownload}
                  className="font-orbitron text-[12px] tracking-widest px-8"
                  style={{ background: "#00e5ff", color: "#0b0f14" }}
                  data-testid="button-download-certificate"
                >
                  <FileText className="w-4 h-4 mr-2" />
                  DOWNLOAD CERTIFICATE
                </Button>
              </div>
            </>
          ) : (
            <div className="rounded-lg px-4 py-6 text-center" style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.15)" }}>
              <AlertCircle className="w-8 h-8 mx-auto mb-3" style={{ color: "rgba(229,233,240,0.45)" }} />
              <div className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.65)" }} data-testid="text-certificate-unavailable">
                No completed session found for this invite code. The certificate is not available.
              </div>
            </div>
          )}

          <div className="mt-6 text-center">
            <div className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>
              Urban Wolf Protocol: Resonance v1.1
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function InviteGate({ onUnlocked, initialError }: { onUnlocked: (token: string, code: string, isAdmin?: boolean, remainingUses?: number) => void; initialError?: string | null }) {
  const [code, setCode]       = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState<string | null>(initialError ?? null);
  useEffect(() => { if (initialError) setError(initialError); }, [initialError]);
  const [requestAccessOpen, setRequestAccessOpen] = useState(false);
  const [welcomeData, setWelcomeData] = useState<{ token: string; code: string; isAdmin: boolean; remainingUses: number; suggestion: { main: string; category: string } | null } | null>(null);
  const [certificateOnlyData, setCertificateOnlyData] = useState<CertificateOnlyData | null>(null);

  const handleRedeem = async () => {
    const trimmed = code.trim();
    if (!trimmed) return;
    setLoading(true); setError(null);
    try {
      const res = await fetch("/api/public/invite/redeem", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed, termsAccepted: true }),
      });
      if (res.status === 410) {
        const data = await res.json().catch(() => ({}));
        if (data.certificateOnly) {
          setCertificateOnlyData({
            certificate: data.certificate || null,
            sessionStatus: data.sessionStatus || null,
          });
        } else {
          setError("This code has already been used the maximum number of times.");
        }
      } else if (!res.ok) {
        setError("Invalid invite code. Please check and try again.");
      } else {
        const data = await res.json();
        
        if (data.isAdmin) {
          onUnlocked(data.token, trimmed, true, data.remainingUses);
        } else {
          setWelcomeData({
            token: data.token,
            code: trimmed,
            isAdmin: false,
            remainingUses: data.remainingUses ?? 0,
            suggestion: getRandomSuggestion(),
          });
        }
      }
    } catch {
      setError("Connection error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (certificateOnlyData) {
    return <CertificateOnlyView data={certificateOnlyData} />;
  }

  if (welcomeData) {
    return (
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4"
        style={{ background: "rgba(4,8,14,0.96)" }}
        data-testid="modal-invite-welcome"
      >
        <div
          className="relative w-full max-w-[min(22rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-xl animate-fade-up"
          style={{
            background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
            border: "1px solid rgba(0,229,255,0.26)",
            boxShadow: "0 0 60px rgba(0,229,255,0.10), 0 0 0 1px rgba(0,229,255,0.06), inset 0 1px 0 rgba(0,229,255,0.08), inset 0 -1px 0 rgba(0,0,0,0.40)"
          }}
        >
          <div className="px-4 py-5 sm:px-6 sm:py-7 text-center space-y-4 sm:space-y-5">
            <div className="flex justify-center">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center"
                style={{ border: "2px solid rgba(34,197,94,0.45)", boxShadow: "0 0 24px rgba(34,197,94,0.20), inset 0 0 12px rgba(34,197,94,0.06)", background: "rgba(34,197,94,0.06)" }}>
                <CheckCircle2 className="w-7 h-7 sm:w-8 sm:h-8" style={{ color: "rgba(34,197,94,0.80)" }} />
              </div>
            </div>
            <div>
              <div className="font-orbitron text-[12px] tracking-[0.25em] uppercase leading-none mb-1.5" style={{ color: "rgba(0,229,255,0.95)" }}>urbanwolfprotocol.com</div>
              <div className="font-orbitron text-base sm:text-lg tracking-[0.12em] leading-tight mb-1" style={{ color: "rgba(229,233,240,0.90)" }}>ACCESS GRANTED</div>
              <div className="text-[12px] font-mono mt-2" style={{ color: "rgba(229,233,240,0.68)" }}>
                Welcome to the RESONANCE Engine.
              </div>
            </div>
            <div className="rounded-lg px-3.5 py-2.5"
              style={{ background: "rgba(0,229,255,0.05)", border: "1px solid rgba(0,229,255,0.15)" }}>
              <div className="text-[9px] font-mono uppercase tracking-[0.18em] mb-1" style={{ color: "rgba(0,229,255,0.92)" }}>Code Status</div>
              <div className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.92)" }} data-testid="text-welcome-remaining">
                {welcomeData.remainingUses > 0
                  ? <>{welcomeData.remainingUses} use{welcomeData.remainingUses !== 1 ? "s" : ""} remaining on your code</>
                  : welcomeData.remainingUses === 0
                    ? <>This was the last use of your code</>
                    : <>Code redeemed successfully</>
                }
              </div>
            </div>
            {welcomeData.suggestion && (
              <div className="rounded-lg px-3.5 py-3"
                style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.12)" }}>
                <div className="text-[9px] font-mono uppercase tracking-[0.18em] mb-1.5" style={{ color: "rgba(0,229,255,0.88)" }}>Try This</div>
                <div className="text-[13px] font-mono leading-relaxed italic" style={{ color: "rgba(0,229,255,0.70)" }} data-testid="text-welcome-suggestion">
                  "{welcomeData.suggestion.main}"
                </div>
                <div className="text-[10px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.72)" }}>
                  {welcomeData.suggestion.category}
                </div>
              </div>
            )}
            <Button
              data-testid="button-welcome-begin"
              onClick={() => onUnlocked(welcomeData.token, welcomeData.code, welcomeData.isAdmin, welcomeData.remainingUses)}
              className="w-full font-orbitron text-[12px] tracking-widest"
              style={{ background: "#00e5ff", color: "#0b0f14" }}
            >
              BEGIN
            </Button>
          </div>
          <div className="px-4 pb-3 sm:px-6 sm:pb-4 text-center">
            <div className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.62)" }}>
              Urban Wolf Protocol: Resonance v1.1
            </div>
          </div>
        </div>
      </div>
    );
  }

  const featureHighlights = [
    { icon: <Layers className="w-5 h-5 sm:w-6 sm:h-6" />, title: "Deep Analysis", desc: "Surface the hidden meaning, patterns, and connections that standard AI tools consistently miss" },
    { icon: <Shield className="w-5 h-5 sm:w-6 sm:h-6" />, title: "Verified Results", desc: "Every result includes a tamper-proof verification report" },
    { icon: <Zap className="w-5 h-5 sm:w-6 sm:h-6" />, title: "Compare AI Models", desc: "Compare results across different AI models side by side" },
    { icon: <Activity className="w-5 h-5 sm:w-6 sm:h-6" />, title: "Live Progress", desc: "Watch your analysis happen in real time with live progress tracking" },
  ];

  return (
    <div
      className="fixed inset-0 z-[60] overflow-y-auto"
      style={{ background: "rgba(4,8,14,0.97)" }}
      data-testid="modal-invite-gate"
    >
      <AnimatedBackground />

      <div className="relative z-10 min-h-[100dvh] flex flex-col items-center justify-center px-5 py-6 sm:px-8 sm:py-10 lg:py-14">
        <div className="w-full max-w-2xl lg:max-w-3xl animate-fade-up">

          <div className="flex justify-center mb-4 sm:mb-5">
            <div
              className="w-[80px] h-[80px] sm:w-[100px] sm:h-[100px] lg:w-[110px] lg:h-[110px] rounded-full flex items-center justify-center sigil-running"
              style={{
                border: "2px solid rgba(0,229,255,0.38)",
                boxShadow: "0 0 40px rgba(0,229,255,0.22), 0 0 80px rgba(0,229,255,0.08), inset 0 0 20px rgba(0,229,255,0.06)",
                background: "rgba(0,229,255,0.04)"
              }}
            >
              <svg className="w-[48px] h-[48px] sm:w-[60px] sm:h-[60px] lg:w-[68px] lg:h-[68px]" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg">
                <g className="ring-cw-idle">
                  <circle cx="11" cy="11" r="6" fill="rgba(7,10,16,0.90)" stroke="#00e5ff" strokeOpacity="0.38" strokeWidth="0.9" />
                  {Array.from({ length: 8 }, (_, i) => {
                    const ba = (i / 8) * 2 * Math.PI;
                    const rh = 12 * (Math.PI / 180); const th = 8 * (Math.PI / 180);
                    const rR = 6; const tR = 9.5;
                    const p1x = 11 + rR * Math.cos(ba - rh), p1y = 11 + rR * Math.sin(ba - rh);
                    const p2x = 11 + tR * Math.cos(ba - th), p2y = 11 + tR * Math.sin(ba - th);
                    const p3x = 11 + tR * Math.cos(ba + th), p3y = 11 + tR * Math.sin(ba + th);
                    const p4x = 11 + rR * Math.cos(ba + rh), p4y = 11 + rR * Math.sin(ba + rh);
                    return <polygon key={i} points={`${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}`} fill="#00e5ff" fillOpacity="0.70" />;
                  })}
                  <circle cx="11" cy="11" r="2.5" fill="rgba(7,10,16,0.95)" stroke="#00e5ff" strokeOpacity="0.52" strokeWidth="0.8" />
                </g>
              </svg>
            </div>
          </div>

          <div className="text-center mb-5 sm:mb-6">
            <div className="font-orbitron text-sm sm:text-base tracking-[0.3em] uppercase leading-none mb-2 sm:mb-3" style={{ color: "rgba(0,229,255,0.90)" }}>
              Urban Wolf Protocol
            </div>
            <h1 className="font-orbitron text-[28px] sm:text-[36px] lg:text-[42px] tracking-[0.14em] leading-tight mb-2 sm:mb-3" style={{ color: "rgba(229,233,240,0.97)", textShadow: "0 0 30px rgba(0,229,255,0.15)" }}>
              RESONANCE
            </h1>
            <p className="text-base sm:text-lg font-mono tracking-wide" style={{ color: "rgba(0,229,255,0.85)" }}>
              AI Content Intelligence Engine
            </p>
            <p className="text-sm sm:text-base font-mono mt-1.5 max-w-lg mx-auto leading-relaxed" style={{ color: "rgba(229,233,240,0.65)" }}>
              An AI analysis engine built to find what others miss — deeper insights, verified findings, and meaning you can trust.
            </p>
          </div>

          <div className="w-full max-w-md mx-auto mb-8 sm:mb-10">
            <div
              className="rounded-xl px-5 py-6 sm:px-8 sm:py-8"
              style={{
                background: "linear-gradient(160deg, rgba(20,27,36,0.85) 0%, rgba(14,21,32,0.90) 60%, rgba(10,16,24,0.95) 100%)",
                border: "1px solid rgba(0,229,255,0.22)",
                boxShadow: "0 0 60px rgba(0,229,255,0.08), inset 0 1px 0 rgba(0,229,255,0.08)"
              }}
            >
              <div className="text-center mb-5">
                <div className="font-orbitron text-base sm:text-lg tracking-wider mb-1.5" style={{ color: "rgba(229,233,240,0.90)" }}>
                  Invite Only Access
                </div>
                <div className="text-base font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>
                  Enter your invite code to continue
                </div>
              </div>

              <div className="space-y-4">
                <input
                  data-testid="input-invite-code"
                  type="text"
                  value={code}
                  onChange={e => setCode(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleRedeem()}
                  placeholder="Enter invite code"
                  maxLength={64}
                  className="w-full rounded-lg px-5 py-3.5 text-center font-mono tracking-wider focus:outline-none transition-colors text-base"
                  style={{ background: "rgba(11,15,20,0.8)", border: "1px solid rgba(0,229,255,0.18)", color: "rgba(229,233,240,0.92)", fontSize: "16px" }}
                  onFocus={e => e.currentTarget.style.borderColor = "rgba(0,229,255,0.88)"}
                  onBlur={e => e.currentTarget.style.borderColor = "rgba(0,229,255,0.18)"}
                  autoComplete="off"
                  spellCheck={false}
                />
                {error && (
                  <div className="flex items-center gap-2.5 text-sm font-mono bg-red-950/20 border border-destructive/20 rounded-lg px-4 py-3 text-destructive/80" data-testid="text-invite-error">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {error}
                  </div>
                )}
                <Button
                  data-testid="button-unlock-access"
                  onClick={handleRedeem}
                  disabled={loading || code.trim().length < 4}
                  className="w-full font-orbitron text-sm tracking-widest py-3 h-auto"
                  style={{ background: "#00e5ff", color: "#0b0f14" }}
                >
                  {loading ? <><Loader2 className="w-4 h-4 mr-2.5 animate-spin" />Verifying...</> : "UNLOCK ACCESS"}
                </Button>
              </div>
            </div>

            <div className="text-center mt-5 space-y-2.5">
              <button
                data-testid="button-request-access-gate"
                onClick={() => setRequestAccessOpen(true)}
                className="text-sm font-mono transition-colors hover:underline"
                style={{ color: "rgba(0,229,255,0.90)" }}
              >
                Don't have a code? Request Access
              </button>
              <div className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.40)" }} data-testid="text-invite-expiry-note">
                Codes expire after 5 days of inactivity. Single-use codes are removed 24 hours after use.
              </div>
              <div className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.62)" }}>
                Urban Wolf Protocol: Resonance v1.1
              </div>
            </div>
          </div>

          <div className="text-center mb-4 sm:mb-5">
            <div className="font-orbitron text-xs sm:text-sm tracking-[0.25em] uppercase" style={{ color: "rgba(0,229,255,0.60)" }}>
              What is RESONANCE
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            {featureHighlights.map((f, i) => (
              <div
                key={i}
                className="rounded-lg px-4 py-3.5 sm:px-5 sm:py-4 flex items-start gap-3 sm:gap-4"
                style={{
                  background: "rgba(0,229,255,0.03)",
                  border: "1px solid rgba(0,229,255,0.12)",
                  boxShadow: "inset 0 1px 0 rgba(0,229,255,0.05)"
                }}
                data-testid={`feature-highlight-${i}`}
              >
                <div className="shrink-0 mt-0.5" style={{ color: "rgba(0,229,255,0.80)" }}>
                  {f.icon}
                </div>
                <div>
                  <div className="font-orbitron text-[13px] sm:text-sm tracking-wider mb-1" style={{ color: "rgba(229,233,240,0.92)" }}>
                    {f.title}
                  </div>
                  <div className="text-[13px] sm:text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.62)" }}>
                    {f.desc}
                  </div>
                </div>
              </div>
            ))}
          </div>

        </div>
      </div>
      <RequestAccessDialog open={requestAccessOpen} onOpenChange={setRequestAccessOpen} />
    </div>
  );
}

// ── Terms Modal ───────────────────────────────────────────────────────────────

function TermsModal({ onAccept }: { onAccept: () => void }) {
  const { tierTimes } = useRuntimeStats();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      style={{ background: "rgba(4,8,14,0.92)" }}
      data-testid="modal-terms"
    >
      <div
        className="relative w-full max-w-[min(26rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-xl animate-fade-up"
        style={{
          background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
          border: "1px solid rgba(0,229,255,0.26)",
          boxShadow: "0 0 60px rgba(0,229,255,0.10), 0 0 0 1px rgba(0,229,255,0.06), inset 0 1px 0 rgba(0,229,255,0.08), inset 0 -1px 0 rgba(0,0,0,0.40)"
        }}
      >
        <div className="px-4 py-3 sm:px-6 sm:py-5 shrink-0" style={{ borderBottom: "1px solid rgba(0,229,255,0.08)" }}>
          <div className="flex items-center gap-3 mb-1">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-md flex items-center justify-center"
              style={{ border: "1px solid rgba(0,229,255,0.3)", background: "rgba(0,229,255,0.08)" }}>
              <Shield className="w-3.5 h-3.5 sm:w-4 sm:h-4" style={{ color: "#00e5ff" }} />
            </div>
            <div className="font-orbitron text-[12px] sm:text-[12px] tracking-[0.1em]" style={{ color: "rgba(229,233,240,0.92)" }}>Before You Continue</div>
          </div>
          <div className="text-[12px] font-mono uppercase tracking-widest mt-1" style={{ color: "rgba(0,229,255,0.88)" }}>Terms of Use</div>
        </div>
        <div className="px-4 py-3 sm:px-6 sm:py-5 space-y-3 sm:space-y-4 overflow-y-auto min-h-0 flex-1">
          <p className="text-[12px] sm:text-xs text-white/60 leading-relaxed">
            This tool uses an automated review process to analyse and structure your content. All submissions are processed, logged, and reviewed for quality and compliance.
          </p>
          <div className="rounded-lg px-2.5 py-2 sm:px-3 sm:py-2.5 space-y-2 sm:space-y-2.5" style={{ border: "1px solid rgba(0,229,255,0.10)", background: "rgba(0,229,255,0.03)" }}>
            <p className="text-[12px] sm:text-xs text-white/70 leading-relaxed">
              Each submission is thoroughly analyzed before output is released. Expected runtime depends on which analysis type you select:
            </p>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[12px] font-mono">
                <span className="text-white/50">Psychology / Personal</span>
                <span className="font-bold" style={{ color: "rgba(0,229,255,0.88)" }}>{tierTimes.analysis.min}–{tierTimes.analysis.max} min</span>
              </div>
              <div className="flex items-center justify-between text-[12px] font-mono">
                <span className="text-white/50">Creative / Symbolic</span>
                <span className="text-amber-400 font-bold">{tierTimes.creative.min}–{tierTimes.creative.max} min</span>
              </div>
              <div className="flex items-center justify-between text-[12px] font-mono">
                <span className="text-white/50">Full / Investigative</span>
                <span className="font-bold" style={{ color: "#00e5ff" }}>{tierTimes.full.min}–{tierTimes.full.max} min</span>
              </div>
            </div>
            <p className="text-[12px] font-mono text-white/55 leading-relaxed">
              Complex content pushes runtime toward the upper end.
            </p>
            <p className="text-[12px] font-mono text-white/55 leading-relaxed">
              Do not close or refresh the page while a run is in progress.
            </p>
          </div>
          <p className="text-[12px] sm:text-xs text-white/60 leading-relaxed">
            Some content may not pass review. If your submission is not approved, no output will be released. This is by design — the system is built to enforce a strict standard.
          </p>
          <p className="text-[12px] sm:text-xs text-white/60 leading-relaxed">
            By using this tool you agree not to attempt to probe, test, or reverse-engineer the review process, submit content at scale or in an automated manner, or attempt to circumvent access restrictions. Repeated violations will result in permanent access restriction.
          </p>
          <p className="text-[12px] sm:text-xs text-white/55 leading-relaxed">
            Submissions and associated metadata (including your IP address) are retained for audit and compliance purposes.
          </p>
          <p className="text-[11px] sm:text-[12px] italic text-white/45 leading-relaxed" data-testid="text-ai-disclaimer-terms">
            This system is engineered for structured, high-confidence analysis with built-in validation layers. As with all AI systems, rare imperfections are possible, but safeguards are in place to minimize them.
          </p>
        </div>
        <div className="px-4 py-3 sm:px-6 sm:py-4 shrink-0" style={{ borderTop: "1px solid rgba(0,229,255,0.08)" }}>
          <Button
            data-testid="button-accept-terms"
            onClick={onAccept}
            className="w-full font-orbitron tracking-widest text-[12px]"
            style={{ background: "#00e5ff", color: "#0b0f14", boxShadow: "0 0 20px rgba(0,229,255,0.20)" }}
          >
            <CheckCheck className="w-3.5 h-3.5 mr-2" />
            I UNDERSTAND AND AGREE
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Request Access Dialog (public invite request) ─────────────────────────────

function RequestAccessDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    company: "",
    reason: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setFormError(null);
    if (!formData.fullName.trim() || !formData.email.trim() || formData.reason.trim().length < 10) {
      setFormError("Please fill in all required fields. Reason must be at least 10 characters.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/public/access-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(formData),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setFormError(data.error || "Failed to submit request.");
        return;
      }
      setSubmitted(true);
    } catch {
      setFormError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const inputStyle = {
    background: "rgba(6,8,12,0.8)",
    border: "1px solid rgba(0,229,255,0.38)",
    color: "#e5e9f0",
    fontSize: "16px",
    fontFamily: "monospace",
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { setSubmitted(false); setFormError(null); } }}>
      <DialogContent className="max-w-[min(28rem,calc(100vw-1.5rem))]" style={{ background: "#0c1018", border: "1px solid rgba(0,229,255,0.38)", color: "#e5e9f0" }}>
        <DialogHeader>
          <DialogTitle className="font-mono text-sm uppercase tracking-widest" style={{ color: "#00e5ff" }} data-testid="text-request-access-title">
            {submitted ? "Request Submitted" : "Request Access"}
          </DialogTitle>
          {!submitted && (
            <DialogDescription className="text-[12px] sm:text-xs font-mono" style={{ color: "rgba(229,233,240,0.68)" }}>
              Request an invite code to access RESONANCE.
            </DialogDescription>
          )}
        </DialogHeader>

        {submitted ? (
          <div className="py-6 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "#00e5ff" }} />
            <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.95)" }} data-testid="text-request-access-success">
              Your request has been submitted for review. You will receive an invite code once approved.
            </p>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="font-mono text-xs" style={{ borderColor: "rgba(0,229,255,0.3)", color: "#00e5ff" }} data-testid="button-close-request-success">
              Close
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Full Name *</label>
                <input value={formData.fullName} onChange={e => setFormData(d => ({ ...d, fullName: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-full-name" />
              </div>
              <div>
                <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Email *</label>
                <input type="email" value={formData.email} onChange={e => setFormData(d => ({ ...d, email: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-email" />
              </div>
            </div>
            <div>
              <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Company / Organization (optional)</label>
              <input value={formData.company} onChange={e => setFormData(d => ({ ...d, company: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-company" />
            </div>
            <div>
              <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Why do you want access? * (min 10 chars)</label>
              <Textarea value={formData.reason} onChange={e => setFormData(d => ({ ...d, reason: e.target.value }))} rows={3} className="font-mono" style={{ ...inputStyle, resize: "none", fontSize: "16px" }} data-testid="textarea-request-reason" />
            </div>
            {formError && <p className="text-xs font-mono text-red-400" data-testid="text-request-form-error">{formError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="font-mono text-xs" style={{ borderColor: "rgba(0,229,255,0.2)", color: "rgba(229,233,240,0.68)" }} data-testid="button-cancel-request-access">Cancel</Button>
              <Button size="sm" onClick={handleSubmit} disabled={submitting} className="font-mono text-xs" style={{ background: "rgba(0,229,255,0.2)", border: "1px solid rgba(0,229,255,0.92)", color: "#00e5ff" }} data-testid="button-submit-request-access">
                {submitting ? "Submitting..." : "Submit Request"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ── API Access Request Dialog ─────────────────────────────────────────────────

function ApiAccessRequestDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    company: "",
    useCase: "",
    expectedVolume: "",
    usageType: "commercial" as "commercial" | "personal" | "research",
    referralSource: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setFormError(null);
    if (!formData.fullName.trim() || !formData.email.trim() || formData.useCase.trim().length < 10) {
      setFormError("Please fill in all required fields. Use case must be at least 10 characters.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/public/api-access-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(formData),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setFormError(data.error || "Failed to submit request.");
        return;
      }
      setSubmitted(true);
    } catch {
      setFormError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const inputStyle = {
    background: "rgba(6,8,12,0.8)",
    border: "1px solid rgba(0,229,255,0.38)",
    color: "#e5e9f0",
    fontSize: "16px",
    fontFamily: "monospace",
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { setSubmitted(false); setFormError(null); } }}>
      <DialogContent className="max-w-[min(28rem,calc(100vw-1.5rem))]" style={{ background: "#0c1018", border: "1px solid rgba(0,229,255,0.38)", color: "#e5e9f0" }}>
        <DialogHeader>
          <DialogTitle className="font-mono text-sm uppercase tracking-widest" style={{ color: "#00e5ff" }} data-testid="text-api-access-title">
            {submitted ? "Request Submitted" : "Request API Access"}
          </DialogTitle>
          {!submitted && (
            <>
              <DialogDescription className="text-[12px] sm:text-xs font-mono" style={{ color: "rgba(229,233,240,0.68)" }}>
                Get programmatic access to the RESONANCE analysis engine via REST API.
              </DialogDescription>
              <p className="text-[12px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.68)" }} data-testid="text-api-pricing-note">
                Access is credit-based. Approved accounts receive a monthly allocation based on their assigned tier.
              </p>
            </>
          )}
        </DialogHeader>

        {submitted ? (
          <div className="py-6 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "#00e5ff" }} />
            <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.95)" }} data-testid="text-api-access-success">
              Your request has been submitted for review. You will be contacted at <span style={{ color: "#00e5ff" }}>{formData.email}</span> once approved.
            </p>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="font-mono text-xs" style={{ borderColor: "rgba(0,229,255,0.3)", color: "#00e5ff" }} data-testid="button-close-api-success">
              Close
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Full Name *</label>
                <input value={formData.fullName} onChange={e => setFormData(d => ({ ...d, fullName: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-api-full-name" />
              </div>
              <div>
                <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Email *</label>
                <input type="email" value={formData.email} onChange={e => setFormData(d => ({ ...d, email: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-api-email" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Company / Organization</label>
                <input value={formData.company} onChange={e => setFormData(d => ({ ...d, company: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-api-company" />
              </div>
              <div>
                <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Expected Monthly Volume</label>
                <input value={formData.expectedVolume} onChange={e => setFormData(d => ({ ...d, expectedVolume: e.target.value }))} placeholder="e.g., 100-500 analyses" className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-api-volume" />
              </div>
            </div>
            <div>
              <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Usage Type *</label>
              <div className="flex gap-3">
                {(["commercial", "personal", "research"] as const).map(t => (
                  <button key={t} onClick={() => setFormData(d => ({ ...d, usageType: t }))} className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[12px] font-mono transition-colors" style={formData.usageType === t ? { background: "rgba(0,229,255,0.2)", border: "1px solid rgba(0,229,255,0.90)", color: "#00e5ff" } : { background: "rgba(6,8,12,0.6)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(229,233,240,0.68)" }} data-testid={`button-usage-type-${t}`}>
                    {t.charAt(0).toUpperCase() + t.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Intended Use Case * (min 10 chars)</label>
              <Textarea value={formData.useCase} onChange={e => setFormData(d => ({ ...d, useCase: e.target.value }))} rows={3} className="font-mono" style={{ ...inputStyle, resize: "none", fontSize: "16px" }} data-testid="textarea-api-use-case" />
            </div>
            <div>
              <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>How did you hear about RESONANCE?</label>
              <input value={formData.referralSource} onChange={e => setFormData(d => ({ ...d, referralSource: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-api-referral" />
            </div>
            {formError && <p className="text-xs font-mono text-red-400" data-testid="text-api-form-error">{formError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="font-mono text-xs" style={{ borderColor: "rgba(0,229,255,0.2)", color: "rgba(229,233,240,0.68)" }} data-testid="button-cancel-api-request">Cancel</Button>
              <Button size="sm" onClick={handleSubmit} disabled={submitting} className="font-mono text-xs" style={{ background: "rgba(0,229,255,0.2)", border: "1px solid rgba(0,229,255,0.92)", color: "#00e5ff" }} data-testid="button-submit-api-request">
                {submitting ? "Submitting..." : "Submit Request"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────

export default function PublicHome() {
  const [activeSection, setActiveSection] = useState<Section>(() => {
    if (typeof window !== "undefined" && window.location.hash === "#analyze") return "execution";
    return "runtime";
  });
  const [input, setInput]         = useState("");
  const [runState, setRunState]   = useState<RunState>("idle");
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [status, setStatus]       = useState<PublicStatus | null>(null);
  const [error, setError]         = useState<string | null>(null);
  const [provider, setProvider]   = useState<ProviderName>("openai");
  const [contentType, setContentType] = useState<"auto" | "interpretive" | "factual">("auto");
  const [imageData, setImageData] = useState<string | null>(null);
  const [analysisType, setAnalysisType] = useState<SelectedAnalysisType | null>(null);
  const [byokKeys, setByokKeys]   = useState<Record<string, string>>({});
  const [lastRunContext, setLastRunContext] = useState<{ input: string; provider: ProviderName; userApiKey?: string; inputContentType?: string } | null>(null);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedProviders, setSelectedProviders] = useState<ProviderName[]>(["openai"]);
  const [comparisonGroupId, setComparisonGroupId] = useState<string | null>(null);
  const [comparisonGroupStatus, setComparisonGroupStatus] = useState<ComparisonGroupStatus | null>(null);
  const [crossModelSummary, setCrossModelSummary] = useState<CrossModelSummary | null>(null);
  const [crossModelSummaryLoading, setCrossModelSummaryLoading] = useState(false);
  const comparisonPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [adminIntegratedProviders, setAdminIntegratedProviders] = useState<string[]>([]);
  const isAdminRef = useRef(isAdmin);
  useEffect(() => { isAdminRef.current = isAdmin; }, [isAdmin]);
  const outputMode: OutputMode = isAdmin ? "system" : "user";
  const [viewOnly, setViewOnly] = useState<boolean>(false);
  const [userLabel, setUserLabel] = useState<string | null>(null);
  const [userCode, setUserCode] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [returningPhases, setReturningPhases] = useState<{ phaseId: string | null; output: string | null }[] | null>(null);
  const [returningChecking, setReturningChecking] = useState(false);
  const [priorSessions, setPriorSessions] = useState<{ id: number; topic: string; prompt: string; date: string }[]>([]);
  const [showPromptRecall, setShowPromptRecall] = useState(false);
  const [originalCode, setOriginalCode] = useState<string | null>(() => {
    try { return localStorage.getItem("resonance_original_code"); } catch { return null; }
  });
  const [remainingUses, setRemainingUses] = useState<number | null>(null);
  const [useCount, setUseCount] = useState<number | null>(null);
  const [maxUses, setMaxUses] = useState<number | null>(null);
  const [systemTotalSessions, setSystemTotalSessions] = useState<number | null>(null);
  const [newRunLoading, setNewRunLoading] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState("");
  const [disableMemory, setDisableMemory] = useState(false);
  const [codeExhaustedMsg, setCodeExhaustedMsg] = useState<string | null>(null);
  const [apiAccessDialogOpen, setApiAccessDialogOpen] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState<boolean>(() => {
    try { return localStorage.getItem("resonance_terms_accepted") === "true"; } catch { return false; }
  });
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [tickerMessages, setTickerMessages] = useState<string[]>([]);
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [resultTab, setResultTab] = useState<ResultTab>("results");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const runStartRef = useRef<number | null>(null);
  const prevCompletedRef = useRef<number>(0);
  const outputSeenRef = useRef<boolean>(false);

  useEffect(() => {
    const loaded: Record<string, string> = {};
    for (const p of PROVIDER_LIST) {
      if (!p.integrated) {
        const k = sessionStorage.getItem(`byok_${p.id}`);
        if (k) loaded[p.id] = k;
      }
    }
    setByokKeys(loaded);
  }, []);

  useEffect(() => {
    if (!accessToken) return;
    (async () => {
      try {
        const res = await fetch("/api/public/token-info", {
          credentials: "include",
        });
        if (res.ok) {
          const data = await res.json();
          if (data.isAdmin) {
            isAdminRef.current = true;
            setIsAdmin(true);
            setViewOnly(false);
            if (Array.isArray(data.adminIntegratedProviders)) {
              setAdminIntegratedProviders(data.adminIntegratedProviders);
            }
          } else {
            isAdminRef.current = false;
            setIsAdmin(false);
            setAdminIntegratedProviders([]);
          }
          const rawLabel = data.inviteLabel || null;
          const rawCode = data.inviteCode || null;
          if (data.isAdmin) {
            setUserLabel(null);
            setUserCode("ADMIN");
          } else {
            setUserLabel(rawLabel === "__ADMIN__" || (rawLabel && /admin/i.test(rawLabel)) ? null : rawLabel);
            setUserCode(rawCode === "__ADMIN__" ? null : rawCode);
          }
          if (data.remainingUses !== undefined && data.remainingUses !== null) setRemainingUses(data.remainingUses);
          if (data.useCount !== undefined && data.useCount !== null) setUseCount(data.useCount);
          if (data.maxUses !== undefined && data.maxUses !== null) setMaxUses(data.maxUses);
        }
      } catch { }
    })();
  }, [accessToken]);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    const fetchSystemStats = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/public/system-stats");
        if (res.ok) {
          const data = await res.json();
          if (data.totalSessions !== undefined) setSystemTotalSessions(data.totalSessions);
        }
      } catch { }
    };
    fetchSystemStats();
    interval = setInterval(fetchSystemStats, 30000);
    const onVisChange = () => {
      if (!document.hidden) {
        fetchSystemStats();
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => {
      if (interval) clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisChange);
    };
  }, []);

  useEffect(() => {
    if (runState === "running") {
      runStartRef.current = Date.now();
      setElapsedSeconds(0);
      timerRef.current = setInterval(() => {
        if (runStartRef.current !== null) {
          setElapsedSeconds(Math.floor((Date.now() - runStartRef.current) / 1000));
        }
      }, 1000);
    } else {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    }
    return () => { if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; } };
  }, [runState]);

  const handleSaveKey = (p: ProviderName, key: string) => {
    sessionStorage.setItem(`byok_${p}`, key);
    setByokKeys(prev => ({ ...prev, [p]: key }));
  };

  const handleClearKey = (p: ProviderName) => {
    sessionStorage.removeItem(`byok_${p}`);
    setByokKeys(prev => { const n = { ...prev }; delete n[p]; return n; });
  };

  const handleToggleProvider = (p: ProviderName) => {
    setSelectedProviders(prev => {
      if (prev.includes(p)) {
        const next = prev.filter(x => x !== p);
        return next.length === 0 ? ["openai"] : next;
      }
      if (prev.length >= 3) return prev;
      return [...prev, p];
    });
  };

  const stopComparisonPolling = () => {
    if (comparisonPollRef.current) { clearInterval(comparisonPollRef.current); comparisonPollRef.current = null; }
  };

  const comparisonPollInFlightRef = useRef(false);
  const startComparisonPolling = (groupId: string, token?: string) => {
    outputSeenRef.current = false;
    const poll = async () => {
      if (comparisonPollInFlightRef.current) return;
      comparisonPollInFlightRef.current = true;
      try {
        const res = await fetch(`/api/public/comparison-group/${groupId}/status`, {
          credentials: "include",
        });
        if (!res.ok) return;
        const data: ComparisonGroupStatus = await res.json();
        setComparisonGroupStatus(data);

        const hasAnyOutput = data.sessions.some(s => s.standardOutput || s.protocolOutput);
        if (hasAnyOutput && !outputSeenRef.current) {
          outputSeenRef.current = true;
          if (!isAdminRef.current) {
            setViewOnly(true);
          }
        }

        if (data.allComplete) {
          setRunState("completed");
          stopComparisonPolling();
        }
      } catch { } finally { comparisonPollInFlightRef.current = false; }
    };
    poll();
    comparisonPollRef.current = setInterval(poll, 1000);
  };

  const handleRunComparison = async () => {
    if (!input.trim() && !imageData) return;
    if (selectedProviders.length < 2) return;

    const clientKeys: Record<string, string> = {};
    for (const p of selectedProviders) {
      if (p !== "openai" && !adminIntegratedProviders.includes(p)) {
        const k = byokKeys[p];
        if (!k) return;
        clientKeys[p] = k;
      }
    }

    setRunState("running"); setStatus(null); setError(null); setResultTab("results"); stopPolling(); stopComparisonPolling();
    setTickerMessages([]); setCrossModelSummary(null); setComparisonGroupStatus(null);
    setActiveSection("execution");
    const effectiveContentType = contentType === "auto" ? undefined : contentType;

    try {
      const res = await fetch("/api/public/run-comparison", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: input.trim(),
          providers: selectedProviders,
          byokKeys: clientKeys,
          ...(effectiveContentType ? { inputContentType: effectiveContentType } : {}),
          ...(imageData ? { imageData } : {}),
          ...(analysisType ? { analysisType: { categoryId: analysisType.categoryId, typeId: analysisType.typeId } } : {}),
          ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
          ...(disableMemory ? { disableMemory: true } : {}),
          deviceInfo: getDeviceInfo(),
        }),
      });

      if (res.status === 401) {
        setAccessToken(null); isAdminRef.current = false; setIsAdmin(false); setAdminIntegratedProviders([]);
        throw new Error("Access token invalid. Please re-enter your invite code.");
      }
      if (res.status === 403) {
        const body = await res.json();
        if (body.viewOnly) {
          if (!isAdminRef.current) {
            setViewOnly(true);
          }
          setRunState("idle"); return;
        }
        throw new Error(body.message || "Forbidden");
      }
      if (!res.ok) throw new Error((await res.json()).message || "Failed");
      const data = await res.json();
      setComparisonGroupId(data.comparisonGroupId);
      startComparisonPolling(data.comparisonGroupId, accessToken ?? undefined);
    } catch (err: any) {
      setRunState("error"); setError(err.message);
    }
  };

  const handleRequestCrossModelSummary = async () => {
    if (!comparisonGroupId) return;
    setCrossModelSummaryLoading(true);
    try {
      const res = await fetch(`/api/public/comparison-group/${comparisonGroupId}/cross-model-summary`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (res.ok) {
        const data = await res.json();
        setCrossModelSummary(data);
      }
    } catch { }
    setCrossModelSummaryLoading(false);
  };

  const stopPolling = () => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
  };
  useEffect(() => () => { stopPolling(); stopComparisonPolling(); }, []);

  const TICKER_MSGS_PROCESSING = [
    "Analysis in progress — reviewing structure",
    "Checking output integrity",
    "Verifying content patterns",
    "Running quality checks",
    "Evaluating response quality",
    "Validating output standards",
  ];

  const refreshTokenInfo = useCallback(async () => {
    if (!accessToken) return;
    try {
      const res = await fetch("/api/public/token-info", { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        if (data.remainingUses !== undefined && data.remainingUses !== null) setRemainingUses(data.remainingUses);
        if (data.useCount !== undefined && data.useCount !== null) setUseCount(data.useCount);
        if (data.maxUses !== undefined && data.maxUses !== null) setMaxUses(data.maxUses);
      }
    } catch { }
  }, [accessToken]);

  const refreshSystemStats = useCallback(async () => {
    try {
      const res = await fetch("/api/public/system-stats");
      if (res.ok) {
        const data = await res.json();
        if (data.totalSessions !== undefined) setSystemTotalSessions(data.totalSessions);
      }
    } catch { }
  }, []);

  const pollInFlightRef = useRef(false);
  const startPolling = (sid: number, token?: string) => {
    prevCompletedRef.current = 0;
    outputSeenRef.current = false;
    const poll = async () => {
      if (pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      try {
        const res = await fetch(`/api/public/status/${sid}`, {
          credentials: "include",
        });
        if (!res.ok) return;
        const data: PublicStatus = await res.json();
        setStatus(data);

        if (data.serverStartedAt) {
          runStartRef.current = data.serverStartedAt;
        }

        const hasOutput = !!(data.standardOutput?.length || data.protocolOutput?.length);
        if (hasOutput && !outputSeenRef.current) {
          outputSeenRef.current = true;
          if (!isAdminRef.current) {
            setViewOnly(true);
          }
        }

        const newCount = data.completedCount ?? 0;
        const prev = prevCompletedRef.current;
        if (newCount > prev) {
          const newMsgs: string[] = [];
          for (let i = prev; i < newCount; i++) {
            newMsgs.push(TICKER_MSGS_PROCESSING[i % TICKER_MSGS_PROCESSING.length]);
          }
          if (newMsgs.length) {
            setTickerMessages(prev => [...newMsgs, ...prev].slice(0, 6));
          }
          prevCompletedRef.current = newCount;
        }

        const isTerminal = data.status === "completed" || data.status === "hardlocked" || data.status === "hardlocked_reviewable" || data.status === "knowledge_gap" || data.status === "cancelled";
        if (isTerminal) {
          if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
          if (data.serverStartedAt && data.serverCompletedAt) {
            setElapsedSeconds(Math.floor((data.serverCompletedAt - data.serverStartedAt) / 1000));
          }
        }

        if (data.status === "completed") {
          setRunState("completed");
          stopPolling();
          refreshTokenInfo();
          refreshSystemStats();
        }
        else if (data.status === "knowledge_gap") { setRunState("knowledge_gap"); stopPolling(); refreshTokenInfo(); refreshSystemStats(); }
        else if (data.status === "hardlocked") { setRunState("hardlocked"); stopPolling(); refreshTokenInfo(); refreshSystemStats(); }
        else if (data.status === "hardlocked_reviewable") { setRunState("hardlocked_reviewable"); stopPolling(); refreshTokenInfo(); refreshSystemStats(); }
        else if (data.status === "cancelled") {
          stopPolling();
          if (!outputSeenRef.current) {
            setViewOnly(false);
          }
          setRunState("idle");
          refreshTokenInfo();
          refreshSystemStats();
        }
      } catch { } finally { pollInFlightRef.current = false; }
    };
    poll();
    pollRef.current = setInterval(poll, 800);
  };

  const handleRun = async () => {
    if (!input.trim() && !imageData) return;
    const pInfo = PROVIDER_LIST.find(p => p.id === provider);
    const isProviderIntegrated = pInfo?.integrated || adminIntegratedProviders.includes(provider);
    const userApiKey = !isProviderIntegrated
      ? (byokKeys[provider] ?? undefined)
      : undefined;
    setRunState("running"); setStatus(null); setError(null); setResultTab("results"); stopPolling();
    setTickerMessages([]);
    setActiveSection("execution");
    const effectiveContentType = contentType === "auto" ? undefined : contentType;
    setLastRunContext({ input: input.trim(), provider, userApiKey, inputContentType: effectiveContentType });
    try {
      const res = await fetch("/api/public/run", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: input.trim(),
          provider,
          ...(userApiKey ? { userApiKey } : {}),
          ...(effectiveContentType ? { inputContentType: effectiveContentType } : {}),
          ...(imageData ? { imageData } : {}),
          ...(analysisType ? { analysisType: { categoryId: analysisType.categoryId, typeId: analysisType.typeId } } : {}),
          ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
          ...(disableMemory ? { disableMemory: true } : {}),
          deviceInfo: getDeviceInfo(),
        }),
      });
      if (res.status === 401) {
        setAccessToken(null);
        isAdminRef.current = false;
        setIsAdmin(false);
        setAdminIntegratedProviders([]);
        throw new Error("Access token invalid. Please re-enter your invite code.");
      }
      if (res.status === 403) {
        const body = await res.json();
        if (body.viewOnly) {
          if (!isAdminRef.current) {
            setViewOnly(true);
          }
          setRunState("idle");
          return;
        }
        throw new Error(body.message || "Forbidden");
      }
      if (!res.ok) throw new Error((await res.json()).message || "Failed");
      const data = await res.json();
      setSessionId(data.sessionId);
      startPolling(data.sessionId, accessToken ?? undefined);
      refreshTokenInfo();
      refreshSystemStats();
    } catch (err: any) {
      setRunState("error"); setError(err.message);
    }
  };

  const handleReset = () => {
    stopPolling(); stopComparisonPolling();
    setRunState("idle"); setStatus(null); setSessionId(null);
    setError(null); setInput(""); setNotifyEmail("");
    setReviewSubmitted(false);
    outputSeenRef.current = false;
    setComparisonGroupId(null); setComparisonGroupStatus(null);
    setCrossModelSummary(null); setCrossModelSummaryLoading(false);
    if (isAdmin) setViewOnly(false);
  };

  const handleNewRun = async () => {
    setNewRunLoading(true);
    try {
      stopPolling();
      stopComparisonPolling();
      setViewOnly(false);
      setRunState("idle");
      setSessionId(null);
      setStatus(null);
      setError(null);
      setInput("");
      setNotifyEmail("");
      setImageData(null);
      setReviewSubmitted(false);
      outputSeenRef.current = false;
      setComparisonGroupId(null);
      setComparisonGroupStatus(null);
      setCrossModelSummary(null);
      setCrossModelSummaryLoading(false);
      setReturningPhases(null);
      setPriorSessions([]);
      setShowPromptRecall(false);
      refreshTokenInfo();
      refreshSystemStats();
    } finally {
      setNewRunLoading(false);
    }
  };

  const handleStop = async () => {
    if (!sessionId || stopping) return;
    setStopping(true);
    const hadOutput = outputSeenRef.current;
    try {
      await fetch(`/api/public/sessions/${sessionId}/stop`, {
        method: "POST",
        credentials: "include",
      });
    } catch { }
    stopPolling();
    // If nothing was displayed at stop time, restore the run quota
    if (!hadOutput) {
      setViewOnly(false);
    }
    setRunState("idle");
    setStopping(false);
    setShowStopConfirm(false);
  };

  const handleCogClick = () => {
    if (runState === "running") {
      setShowStopConfirm(true);
    } else {
      setActiveSection("runtime");
    }
  };

  const handleAcceptTerms = () => {
    try { localStorage.setItem("resonance_terms_accepted", "true"); } catch { }
    setTermsAccepted(true);
  };

  const handleUnlocked = async (token: string, code: string, adminFlag?: boolean, usesRemaining?: number) => {
    setAccessToken(token);
    setUserCode(adminFlag ? "ADMIN" : code);
    setInput("");
    setImageData(null);
    if (!adminFlag) {
      setOriginalCode(code);
      try { localStorage.setItem("resonance_original_code", code); } catch { }
      if (usesRemaining !== undefined) setRemainingUses(usesRemaining);
    }
    if (adminFlag) {
      isAdminRef.current = true;
      setIsAdmin(true);
      setViewOnly(false);
    }
    setReturningChecking(true);
    try {
      const [checkRes, historyRes] = await Promise.all([
        fetch("/api/public/check-results", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
        }),
        fetch("/api/public/session-history", {
          credentials: "include",
        }),
      ]);
      if (checkRes.ok) {
        const data = await checkRes.json();
        if (data.hasResults && data.sessionId) {
          const statusRes = await fetch(`/api/public/status/${data.sessionId}`, {
            credentials: "include",
          });
          if (statusRes.ok) {
            const statusData = await statusRes.json();
            setReturningPhases(statusData.standardOutput ? [{ phaseId: null, output: statusData.standardOutput }] : []);
            setSessionId(data.sessionId);
            setStatus(statusData);
            const mappedState: RunState = statusData.status === "hardlocked" ? "hardlocked"
              : statusData.status === "hardlocked_reviewable" ? "hardlocked_reviewable"
              : statusData.status === "knowledge_gap" ? "knowledge_gap"
              : "completed";
            setRunState(mappedState);
            setViewOnly(true);
          }
        }
      }
      if (historyRes.ok) {
        const historyData = await historyRes.json();
        setPriorSessions(historyData.sessions ?? []);
        setShowPromptRecall(false);
      } else {
        setPriorSessions([]);
        setShowPromptRecall(false);
      }
    } catch { }
    setReturningChecking(false);
  };

  const handleLogout = useCallback(async () => {
    stopPolling();
    stopComparisonPolling();
    try {
      await fetch("/api/public/logout", { method: "POST", credentials: "include" });
    } catch { }
    try { localStorage.removeItem("resonance_original_code"); } catch { }
    setAccessToken(null);
    setOriginalCode(null);
    setRemainingUses(null);
    setUseCount(null);
    setMaxUses(null);
    setUserLabel(null);
    setUserCode(null);
    isAdminRef.current = false;
    setIsAdmin(false);
    setAdminIntegratedProviders([]);
    setViewOnly(false);
    setRunState("idle");
    setSessionId(null);
    setStatus(null);
    setError(null);
    setReturningPhases(null);
    setPriorSessions([]);
    setShowPromptRecall(false);
  }, []);


  const isRunActive = runState === "running" || runState === "completed" || runState === "hardlocked" || runState === "hardlocked_reviewable" || runState === "knowledge_gap";
  const isFinished  = runState === "completed" || runState === "hardlocked" || runState === "hardlocked_reviewable" || runState === "knowledge_gap";
  const completedCount = status?.completedCount ?? 0;
  const mainRoutePhaseCount = status?.routePhaseCount ?? TOTAL_PHASES;

  const etaSecs = useEta(completedCount, elapsedSeconds, mainRoutePhaseCount, runState);

  const smoothProgress = useMemo(() => {
    if (mainRoutePhaseCount <= 0) return 0;
    if (runState !== "running") return completedCount / mainRoutePhaseCount;
    return Math.min((completedCount + 0.5) / mainRoutePhaseCount, 1);
  }, [completedCount, mainRoutePhaseCount, runState]);

  const [execEngineSize, setExecEngineSize] = useState(() => {
    const w = typeof window !== "undefined" ? window.innerWidth : 1024;
    const h = typeof window !== "undefined" ? window.innerHeight : 800;
    if (w < 480 || h < 500) return 200;
    if (w < 640) return Math.min(w - 48, 280);
    if (w < 1024) return 340;
    return 400;
  });

  useEffect(() => {
    function handleResize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      let size = 400;
      if (w < 480 || h < 500) size = 200;
      else if (w < 640) size = Math.min(w - 48, 280);
      else if (w < 1024) size = 340;
      setExecEngineSize(size);
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const enginePhaseTimeline = useMemo(() => {
    if (status?.phaseTimeline && Array.isArray(status.phaseTimeline) && status.phaseTimeline.length > 0) {
      return status.phaseTimeline.map((p: PhaseTimelineEntry) => ({
        phaseNumber: typeof p.phaseNumber === "number" ? p.phaseNumber : (parseInt(String(p.phaseNumber), 10) || 0),
        state: p.state as "complete" | "processing" | "pending" | "hardlock" | "retry" | "skipped",
        retries: p.retries ?? 0,
      }));
    }
    const engineTotal = mainRoutePhaseCount > 0 ? mainRoutePhaseCount : TOTAL_PHASES;
    return Array.from({ length: engineTotal }, (_, i) => {
      const num = i + 1;
      let state: "complete" | "processing" | "pending" | "hardlock" = "pending";
      if (num <= completedCount) state = "complete";
      else if (runState === "running" && num === completedCount + 1) state = "processing";
      else if (runState === "hardlocked" && num === completedCount + 1) state = "hardlock";
      return { phaseNumber: num, state, retries: 0 };
    });
  }, [completedCount, runState, status?.phaseTimeline, mainRoutePhaseCount]);

  const inlineEngineRef = useRef<HTMLDivElement>(null);
  const [engineOutOfView, setEngineOutOfView] = useState(false);

  useEffect(() => {
    const el = inlineEngineRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setEngineOutOfView(!entry.isIntersecting),
      { threshold: 0.15 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isRunActive, runState, activeSection]);

  const showFloatingClock = runState === "running" && engineOutOfView && activeSection === "execution";

  const scrollToInlineEngine = useCallback(() => {
    inlineEngineRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  const fmtTimeThumb = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  return (
    <SidebarProvider style={{ "--sidebar-width": "13rem" } as CSSProperties}>
      <div className="flex h-screen min-h-screen h-screen-safe w-full relative">
        <AnimatedBackground />
        <PublicSidebar activeSection={activeSection} onSelect={setActiveSection} onCogClick={handleCogClick} onApiAccessClick={() => setApiAccessDialogOpen(true)} isAuthenticated={!!accessToken} onLogout={handleLogout} />

        <SidebarInset className="flex flex-col flex-1 min-h-0 overflow-hidden relative z-10">
          <header className="grid grid-cols-[1fr_auto_1fr] items-center px-4 py-2.5 shrink-0 backdrop-blur-sm"
            style={{ background: "rgba(8,11,16,0.92)", borderBottom: "1px solid rgba(0,229,255,0.08)" }}>
            <div className="flex items-center gap-3 min-w-0">
              <SidebarTrigger style={{ color: "rgba(0,229,255,0.3)" }} className="shrink-0 hover:text-[#00e5ff]/50 transition-colors duration-200" data-testid="button-sidebar-toggle" />
              <div className="h-4 w-px shrink-0" style={{ background: "rgba(0,229,255,0.10)" }} />
              <span className="font-orbitron text-[11px] uppercase tracking-[0.2em] hidden sm:block truncate" style={{ color: "rgba(0,229,255,0.7)" }}>
                {NAV_ITEMS.find(n => n.key === activeSection)?.label ?? "Overview"}
              </span>
            </div>
            <div className="hidden md:flex items-center justify-center px-4">
              <span className="font-orbitron text-[12px] tracking-[0.22em] uppercase whitespace-nowrap" style={{ color: "rgba(0,229,255,0.55)" }}>
                RESONANCE
              </span>
            </div>
            <div className="hidden md:block" aria-hidden="true" />
            <div className="flex items-center gap-3 justify-end min-w-0 col-start-3">
              {useCount !== null && maxUses !== null && !isAdmin && (
                <span data-testid="header-session-fraction"
                  className="hidden sm:inline-block font-mono text-[10px] tracking-wider px-2 py-0.5 rounded-sm truncate"
                  style={{ background: "rgba(0,229,255,0.06)", color: "rgba(0,229,255,0.6)", border: "1px solid rgba(0,229,255,0.10)" }}>
                  SESSION {useCount}/{maxUses}
                </span>
              )}
              {systemTotalSessions !== null && (
                <span data-testid="header-system-total"
                  className="hidden md:inline-block font-mono text-[10px] tracking-wider px-2 py-0.5 rounded-sm truncate"
                  style={{ background: "rgba(0,229,255,0.04)", color: "rgba(0,229,255,0.45)", border: "1px solid rgba(0,229,255,0.08)" }}>
                  {systemTotalSessions.toLocaleString()} RUNS
                </span>
              )}
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="w-1.5 h-1.5 rounded-full animate-pulse"
                  style={{ background: "#00e5ff", boxShadow: "0 0 5px rgba(0,229,255,0.7)" }} />
                <span className="font-mono text-[10px] tracking-wider uppercase" style={{ color: "rgba(0,229,255,0.5)" }}>SYS OK</span>
              </div>
            </div>
          </header>

          {/* Content + right panel */}
          <div className="flex flex-1 min-h-0 overflow-hidden">
            <main className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 space-y-3 sm:space-y-5">

              {/* EXECUTION */}
              {activeSection === "execution" && (
                <>
                  {returningChecking && (
                    <div className="flex items-center gap-3 py-12 justify-center text-white/55">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span className="text-sm font-mono">Checking for previous results…</span>
                    </div>
                  )}

                  {!returningChecking && returningPhases !== null && (
                    <div data-testid="view-results-readonly" className="space-y-4">
                      <div data-testid="banner-returning-user" className="flex items-center gap-3 px-4 py-3 rounded-xl glass-panel"
                        style={{ border: "1px solid rgba(0,229,255,0.20)", background: "rgba(0,229,255,0.04)" }}>
                        <CheckCheck className="w-4 h-4 shrink-0" style={{ color: "#00e5ff" }} />
                        <div className="flex-1 min-w-0">
                          <span className="text-xs font-mono text-white/75">You're viewing your previous analysis. Your results are permanent.</span>
                        </div>
                        <Button
                          onClick={handleNewRun}
                          variant="outline"
                          size="sm"
                          data-testid="button-new-run-returning"
                          disabled={newRunLoading}
                          className="shrink-0 border-[#00e5ff]/20 text-[#00e5ff]/80 hover:text-[#00e5ff] hover:border-[#00e5ff]/40 font-mono text-xs"
                        >
                          {newRunLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3 mr-1.5" />}
                          {newRunLoading ? "Preparing…" : "New Run"}
                        </Button>
                      </div>
                      {useCount !== null && maxUses !== null && !isAdmin && (
                        <div className="text-[11px] font-mono text-white/40 text-center" data-testid="text-returning-session-fraction">
                          Session {useCount}/{maxUses} on your invite code
                        </div>
                      )}
                    </div>
                  )}

                  {!returningChecking && returningPhases === null && (runState === "idle" || runState === "error") && (
                    <>

                      <ProviderPanel
                        selectedProvider={provider}
                        onSelectProvider={setProvider}
                        byokKeys={byokKeys}
                        onSaveKey={handleSaveKey}
                        onClearKey={handleClearKey}
                        multiSelectMode={multiSelectMode}
                        selectedProviders={selectedProviders}
                        onToggleProvider={handleToggleProvider}
                        onSetMultiSelectMode={setMultiSelectMode}
                        adminIntegratedProviders={adminIntegratedProviders}
                      />
                      {priorSessions.length > 0 && priorSessions.some(s => s.prompt) && (
                        <div className="space-y-1.5">
                          {priorSessions.some(s => s.prompt) && <div data-testid="prompt-recall-selector" className="relative">
                            <button
                              data-testid="toggle-prompt-recall"
                              onClick={() => {
                                setShowPromptRecall(prev => !prev);
                              }}
                              className="flex items-center gap-2 w-full px-3 py-2.5 rounded-lg text-left transition-colors"
                              style={{
                                background: "rgba(255,255,255,0.02)",
                                border: "1px solid rgba(255,255,255,0.06)",
                              }}
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(255,255,255,0.50)" }} />
                              <span className="text-[12px] font-mono flex-1" style={{ color: "rgba(255,255,255,0.55)" }}>
                                Recall a previous prompt
                              </span>
                              <ChevronDown className="w-3 h-3 transition-transform" style={{ color: "rgba(255,255,255,0.55)", transform: showPromptRecall ? "rotate(180deg)" : "none" }} />
                            </button>
                            {showPromptRecall && (
                              <div className="absolute z-30 left-0 right-0 mt-1 rounded-lg overflow-hidden"
                                style={{ background: "rgba(10,12,20,0.97)", border: "1px solid rgba(168,130,255,0.15)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}>
                                <div className="px-3 py-2 border-b flex items-center gap-2" style={{ borderColor: "rgba(255,255,255,0.06)", background: "rgba(168,130,255,0.03)" }}>
                                  <FileText className="w-3 h-3" style={{ color: "rgba(168,130,255,0.6)" }} />
                                  <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: "rgba(168,130,255,0.6)" }}>Previous Prompts</span>
                                </div>
                                <div className="max-h-[280px] overflow-y-auto">
                                  {priorSessions.filter(s => s.prompt).map((s) => (
                                    <button
                                      key={s.id}
                                      data-testid={`recall-prompt-${s.id}`}
                                      onClick={() => { setInput(s.prompt); setImageData(null); setShowPromptRecall(false); }}
                                      className="flex items-start gap-3 w-full px-3 py-2.5 text-left transition-all hover:bg-white/[0.04] border-b"
                                      style={{ borderColor: "rgba(255,255,255,0.04)" }}
                                    >
                                      <div className="w-1.5 h-1.5 rounded-full shrink-0 mt-1.5" style={{ background: "#a882ff" }} />
                                      <div className="flex-1 min-w-0">
                                        <div className="text-[12px] font-mono text-white/75 line-clamp-2">{s.prompt}</div>
                                        <div className="flex items-center gap-2 mt-0.5">
                                          <span className="text-[10px] font-mono text-white/50">{new Date(s.date).toLocaleDateString()}</span>
                                          <span className="text-[10px] font-mono" style={{ color: "rgba(168,130,255,0.45)" }}>#{s.id}</span>
                                        </div>
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>}
                        </div>
                      )}
                      <CommandInput input={input} setInput={setInput} onRun={multiSelectMode && selectedProviders.length >= 2 ? handleRunComparison : handleRun} runState={runState} selectedProvider={provider} contentType={contentType} setContentType={setContentType} imageData={imageData} setImageData={setImageData} viewOnly={viewOnly} isAdmin={isAdmin} analysisType={analysisType} setAnalysisType={setAnalysisType} notifyEmail={notifyEmail} setNotifyEmail={setNotifyEmail} disableMemory={disableMemory} setDisableMemory={setDisableMemory} />
                      {viewOnly && !isAdmin && runState === "idle" && (
                        <div data-testid="view-only-new-run" className="glass-panel rounded-xl p-4 space-y-3" style={{ borderColor: "rgba(0,229,255,0.15)" }}>
                          <div className="flex items-center gap-2">
                            <RefreshCw className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.88)" }} />
                            <span className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.5)" }}>
                              Your previous run is complete. {originalCode && useCount !== null && maxUses !== null
                                ? `Session ${useCount}/${maxUses}.`
                                : ""}
                            </span>
                          </div>
                          <Button
                            onClick={handleNewRun}
                            variant="outline"
                            data-testid="button-new-run-viewonly"
                            disabled={newRunLoading}
                            className="w-full border-white/10 text-white/55 hover:text-white/75 font-mono text-xs"
                          >
                            {newRunLoading ? "Preparing new run…" : "Start New Run"}
                          </Button>
                        </div>
                      )}
                    </>
                  )}

                  {runState === "error" && (
                    <div className="glass-panel rounded-xl p-4 flex items-start gap-3 border-yellow-500/15">
                      <AlertCircle className="w-5 h-5 text-yellow-500 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-sm font-bold text-yellow-400/80 mb-1">Connection Error</div>
                        <div className="text-xs text-white/55 font-mono">{error}</div>
                      </div>
                      <Button onClick={handleReset} variant="outline" size="sm" className="ml-auto shrink-0 text-xs border-white/10">Reset</Button>
                    </div>
                  )}

                  {isRunActive && (
                    <>
                      {/* ── Engine Chamber — visible only during/after execution ── */}
                      {(runState === "running" || isFinished) && (
                        <div ref={inlineEngineRef} className="flex flex-col items-center animate-fade-up" data-testid="panel-circular-engine"
                          style={{ background: "radial-gradient(ellipse at 50% 60%, rgba(0,229,255,0.04) 0%, transparent 65%)", marginBottom: 0 }}>
                          <CircularProtocolEngine
                            phaseTimeline={enginePhaseTimeline}
                            runState={runState}
                            completedCount={completedCount}
                            size={execEngineSize}
                          />
                          {runState === "running" && (
                            <InsightFeed
                              phaseTimeline={status?.phaseTimeline ?? enginePhaseTimeline}
                              completedCount={completedCount}
                              runState={runState}
                              totalPhases={status?.routePhaseCount ?? TOTAL_PHASES}
                              executionTrace={status?.executionTrace}
                              integrityScore={status?.integrityScore}
                              totalRetries={status?.totalRetries}
                            />
                          )}
                        </div>
                      )}

                      {/* ── Engine Telemetry Strip — visible during/after execution ── */}
                      {(runState === "running" || isFinished) && (
                        <div className="rounded-lg overflow-hidden" style={{ border: "1px solid rgba(0,229,255,0.12)" }}>
                          <EngineTelemetryStrip
                            runState={runState}
                            completedCount={completedCount}
                            totalPhases={status?.routePhaseCount ?? TOTAL_PHASES}
                            elapsedSeconds={elapsedSeconds}
                            provider={provider}
                            stopping={stopping}
                            onStop={() => setShowStopConfirm(true)}
                            sessionId={sessionId}
                            etaSecs={etaSecs}
                          />
                          {runState === "running" && (
                            <div className="h-0.5 overflow-hidden" style={{ background: "rgba(0,229,255,0.06)" }}>
                              <div className="h-full transition-all duration-700"
                                data-testid="progress-bar"
                                style={{
                                  width: `${smoothProgress * 100}%`,
                                  background: "linear-gradient(90deg, rgba(0,229,255,0.88) 0%, #00e5ff 100%)",
                                }} />
                            </div>
                          )}
                        </div>
                      )}

                      {runState === "hardlocked" && (
                        <HardlockPanel hardlockReason={status?.hardlockReason ?? null} isAdmin={isAdmin} />
                      )}

                      {/* ── Result Tabs — visible when run is active or finished ── */}
                      {isRunActive && (() => {
                        const hasDiffContent = runState === "completed" && !!status?.standardOutput && !!status?.protocolOutput;
                        const hasCertContent = isAdmin && isFinished;
                        const tabs: { key: ResultTab; label: string }[] = [
                          { key: "results", label: "Results" },
                          ...(hasDiffContent ? [{ key: "analysis" as ResultTab, label: "Analysis" }] : []),
                          ...(hasCertContent ? [{ key: "certification" as ResultTab, label: "Certification" }] : []),
                          { key: "actions", label: "Actions" },
                        ];

                        const progressColor = (progress: number, active: boolean) => {
                          const p = Math.max(0, Math.min(1, progress));
                          if (p < 0.01) {
                            return {
                              bg: active ? "rgba(120,120,120,0.12)" : "transparent",
                              color: active ? "rgba(180,180,180,0.85)" : "rgba(255,255,255,0.35)",
                              border: active ? "rgba(120,120,120,0.25)" : "transparent",
                              glow: "none",
                            };
                          }
                          if (p < 0.35) {
                            const t = p / 0.35;
                            const r = Math.round(180 + t * 65);
                            const g = Math.round(140 + t * 40);
                            const b = Math.round(60 + t * 10);
                            return {
                              bg: active ? `rgba(${r},${g},${b},0.12)` : `rgba(${r},${g},${b},0.04)`,
                              color: active ? `rgba(${r},${g},${b},0.95)` : `rgba(${r},${g},${b},0.55)`,
                              border: active ? `rgba(${r},${g},${b},0.30)` : `rgba(${r},${g},${b},0.10)`,
                              glow: active ? `0 0 8px rgba(${r},${g},${b},0.15)` : "none",
                            };
                          }
                          if (p < 0.7) {
                            const t = (p - 0.35) / 0.35;
                            const r = Math.round(245 - t * 200);
                            const g = Math.round(180 + t * 49);
                            const b = Math.round(70 + t * 185);
                            return {
                              bg: active ? `rgba(${r},${g},${b},0.12)` : `rgba(${r},${g},${b},0.04)`,
                              color: active ? `rgba(${r},${g},${b},0.95)` : `rgba(${r},${g},${b},0.55)`,
                              border: active ? `rgba(${r},${g},${b},0.30)` : `rgba(${r},${g},${b},0.10)`,
                              glow: active ? `0 0 10px rgba(${r},${g},${b},0.18)` : "none",
                            };
                          }
                          const t = (p - 0.7) / 0.3;
                          const r = Math.round(45 - t * 45);
                          const g = Math.round(229);
                          const b = Math.round(255);
                          const intensity = 0.8 + t * 0.2;
                          return {
                            bg: active ? `rgba(${r},${g},${b},${(0.10 + t * 0.05).toFixed(2)})` : `rgba(${r},${g},${b},0.04)`,
                            color: active ? `rgba(${r},${g},${b},${intensity.toFixed(2)})` : `rgba(${r},${g},${b},0.55)`,
                            border: active ? `rgba(${r},${g},${b},${(0.25 + t * 0.15).toFixed(2)})` : `rgba(${r},${g},${b},0.10)`,
                            glow: active ? `0 0 12px rgba(${r},${g},${b},${(0.15 + t * 0.12).toFixed(2)})` : "none",
                          };
                        };

                        const isDone = isFinished && smoothProgress >= 1;

                        return (
                          <div
                            className="flex items-stretch overflow-x-auto scrollbar-hide rounded-xl"
                            style={{ background: "rgba(0,0,0,0.35)", border: `1px solid ${isDone ? "rgba(0,229,255,0.20)" : "rgba(0,229,255,0.10)"}` }}
                            data-testid="result-tabs"
                          >
                            {tabs.map((tab, idx) => {
                              const isActiveTab = resultTab === tab.key;
                              const isDisabled = runState === "running" && tab.key !== "results";
                              const tabDone = isFinished && tab.key !== "actions";
                              const colors = progressColor(smoothProgress, isActiveTab);
                              return (
                                <button
                                  key={tab.key}
                                  data-testid={`tab-${tab.key}`}
                                  onClick={() => !isDisabled && setResultTab(tab.key)}
                                  disabled={isDisabled}
                                  className={`flex-1 min-w-0 px-3 sm:px-6 py-2.5 sm:py-3 text-[13px] sm:text-sm font-mono font-semibold tracking-wider uppercase ${isDisabled ? "cursor-not-allowed opacity-30" : "cursor-pointer"}`}
                                  style={{
                                    background: isActiveTab ? colors.bg : "transparent",
                                    color: isActiveTab ? colors.color : "rgba(255,255,255,0.45)",
                                    borderBottom: isActiveTab ? `3px solid ${colors.color}` : "3px solid transparent",
                                    borderRight: idx < tabs.length - 1 ? "1px solid rgba(255,255,255,0.06)" : "none",
                                    boxShadow: isActiveTab ? colors.glow : "none",
                                    transition: "background 0.4s ease, color 0.4s ease, border-color 0.4s ease, box-shadow 0.4s ease",
                                  }}
                                >
                                  {tabDone && <span style={{ marginRight: 6, fontSize: 12, opacity: isActiveTab ? 1 : 0.6 }}>✓</span>}
                                  {tab.label}
                                </button>
                              );
                            })}
                          </div>
                        );
                      })()}

                      {/* ── Output Chamber (with floating cog thumbnail) ── */}
                      <div className="relative">
                      {isRunActive && (
                        <button
                          onClick={scrollToInlineEngine}
                          data-testid="button-tab-cog-thumb"
                          className="absolute top-2 right-2 z-10 cursor-pointer group"
                          title="Click to scroll to engine"
                          style={{ pointerEvents: "auto" }}
                        >
                          <div
                            className="rounded-xl overflow-hidden flex flex-col items-center"
                            style={{
                              background: "rgba(8,11,16,0.82)",
                              backdropFilter: "blur(14px)",
                              WebkitBackdropFilter: "blur(14px)",
                              border: "1px solid rgba(0,229,255,0.18)",
                              boxShadow: "0 3px 18px rgba(0,0,0,0.50), 0 0 10px rgba(0,229,255,0.07)",
                              padding: "6px 6px 4px",
                            }}
                          >
                            <div style={{ width: 72, height: 72, pointerEvents: "none" }}>
                              <CircularProtocolEngine
                                phaseTimeline={enginePhaseTimeline}
                                runState={runState}
                                completedCount={completedCount}
                                size={72}
                              />
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5 px-1">
                              <span className="text-[9px] font-mono font-bold tracking-wider" style={{ color: "rgba(0,229,255,0.85)" }}>
                                P{status?.currentPhaseIndex != null ? status.currentPhaseIndex + 1 : completedCount}/{status?.routePhaseCount ?? TOTAL_PHASES}
                              </span>
                              <span className="text-[9px] font-mono" style={{ color: "rgba(0,229,255,0.45)" }}>|</span>
                              <span className="text-[9px] font-mono tabular-nums" style={{ color: "rgba(0,229,255,0.72)" }}>
                                {elapsedSeconds > 0 ? fmtTimeThumb(elapsedSeconds) : "--:--"}
                              </span>
                            </div>
                            {etaSecs != null && etaSecs > 5 && (
                              <span className="text-[8px] font-mono tabular-nums mt-0.5" data-testid="text-thumb-eta" style={{ color: "rgba(0,229,255,0.55)" }}>
                                ~{fmtTimeThumb(Math.round(etaSecs))} left
                              </span>
                            )}
                          </div>
                        </button>
                      )}
                      {comparisonGroupId && comparisonGroupStatus ? (
                        <MultiModelComparisonView
                          groupStatus={comparisonGroupStatus}
                          elapsedSeconds={elapsedSeconds}
                          crossModelSummary={crossModelSummary}
                          onRequestSummary={handleRequestCrossModelSummary}
                          summaryLoading={crossModelSummaryLoading}
                        />
                      ) : outputMode === "system" || runState === "running" ? (
                        <div className="flex flex-col gap-4">
                          {(resultTab === "results" || runState === "running") && (
                            <TraceStream
                              runState={runState}
                              completedCount={completedCount}
                              phaseTimeline={[]}
                              tickerMessages={tickerMessages}
                              hardlockReason={status?.hardlockReason ?? null}
                              sessionId={sessionId}
                            />
                          )}
                          <ComparisonPanels status={status} runState={runState} elapsedSeconds={elapsedSeconds} sessionId={sessionId} isAdmin={isAdmin} activeTab={isFinished ? resultTab : undefined} etaSecs={etaSecs} />
                        </div>
                      ) : (
                        <ComparisonPanels status={status} runState={runState} elapsedSeconds={elapsedSeconds} sessionId={sessionId} isAdmin={isAdmin} activeTab={isFinished ? resultTab : undefined} etaSecs={etaSecs} />
                      )}
                      </div>


                      {/* ── System Mode: Phase Timeline + Execution Proof ── */}
                      {resultTab === "certification" && isFinished && outputMode === "system" && status?.phaseTimeline && (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                            <PhaseExecutionTimeline phases={status.phaseTimeline} />
                            {status.proof && (
                              <ExecutionProofPanel proof={status.proof} integrityScore={status.integrityScore} />
                            )}
                          </div>
                          {status.executionTrace && status.executionTrace.length > 0 && (
                            <ExecutionTracePanel signals={status.executionTrace} />
                          )}
                        </div>
                      )}

                      {/* ── System Mode: Raw Phase Outputs ── */}
                      {resultTab === "certification" && isFinished && outputMode === "system" && sessionId && (
                        <RawPhaseOutputs sessionId={sessionId} accessToken={accessToken} />
                      )}

                      {/* ── System Mode Artifacts — full output bundle ── */}
                      {resultTab === "certification" && isFinished && outputMode === "system" && sessionId && (
                        <SystemModeArtifacts sessionId={sessionId} accessToken={accessToken} />
                      )}

                      {isFinished && !reviewSubmitted && !isAdmin && (
                        <ReviewGate
                          sessionId={sessionId}
                          accessToken={accessToken}
                          onSubmitted={() => setReviewSubmitted(true)}
                        />
                      )}

                      {isFinished && reviewSubmitted && (
                        <div className="glass-panel rounded-xl p-4 flex items-center gap-3" style={{ borderColor: "rgba(0,229,255,0.20)" }}>
                          <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: "rgba(0,229,255,0.70)" }} />
                          <span className="text-xs font-mono text-white/55">Review submitted. Thank you for your response.</span>
                        </div>
                      )}

                      {isFinished && (reviewSubmitted || isAdmin) && (
                        <Button
                          onClick={isAdmin ? handleReset : handleNewRun}
                          variant="outline"
                          data-testid="button-run-again"
                          disabled={newRunLoading}
                          className="w-full border-white/10 text-white/55 hover:text-white/75 font-mono text-xs"
                        >
                          {newRunLoading ? "Preparing new run…" : "Start New Run"}
                        </Button>
                      )}
                    </>
                  )}
                </>
              )}

              {/* RUNTIME */}
              {activeSection === "runtime" && (
                <RuntimeOverviewSection onGoToExecution={() => setActiveSection("execution")} />
              )}


            </main>
          </div>
        </SidebarInset>
      </div>


      {!termsAccepted && <TermsModal onAccept={handleAcceptTerms} />}
      {termsAccepted && !accessToken && <InviteGate onUnlocked={(token, code, admin, uses) => { setCodeExhaustedMsg(null); handleUnlocked(token, code, admin, uses); }} initialError={codeExhaustedMsg} />}

      <Dialog open={showStopConfirm} onOpenChange={setShowStopConfirm}>
        <DialogContent className="bg-black/95 border-white/10 text-white max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-white/90">Stop Analysis Run?</DialogTitle>
            <DialogDescription className="text-xs text-white/60 leading-relaxed">
              Stopping will cancel the current execution. You will be returned to the home screen. Progress cannot be recovered.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="outline"
              size="sm"
              className="border-white/10 text-white/55 hover:text-white/70 font-mono text-xs"
              onClick={() => setShowStopConfirm(false)}
              data-testid="button-cancel-stop"
            >
              Continue Running
            </Button>
            <Button
              size="sm"
              variant="destructive"
              className="font-mono text-xs"
              onClick={handleStop}
              disabled={stopping}
              data-testid="button-confirm-stop"
            >
              {stopping ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Stopping...</> : <><Square className="w-3.5 h-3.5 mr-1.5" />Stop & Go Home</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ApiAccessRequestDialog open={apiAccessDialogOpen} onOpenChange={setApiAccessDialogOpen} />

      {showFloatingClock && (
        <button
          onClick={scrollToInlineEngine}
          data-testid="button-floating-engine-thumb"
          className="fixed z-50 cursor-pointer group"
          style={{
            bottom: "clamp(80px, 12vh, 120px)",
            right: "16px",
            width: "fit-content",
            transition: "opacity 0.3s ease, transform 0.3s ease",
            animation: "thumbFadeIn 0.35s ease forwards",
          }}
          aria-label="Scroll to phase clock engine"
          title="Click to scroll to engine"
        >
          <div
            className="rounded-2xl overflow-hidden flex flex-col items-center"
            style={{
              background: "rgba(8,11,16,0.82)",
              backdropFilter: "blur(16px)",
              WebkitBackdropFilter: "blur(16px)",
              border: "1px solid rgba(0,229,255,0.18)",
              boxShadow: "0 4px 24px rgba(0,0,0,0.55), 0 0 12px rgba(0,229,255,0.08)",
              padding: "8px 8px 6px",
            }}
          >
            <div style={{ width: execEngineSize >= 340 ? 110 : 96, height: execEngineSize >= 340 ? 110 : 96, pointerEvents: "none" }}>
              <CircularProtocolEngine
                phaseTimeline={enginePhaseTimeline}
                runState={runState}
                completedCount={completedCount}
                size={execEngineSize >= 340 ? 110 : 96}
              />
            </div>
            <div className="flex items-center gap-2 mt-1 px-1">
              <span className="text-[10px] font-mono font-bold tracking-wider" data-testid="text-thumb-phase" style={{ color: "rgba(0,229,255,0.90)" }}>
                P{status?.currentPhaseIndex != null ? status.currentPhaseIndex + 1 : completedCount}/{mainRoutePhaseCount}
              </span>
              <span className="text-[10px] font-mono" style={{ color: "rgba(0,229,255,0.55)" }}>|</span>
              <span className="text-[10px] font-mono tabular-nums" style={{ color: "rgba(0,229,255,0.80)" }}>
                {elapsedSeconds > 0 ? fmtTimeThumb(elapsedSeconds) : "--:--"}
              </span>
            </div>
            {etaSecs != null && etaSecs > 5 && (
              <span className="text-[9px] font-mono tabular-nums mt-0.5" data-testid="text-floating-thumb-eta" style={{ color: "rgba(0,229,255,0.60)" }}>
                ~{fmtTimeThumb(Math.round(etaSecs))} left
              </span>
            )}
          </div>
        </button>
      )}
    </SidebarProvider>
  );
}
