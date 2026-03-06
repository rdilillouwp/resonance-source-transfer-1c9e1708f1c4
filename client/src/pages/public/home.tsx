import { useState, useEffect, useRef, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent,
  SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton,
  SidebarMenuItem, SidebarProvider, SidebarTrigger,
} from "@/components/ui/sidebar";
import {
  Loader2, CheckCircle2, Lock, AlertCircle, Cog, Zap, RefreshCw,
  BarChart3, Shield, FileText, X, Activity, Play, ScrollText, Terminal,
  ChevronRight,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────

const TOTAL_PHASES = 21;

const PROVIDERS = [
  { value: "openai", label: "OpenAI GPT" },
  { value: "anthropic", label: "Claude (Anthropic)" },
  { value: "gemini", label: "Gemini (Google)" },
];

const BENCHMARK_PROVIDER_LABELS: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Claude",
  gemini: "Gemini",
};

type RunState = "idle" | "running" | "completed" | "hardlocked" | "error";
type StageState = "pending" | "processing" | "complete" | "retry" | "hardlock";
type Section = "runtime" | "execution" | "benchmarks" | "proof" | "audit";

interface TimelineStage { name: string; state: StageState }

interface ProofData {
  runId: string; protocolVersion: string; provider: string;
  retriesApplied: number; hardlocks: number; integrityScore: number;
  inputHash: string; executionHash: string; validationResult: "CERTIFIED" | "BLOCKED";
}

interface PublicStatus {
  status: "running" | "completed" | "hardlocked";
  currentPhase: number; totalPhases: number; completedPhases: number[];
  completedCount: number; totalRetries: number; hasRetried: boolean;
  timeline: TimelineStage[];
  standardOutput: string | null; standardLoading: boolean; protocolOutput: string | null;
  integrityScore: number; proof: ProofData | null;
}

interface BenchmarkResult {
  provider: string; status: "pending" | "running" | "completed" | "hardlocked";
  retries: number; hardlocks: number; integrityScore: number;
  validation: "PASS" | "FAIL" | "RUNNING" | "PENDING"; completedCount?: number;
}

// ── Animated Background ───────────────────────────────────────────────────────

function AnimatedBackground() {
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
      <div className="absolute inset-0 neural-grid opacity-100" />
      <div className="absolute top-[-5%] left-[15%] w-[600px] h-[500px] ambient-glow-blue" />
      <div className="absolute bottom-[10%] right-[10%] w-[500px] h-[400px] ambient-glow-violet" />
      <div className="absolute top-[50%] left-[60%] w-[400px] h-[300px] ambient-glow-cyan" />
    </div>
  );
}

// ── CircularGauge ─────────────────────────────────────────────────────────────

function CircularGauge({ score, label, size = 108 }: { score: number | null; label: string; size?: number }) {
  const r = 40;
  const circ = 2 * Math.PI * r;
  const safeScore = score ?? 0;
  const offset = score === null ? circ : circ * (1 - safeScore / 100);
  const color = score === null ? "rgba(255,255,255,0.1)"
    : safeScore === 100 ? "#4ade80"
    : safeScore >= 80 ? "#fbbf24"
    : safeScore > 0 ? "#f97316"
    : "#ef4444";
  const displayText = score === null ? "—" : `${safeScore}%`;

  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 100 100" className="absolute inset-0">
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="7" />
        <circle
          cx="50" cy="50" r={r} fill="none"
          stroke={color} strokeWidth="7"
          strokeDasharray={circ} strokeDashoffset={offset}
          strokeLinecap="round" transform="rotate(-90 50 50)"
          className="gauge-circle"
        />
      </svg>
      <div className="relative text-center select-none">
        <div className="font-bold font-mono leading-none" style={{ fontSize: size < 90 ? 14 : 18, color }}>
          {displayText}
        </div>
        <div className="text-[8px] font-mono uppercase tracking-widest text-white/30 mt-0.5">
          {label}
        </div>
      </div>
    </div>
  );
}

// ── Pipeline Timeline ─────────────────────────────────────────────────────────

const PIPELINE_STAGES = ["Input", "Runtime", "AI", "Validation", "Integrity", "Release"];

function nodeClass(state: StageState): string {
  switch (state) {
    case "complete":    return "border-green-500/60 bg-green-950/50 node-complete";
    case "processing":  return "border-primary/60 bg-primary/20 node-active";
    case "retry":       return "border-yellow-500/60 bg-yellow-950/50 node-retry";
    case "hardlock":    return "border-destructive/60 bg-red-950/50 node-hardlock";
    default:            return "border-white/8 bg-white/[0.02]";
  }
}
function nodeTextClass(state: StageState): string {
  switch (state) {
    case "complete":   return "text-green-400/80";
    case "processing": return "text-primary";
    case "retry":      return "text-yellow-400/80";
    case "hardlock":   return "text-destructive";
    default:           return "text-white/20";
  }
}
function connectorClass(state: StageState): string {
  switch (state) {
    case "complete":   return "bg-green-500/30 connector-active";
    case "processing": return "bg-primary/30 connector-processing";
    case "hardlock":   return "bg-destructive/30";
    default:           return "bg-white/5";
  }
}

function NodeIcon({ state }: { state: StageState }) {
  const cls = "w-3.5 h-3.5";
  switch (state) {
    case "complete":   return <CheckCircle2 className={`${cls} text-green-400`} />;
    case "processing": return <Loader2 className={`${cls} text-primary animate-spin`} />;
    case "retry":      return <RefreshCw className={`${cls} text-yellow-400 animate-spin`} />;
    case "hardlock":   return <Lock className={`${cls} text-destructive`} />;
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
              <div className={`w-9 h-9 rounded-full border-2 flex items-center justify-center transition-all duration-500 ${nodeClass(stage.state)}`}
                data-testid={`pipeline-node-${idx + 1}`}>
                <NodeIcon state={stage.state} />
              </div>
              <span className={`text-[9px] font-mono uppercase tracking-wider transition-colors duration-300 ${nodeTextClass(stage.state)}`}>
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

// ── Right Telemetry Panel ────────────────────────────────────────────────────

interface TelemetryProps {
  runState: RunState;
  status: PublicStatus | null;
  provider: string;
  benchmarkResults: BenchmarkResult[];
  benchmarkDone: boolean;
  isBenchmarkMode: boolean;
}

function RightTelemetryPanel({ runState, status, provider, benchmarkResults, benchmarkDone, isBenchmarkMode }: TelemetryProps) {
  const completedCount = status?.completedCount ?? 0;
  const totalRetries   = status?.totalRetries ?? 0;
  const hardlocks      = runState === "hardlocked" ? 1 : 0;

  let gaugeScore: number | null = null;
  let gaugeLabel = "READY";
  let systemStatus = "READY";
  let statusColor  = "text-white/30";

  if (isBenchmarkMode) {
    if (benchmarkDone) {
      const openAiResult = benchmarkResults.find(r => r.provider === "openai");
      gaugeScore = openAiResult?.integrityScore ?? null;
      gaugeLabel = "BENCHMARK";
      systemStatus = "COMPLETE";
      statusColor  = "text-green-400/80";
    } else if (runState === "running") {
      gaugeLabel = "BENCHMARK";
      systemStatus = "RUNNING";
      statusColor  = "text-primary";
    }
  } else {
    if (runState === "running" || runState === "completed" || runState === "hardlocked") {
      gaugeScore = status?.integrityScore ?? null;
    }
    if (runState === "running")     { gaugeLabel = "EXECUTING";  systemStatus = "EXECUTING";  statusColor = "text-primary"; }
    if (runState === "completed")   { gaugeLabel = "CERTIFIED";  systemStatus = "CERTIFIED";  statusColor = "text-green-400/80"; }
    if (runState === "hardlocked")  { gaugeLabel = "BLOCKED";    systemStatus = "HARDLOCKED"; statusColor = "text-destructive"; }
  }

  const providerLabel = PROVIDERS.find(p => p.value === provider)?.label ?? provider;
  const activeProviderDisplay = isBenchmarkMode ? "All Providers" : providerLabel;

  return (
    <aside className="hidden xl:flex flex-col w-64 shrink-0 border-l border-white/5 bg-black/20 backdrop-blur-sm overflow-y-auto">
      <div className="px-4 py-3 border-b border-white/5">
        <div className="flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-primary/60" />
          <span className="text-[10px] font-mono uppercase tracking-widest text-white/40">Telemetry</span>
        </div>
      </div>

      {/* Circular gauge */}
      <div className="flex flex-col items-center py-6 border-b border-white/5 gap-3">
        <CircularGauge score={gaugeScore} label={gaugeLabel} size={110} />
        <div className="text-center space-y-1">
          <div className={`text-[11px] font-mono font-bold uppercase tracking-widest ${statusColor}`}>
            {systemStatus}
          </div>
          {runState === "running" && !isBenchmarkMode && (
            <div className="text-[9px] font-mono text-white/25">
              Phase {completedCount} / {TOTAL_PHASES}
            </div>
          )}
        </div>
      </div>

      {/* System metrics */}
      <div className="px-4 py-4 border-b border-white/5 space-y-0.5">
        <div className="text-[9px] font-mono text-white/25 uppercase tracking-widest mb-3">System</div>
        {[
          ["Status",   systemStatus, statusColor],
          ["Version",  "v1.1",       "text-white/50"],
          ["Section",  "0 ENFORCED", "text-white/50"],
          ["Provider", activeProviderDisplay, "text-white/50"],
        ].map(([label, value, cls]) => (
          <div key={label} className="telem-row">
            <span className="text-[10px] font-mono text-white/30">{label}</span>
            <span className={`text-[10px] font-mono font-semibold truncate max-w-[130px] ${cls}`}>{value}</span>
          </div>
        ))}
      </div>

      {/* Runtime metrics */}
      <div className="px-4 py-4 space-y-0.5">
        <div className="text-[9px] font-mono text-white/25 uppercase tracking-widest mb-3">Runtime</div>
        {[
          ["Phases",     runState === "idle" ? "— / 21" : `${completedCount} / ${TOTAL_PHASES}`, "text-white/50"],
          ["Retries",    runState === "idle" ? "—" : String(isBenchmarkMode ? benchmarkResults.reduce((s, r) => s + r.retries, 0) : totalRetries), totalRetries > 0 ? "text-yellow-400/70" : "text-white/50"],
          ["Hardlocks",  runState === "idle" ? "—" : String(isBenchmarkMode ? benchmarkResults.reduce((s, r) => s + r.hardlocks, 0) : hardlocks), hardlocks > 0 ? "text-destructive" : "text-white/50"],
          ["Protocol",   "21-PHASE",  "text-white/50"],
        ].map(([label, value, cls]) => (
          <div key={label} className="telem-row">
            <span className="text-[10px] font-mono text-white/30">{label}</span>
            <span className={`text-[10px] font-mono font-semibold ${cls}`}>{value}</span>
          </div>
        ))}
      </div>

      {/* Structure compliance indicator */}
      <div className="px-4 py-4 mt-auto border-t border-white/5 space-y-2">
        <div className="text-[9px] font-mono text-white/25 uppercase tracking-widest">Compliance</div>
        {[
          { label: "Structure", active: runState === "completed" },
          { label: "Validation", active: runState === "completed" },
          { label: "Certification", active: runState === "completed" && !status?.hasRetried },
        ].map(({ label, active }) => (
          <div key={label} className="flex items-center justify-between">
            <span className="text-[9px] font-mono text-white/30">{label}</span>
            <div className="flex items-center gap-1.5">
              <div className={`w-1.5 h-1.5 rounded-full transition-all duration-500 ${active ? "bg-green-500 shadow-[0_0_6px_rgba(74,222,128,0.6)]" : runState === "hardlocked" ? "bg-destructive/60" : "bg-white/10"}`} />
              <span className={`text-[9px] font-mono ${active ? "text-green-400/70" : runState === "hardlocked" ? "text-destructive/60" : "text-white/20"}`}>
                {active ? "PASS" : runState === "hardlocked" ? "FAIL" : "—"}
              </span>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}

// ── Proof Modal ───────────────────────────────────────────────────────────────

function ProofModal({ proof, onClose }: { proof: ProofData; onClose: () => void }) {
  const isCertified = proof.validationResult === "CERTIFIED";
  const borderColor = isCertified ? "border-green-500/20" : "border-destructive/20";
  const glowStyle: CSSProperties = isCertified
    ? { boxShadow: "0 0 60px rgba(74,222,128,0.08), 0 0 0 1px rgba(74,222,128,0.15)" }
    : { boxShadow: "0 0 60px rgba(239,68,68,0.08), 0 0 0 1px rgba(239,68,68,0.15)" };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 md:p-8"
      style={{ background: "rgba(4,8,14,0.88)", backdropFilter: "blur(16px)" }}>
      <div className={`relative w-full max-w-xl rounded-xl border glass-panel animate-fade-up ${borderColor}`}
        style={glowStyle} data-testid="proof-modal">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/5">
          <div className="flex items-center gap-3">
            <div className={`w-8 h-8 rounded-md border flex items-center justify-center ${isCertified ? "border-green-500/30 bg-green-950/40" : "border-destructive/30 bg-red-950/40"}`}>
              {isCertified ? <Shield className="w-4 h-4 text-green-400" /> : <Lock className="w-4 h-4 text-destructive" />}
            </div>
            <div>
              <div className="text-sm font-bold tracking-wider">Execution Proof</div>
              <div className="text-[9px] font-mono text-white/30 uppercase tracking-widest">RESONANCE Runtime Certificate</div>
            </div>
          </div>
          <button onClick={onClose} className="w-7 h-7 rounded-md flex items-center justify-center text-white/30 hover:text-white/60 hover:bg-white/5 transition-all">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Validation result banner */}
        <div className={`px-6 py-3 border-b border-white/5 flex items-center justify-between ${isCertified ? "bg-green-950/20" : "bg-red-950/20"}`}>
          <span className="text-[10px] font-mono text-white/40 uppercase tracking-widest">Validation Result</span>
          <div className={`flex items-center gap-2 font-mono font-bold text-sm ${isCertified ? "text-green-400" : "text-destructive"}`}>
            {isCertified ? <CheckCircle2 className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            {proof.validationResult}
          </div>
        </div>

        {/* Proof fields */}
        <div className="px-6 py-5 space-y-0">
          {[
            { label: "Run ID",           value: proof.runId, mono: true },
            { label: "Protocol Version", value: `v${proof.protocolVersion}`, mono: true },
            { label: "Provider",         value: proof.provider.toUpperCase(), mono: true },
            { label: "Retries Applied",  value: String(proof.retriesApplied), mono: true, warn: proof.retriesApplied > 0 },
            { label: "Hardlocks",        value: String(proof.hardlocks), mono: true, danger: proof.hardlocks > 0 },
            { label: "Integrity Score",  value: `${proof.integrityScore}%`, mono: true },
          ].map(({ label, value, mono, warn, danger }) => (
            <div key={label} className="telem-row">
              <span className="text-[10px] font-mono text-white/35">{label}</span>
              <span className={`text-[10px] ${mono ? "font-mono tracking-wide" : ""} font-semibold ${danger ? "text-destructive" : warn ? "text-yellow-400/80" : "text-white/70"}`}>
                {value}
              </span>
            </div>
          ))}
        </div>

        {/* Hashes */}
        <div className="px-6 py-4 border-t border-white/5 space-y-2.5">
          {[
            { label: "Input Hash",     value: proof.inputHash },
            { label: "Execution Hash", value: proof.executionHash },
          ].map(({ label, value }) => (
            <div key={label} className="space-y-1">
              <div className="text-[9px] font-mono text-white/25 uppercase tracking-widest">{label}</div>
              <div className="text-[11px] font-mono text-white/50 tracking-widest bg-white/[0.03] px-3 py-1.5 rounded-md border border-white/5">
                {value}
              </div>
            </div>
          ))}
        </div>

        {/* Certificate footer */}
        <div className="px-6 py-3 border-t border-white/5 flex items-center justify-center gap-2">
          <div className={`w-1.5 h-1.5 rounded-full ${isCertified ? "bg-green-500 shadow-[0_0_6px_rgba(74,222,128,0.6)]" : "bg-destructive"}`} />
          <span className="text-[9px] font-mono text-white/25 uppercase tracking-widest">
            Verified by RESONANCE Runtime v{proof.protocolVersion}
          </span>
        </div>
      </div>
    </div>
  );
}

// ── Command Input Section ─────────────────────────────────────────────────────

function CommandInputSection({
  input, setInput, provider, setProvider, isBenchmarkMode,
  onRun, onRunBenchmark, runState,
}: {
  input: string; setInput: (v: string) => void;
  provider: string; setProvider: (v: string) => void;
  isBenchmarkMode: boolean; onRun: () => void; onRunBenchmark: () => void;
  runState: RunState;
}) {
  const isRunning = runState === "running";
  return (
    <div className="glass-panel rounded-xl overflow-hidden command-input">
      <div className="px-5 py-3 border-b border-white/5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Terminal className="w-3.5 h-3.5 text-primary/60" />
          <span className="text-[10px] font-mono uppercase tracking-widest text-white/40">Submit Input to Runtime</span>
        </div>
        {!isBenchmarkMode && (
          <Select value={provider} onValueChange={setProvider}>
            <SelectTrigger className="w-44 h-7 text-xs font-mono border-white/10 bg-white/[0.03] focus:ring-primary/30" data-testid="select-provider">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PROVIDERS.map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {isBenchmarkMode && (
          <div className="flex items-center gap-2 text-[10px] font-mono text-white/30 border border-white/8 px-3 py-1 rounded-md">
            <BarChart3 className="w-3 h-3" />
            OpenAI · Claude · Gemini
          </div>
        )}
      </div>
      <Textarea
        data-testid="input-subject"
        placeholder={isBenchmarkMode
          ? "Enter content for multi-provider benchmark analysis..."
          : "Enter content or subject matter for protocol enforcement..."}
        value={input}
        onChange={e => setInput(e.target.value)}
        disabled={isRunning}
        className="resize-none h-28 border-0 bg-transparent font-mono text-sm focus-visible:ring-0 rounded-none text-white/80 placeholder:text-white/20"
      />
      <div className="px-5 py-3 border-t border-white/5 flex items-center justify-between gap-3">
        <div className="text-[9px] font-mono text-white/20 flex items-center gap-2">
          <div className={`w-1 h-1 rounded-full ${isRunning ? "bg-primary animate-pulse" : "bg-white/20"}`} />
          {isRunning ? "PROTOCOL EXECUTING..." : "RUNTIME READY"}
        </div>
        <Button
          data-testid="button-run-protocol"
          onClick={isBenchmarkMode ? onRunBenchmark : onRun}
          disabled={!input.trim() || isRunning}
          size="sm"
          className="font-mono tracking-wider text-xs bg-primary hover:bg-primary/90 shadow-[0_0_20px_rgba(59,130,246,0.25)] min-w-[160px]">
          {isRunning ? (
            <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />EXECUTING...</>
          ) : isBenchmarkMode ? (
            <><BarChart3 className="w-3.5 h-3.5 mr-2" />RUN BENCHMARK</>
          ) : (
            <><Zap className="w-3.5 h-3.5 mr-2" />EXECUTE PROTOCOL</>
          )}
        </Button>
      </div>
    </div>
  );
}

// ── Comparison Panels ─────────────────────────────────────────────────────────

function ComparisonPanels({ status, runState, onViewProof }: {
  status: PublicStatus | null; runState: RunState; onViewProof: () => void;
}) {
  const completedCount = status?.completedCount ?? 0;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 animate-fade-up">
      {/* Standard AI panel */}
      <div className="glass-panel rounded-xl overflow-hidden flex flex-col" data-testid="panel-standard-ai">
        <div className="px-4 py-2.5 border-b border-white/5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-white/20" />
            <span className="text-xs font-mono font-bold text-white/50">Standard AI</span>
          </div>
          <span className="text-[9px] font-mono text-white/20 uppercase tracking-widest border border-white/8 px-2 py-0.5 rounded">
            Unvalidated
          </span>
        </div>
        <div className="flex-1 p-4 min-h-[150px] flex flex-col">
          {status?.standardLoading ? (
            <div className="flex items-center gap-2 text-xs text-white/25 m-auto font-mono">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />Generating response...
            </div>
          ) : status?.standardOutput ? (
            <pre className="text-xs font-mono text-white/60 whitespace-pre-wrap break-words leading-relaxed flex-1">{status.standardOutput}</pre>
          ) : (
            <div className="flex items-center justify-center flex-1 text-xs font-mono text-white/15">Awaiting response...</div>
          )}
        </div>
        <div className="px-4 pb-4 grid grid-cols-3 gap-2">
          {[["Speed", "Fast"], ["Structure", "None"], ["Validation", "None"]].map(([l, v]) => (
            <div key={l} className="p-2 rounded-md bg-white/[0.025] border border-white/5 text-center">
              <div className="text-[9px] font-mono text-white/25 uppercase">{l}</div>
              <div className="text-[10px] font-mono text-white/40 mt-0.5 font-semibold">{v}</div>
            </div>
          ))}
        </div>
      </div>

      {/* RESONANCE panel */}
      <div
        className={`rounded-xl overflow-hidden flex flex-col border transition-all duration-500 ${
          runState === "hardlocked"
            ? "bg-red-950/10 border-destructive/20" + " shadow-[0_0_30px_rgba(239,68,68,0.06)]"
            : runState === "completed"
            ? "bg-primary/5 border-primary/15 shadow-[0_0_30px_rgba(59,130,246,0.08)]"
            : "glass-panel border-primary/10"
        }`}
        data-testid="panel-resonance">
        <div className={`px-4 py-2.5 border-b flex items-center justify-between shrink-0 ${runState === "hardlocked" ? "border-destructive/15 bg-red-950/20" : "border-primary/10 bg-primary/5"}`}>
          <div className="flex items-center gap-2">
            <Shield className="w-3.5 h-3.5 text-primary" />
            <span className="text-xs font-mono font-bold text-primary/90">RES<Cog className="inline w-2.5 h-2.5 -mt-0.5" />NANCE Engine</span>
          </div>
          <div>
            {runState === "hardlocked" && (
              <span className="inline-flex items-center gap-1 text-[9px] font-mono font-bold bg-red-950/40 border border-destructive/30 text-destructive px-2 py-0.5 rounded">
                <Lock className="w-2.5 h-2.5" />HARDLOCKED
              </span>
            )}
            {runState === "completed" && status?.hasRetried && (
              <span className="inline-flex items-center gap-1 text-[9px] font-mono font-bold bg-yellow-950/30 border border-yellow-500/30 text-yellow-400/80 px-2 py-0.5 rounded">
                <RefreshCw className="w-2.5 h-2.5" />RETRY APPLIED
              </span>
            )}
            {runState === "completed" && !status?.hasRetried && (
              <span className="inline-flex items-center gap-1 text-[9px] font-mono font-bold bg-green-950/30 border border-green-500/30 text-green-400/80 px-2 py-0.5 rounded">
                <CheckCircle2 className="w-2.5 h-2.5" />VALIDATED
              </span>
            )}
            {runState === "running" && (
              <span className="inline-flex items-center gap-1 text-[9px] font-mono bg-primary/10 border border-primary/20 text-primary px-2 py-0.5 rounded">
                <Loader2 className="w-2.5 h-2.5 animate-spin" />EXECUTING
              </span>
            )}
          </div>
        </div>
        <div className="flex-1 p-4 min-h-[150px] flex flex-col">
          {runState === "hardlocked" ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2.5 text-center">
              <div className="w-10 h-10 rounded-full border border-destructive/30 bg-red-950/40 flex items-center justify-center">
                <Lock className="w-5 h-5 text-destructive" />
              </div>
              <span className="text-sm font-mono text-destructive/70 font-bold">Output Blocked</span>
              <span className="text-xs text-white/25 font-mono">Protocol hardlock triggered. No output released.</span>
            </div>
          ) : runState === "completed" && status?.protocolOutput ? (
            <pre className="text-xs font-mono text-white/75 whitespace-pre-wrap break-words leading-relaxed flex-1">{status.protocolOutput}</pre>
          ) : runState === "completed" ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2.5">
              <div className="w-10 h-10 rounded-full border border-green-500/30 bg-green-950/40 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5 text-green-400" />
              </div>
              <span className="text-sm font-mono text-green-400/70 font-bold">All {TOTAL_PHASES} Phases Passed</span>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center flex-1 gap-3">
              <Loader2 className="w-5 h-5 text-primary/60 animate-spin" />
              <span className="text-xs font-mono text-primary/50">
                {completedCount < 1 ? "Initializing..."
                  : completedCount < 7 ? "Early phase validation..."
                  : completedCount < 14 ? "Structural analysis..."
                  : completedCount < 20 ? "Deep integrity checks..."
                  : "Final output preparation..."}
              </span>
              <div className="w-full h-1 bg-white/5 rounded-full overflow-hidden">
                <div className="h-full bg-primary/50 rounded-full transition-all duration-700"
                  data-testid="progress-bar"
                  style={{ width: `${(completedCount / TOTAL_PHASES) * 100}%` }} />
              </div>
            </div>
          )}
        </div>
        <div className="px-4 pb-4 grid grid-cols-3 gap-2">
          {[["Execution", "Controlled"], ["Validation", "Enforced"], ["Output", "Verified"]].map(([l, v]) => (
            <div key={l} className="p-2 rounded-md bg-primary/5 border border-primary/10 text-center">
              <div className="text-[9px] font-mono text-white/25 uppercase">{l}</div>
              <div className={`text-[10px] font-mono mt-0.5 font-semibold ${runState === "completed" ? "text-primary/60" : runState === "hardlocked" ? "text-destructive/50" : "text-primary/40"}`}>{v}</div>
            </div>
          ))}
        </div>
      </div>

      {/* View proof button */}
      {(runState === "completed" || runState === "hardlocked") && status?.proof && (
        <div className="lg:col-span-2">
          <button
            data-testid="button-view-proof"
            onClick={onViewProof}
            className="w-full flex items-center justify-between px-5 py-3 rounded-xl glass-panel border-white/5 hover:border-primary/20 text-white/30 hover:text-white/60 transition-all duration-200 group">
            <div className="flex items-center gap-2.5">
              <FileText className="w-4 h-4 group-hover:text-primary transition-colors" />
              <span className="text-xs font-mono">View Execution Proof</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[9px] font-mono text-white/20 uppercase tracking-widest">
                {status.proof.runId} · {status.proof.validationResult}
              </span>
              <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </div>
          </button>
        </div>
      )}
    </div>
  );
}

// ── Benchmark Section ─────────────────────────────────────────────────────────

function BenchmarkSection({ results, runState }: { results: BenchmarkResult[]; runState: RunState }) {
  const doneCount = results.filter(r => r.status === "completed" || r.status === "hardlocked").length;
  return (
    <div className="glass-panel rounded-xl overflow-hidden animate-fade-up" data-testid="benchmark-table">
      <div className="px-5 py-3 border-b border-white/5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-primary/60" />
          <span className="text-xs font-mono font-bold text-white/60 uppercase tracking-widest">Protocol Benchmark</span>
        </div>
        <div className="text-[10px] font-mono text-white/25">
          {runState === "running" ? `${doneCount} / ${results.length} complete` : "All providers finished"}
        </div>
      </div>

      {/* Column headers */}
      <div className="grid grid-cols-5 gap-0 px-5 py-2 border-b border-white/[0.04]">
        {["Provider", "Validation", "Retries", "Hardlocks", "Integrity"].map(h => (
          <div key={h} className="text-[9px] font-mono text-white/20 uppercase tracking-widest">{h}</div>
        ))}
      </div>

      {results.map((r, idx) => {
        const isActive = r.status === "running" || r.status === "pending";
        const scoreColor = r.integrityScore === 100 ? "text-green-400"
          : r.integrityScore >= 80 ? "text-yellow-400"
          : r.integrityScore > 0 ? "text-orange-400"
          : r.status === "pending" ? "text-white/20"
          : "text-destructive";
        return (
          <div key={r.provider}
            className={`grid grid-cols-5 gap-0 px-5 py-3.5 border-b border-white/[0.03] last:border-b-0 transition-opacity duration-300 ${isActive ? "opacity-60" : ""}`}
            data-testid={`benchmark-row-${idx}`}>
            <div className="flex items-center gap-2 font-mono text-xs text-white/70">
              {isActive ? <Loader2 className="w-3 h-3 text-primary animate-spin shrink-0" />
                : r.validation === "PASS" ? <CheckCircle2 className="w-3 h-3 text-green-400 shrink-0" />
                : <Lock className="w-3 h-3 text-destructive shrink-0" />}
              {BENCHMARK_PROVIDER_LABELS[r.provider] ?? r.provider}
            </div>
            <div className="flex items-center font-mono text-[10px]">
              {r.validation === "PASS" && <span className="text-green-400 font-bold flex items-center gap-1"><CheckCircle2 className="w-3 h-3" />PASS</span>}
              {r.validation === "FAIL" && <span className="text-destructive font-bold flex items-center gap-1"><X className="w-3 h-3" />FAIL</span>}
              {r.validation === "RUNNING" && <span className="text-primary flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" />RUNNING</span>}
              {r.validation === "PENDING" && <span className="text-white/20">—</span>}
            </div>
            <div className="flex items-center font-mono text-[10px] text-white/40">
              {r.status === "pending" ? "—" : <span className={r.retries > 0 ? "text-yellow-400/70" : ""}>{r.retries}</span>}
            </div>
            <div className="flex items-center font-mono text-[10px]">
              {r.status === "pending" ? <span className="text-white/20">—</span>
                : r.hardlocks > 0 ? <span className="text-destructive font-bold">{r.hardlocks}</span>
                : <span className="text-green-400/60">0</span>}
            </div>
            <div className={`flex items-center font-mono text-[10px] font-bold ${scoreColor}`}>
              {r.status === "pending" ? "—"
                : isActive ? `${r.integrityScore}%...`
                : `${r.integrityScore}%`}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Runtime Overview Section ──────────────────────────────────────────────────

function RuntimeOverviewSection({ onGoToExecution }: { onGoToExecution: () => void }) {
  return (
    <div className="space-y-6 animate-fade-up">
      <div className="glass-panel rounded-xl p-6 flex items-start gap-5">
        <div className="w-12 h-12 rounded-xl border border-primary/30 bg-primary/10 flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(59,130,246,0.15)]">
          <Activity className="w-6 h-6 text-primary" />
        </div>
        <div className="space-y-1">
          <div className="text-sm font-bold text-white/80 tracking-wide">Runtime Operational</div>
          <div className="text-xs text-white/40 leading-relaxed">
            RESONANCE Enforcement Engine v1.1 is active and ready. Section 0 enforcement is globally applied to all AI operations. The 21-phase protocol is loaded and standing by.
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse shadow-[0_0_6px_rgba(74,222,128,0.6)]" />
          <span className="text-[10px] font-mono text-green-400/70">ONLINE</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { icon: Zap,       label: "Protocol Phases",  value: "21",        sub: "Active enforcement stages" },
          { icon: Shield,    label: "Section 0",        value: "ENFORCED",  sub: "Global governance active" },
          { icon: Lock,      label: "Hardlock System",  value: "ARMED",     sub: "Output blocking enabled" },
        ].map(({ icon: Icon, label, value, sub }) => (
          <div key={label} className="glass-panel rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Icon className="w-4 h-4 text-primary/60" />
              <span className="text-[10px] font-mono text-white/30 uppercase tracking-widest">{label}</span>
            </div>
            <div className="text-xl font-bold font-mono text-white/80">{value}</div>
            <div className="text-[10px] text-white/25">{sub}</div>
          </div>
        ))}
      </div>

      <Button onClick={onGoToExecution} className="w-full bg-primary hover:bg-primary/90 font-mono tracking-wider shadow-[0_0_20px_rgba(59,130,246,0.2)]">
        <Zap className="w-4 h-4 mr-2" />BEGIN EXECUTION
      </Button>
    </div>
  );
}

// ── Proof Section (sidebar-selected) ─────────────────────────────────────────

function ProofSection({ proof, onViewModal }: { proof: ProofData | null; onViewModal: () => void }) {
  if (!proof) {
    return (
      <div className="glass-panel rounded-xl p-8 flex flex-col items-center justify-center gap-4 text-center animate-fade-up">
        <div className="w-12 h-12 rounded-xl border border-white/8 bg-white/[0.025] flex items-center justify-center">
          <FileText className="w-6 h-6 text-white/20" />
        </div>
        <div>
          <div className="text-sm font-bold text-white/40 mb-1">No Proof Available</div>
          <div className="text-xs text-white/20 font-mono">Run a comparison to generate an execution proof.</div>
        </div>
      </div>
    );
  }
  const isCertified = proof.validationResult === "CERTIFIED";
  return (
    <div className="space-y-4 animate-fade-up">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-white/60 uppercase tracking-widest font-mono">Last Execution Proof</h2>
        <Button variant="outline" size="sm" onClick={onViewModal} className="text-xs font-mono border-white/10 text-white/40 hover:text-white/70">
          <FileText className="w-3.5 h-3.5 mr-1.5" />View Full Certificate
        </Button>
      </div>
      <div className={`glass-panel rounded-xl border overflow-hidden ${isCertified ? "border-green-500/15" : "border-destructive/15"}`}>
        <div className={`px-5 py-3 border-b border-white/5 flex items-center justify-between ${isCertified ? "bg-green-950/15" : "bg-red-950/15"}`}>
          <span className="text-[10px] font-mono text-white/30 uppercase tracking-widest">Validation Result</span>
          <span className={`text-xs font-mono font-bold flex items-center gap-1.5 ${isCertified ? "text-green-400" : "text-destructive"}`}>
            {isCertified ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            {proof.validationResult}
          </span>
        </div>
        <div className="px-5 py-4 space-y-0">
          {[
            ["Run ID",       proof.runId],
            ["Protocol",     `v${proof.protocolVersion}`],
            ["Provider",     proof.provider.toUpperCase()],
            ["Retries",      String(proof.retriesApplied)],
            ["Integrity",    `${proof.integrityScore}%`],
            ["Input Hash",   proof.inputHash],
            ["Exec Hash",    proof.executionHash],
          ].map(([l, v]) => (
            <div key={l} className="telem-row">
              <span className="text-[10px] font-mono text-white/25">{l}</span>
              <span className="text-[10px] font-mono text-white/60 font-semibold tracking-wide">{v}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Audit Section ─────────────────────────────────────────────────────────────

function AuditSection() {
  return (
    <div className="glass-panel rounded-xl p-6 flex items-start gap-4 animate-fade-up">
      <div className="w-10 h-10 rounded-lg border border-white/8 bg-white/[0.025] flex items-center justify-center shrink-0">
        <ScrollText className="w-5 h-5 text-white/30" />
      </div>
      <div>
        <div className="text-sm font-bold text-white/60 mb-1">Audit Logs</div>
        <div className="text-xs text-white/30 leading-relaxed">
          Full audit trail is available in the admin panel. All protocol executions, phase results, retry events, and hardlock triggers are logged with full telemetry for each session.
        </div>
      </div>
    </div>
  );
}

// ── Sidebar ───────────────────────────────────────────────────────────────────

const NAV_ITEMS = [
  { key: "runtime"    as Section, icon: Activity,    label: "Runtime"    },
  { key: "execution"  as Section, icon: Play,         label: "Execution"  },
  { key: "benchmarks" as Section, icon: BarChart3,    label: "Benchmarks" },
  { key: "proof"      as Section, icon: FileText,     label: "Proof"      },
  { key: "audit"      as Section, icon: ScrollText,   label: "Audit"      },
];

function PublicSidebar({ activeSection, onSelect }: { activeSection: Section; onSelect: (s: Section) => void }) {
  return (
    <Sidebar>
      <SidebarHeader>
        <div className="px-4 py-4 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg border border-primary/40 bg-primary/15 flex items-center justify-center shrink-0 shadow-[0_0_14px_rgba(59,130,246,0.25)]">
            <Cog className="w-4 h-4 text-primary" />
          </div>
          <div>
            <div className="text-[11px] font-bold tracking-[0.2em] text-white/90 flex items-baseline gap-0.5">
              RES<span className="text-primary">●</span>NANCE
            </div>
            <div className="text-[8px] font-mono text-white/25 tracking-widest leading-none mt-0.5">ENGINE v1.1</div>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel className="text-[9px] font-mono uppercase tracking-widest text-white/20 px-4">
            Navigation
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV_ITEMS.map(item => (
                <SidebarMenuItem key={item.key}>
                  <SidebarMenuButton
                    isActive={activeSection === item.key}
                    onClick={() => onSelect(item.key)}
                    data-testid={`nav-${item.key}`}
                    className="font-mono text-xs tracking-wide">
                    <item.icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <div className="px-4 py-3 border-t border-sidebar-border/50 space-y-2">
          <div className="flex items-center gap-2">
            <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse shadow-[0_0_6px_rgba(74,222,128,0.5)]" />
            <span className="text-[9px] font-mono text-white/25 uppercase tracking-widest">Runtime Active</span>
          </div>
          <div className="text-[8px] font-mono text-white/15">Section 0: Enforced</div>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────

const DEFAULT_TIMELINE: TimelineStage[] = [
  { name: "Input",      state: "complete"   },
  { name: "Runtime",    state: "processing" },
  { name: "AI",         state: "pending"    },
  { name: "Validation", state: "pending"    },
  { name: "Integrity",  state: "pending"    },
  { name: "Release",    state: "pending"    },
];

export default function PublicHome() {
  const [activeSection, setActiveSection] = useState<Section>("execution");
  const [input, setInput]         = useState("");
  const [provider, setProvider]   = useState("openai");
  const [runState, setRunState]   = useState<RunState>("idle");
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [status, setStatus]       = useState<PublicStatus | null>(null);
  const [error, setError]         = useState<string | null>(null);
  const [showProof, setShowProof] = useState(false);
  const [lastProof, setLastProof] = useState<ProofData | null>(null);
  const [benchmarkId, setBenchmarkId]         = useState<string | null>(null);
  const [benchmarkResults, setBenchmarkResults] = useState<BenchmarkResult[]>([]);
  const [benchmarkDone, setBenchmarkDone]     = useState(false);
  const pollRef      = useRef<ReturnType<typeof setInterval> | null>(null);
  const benchPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const isBenchmarkMode = activeSection === "benchmarks";

  const stopPolling = () => {
    if (pollRef.current)      { clearInterval(pollRef.current);      pollRef.current = null; }
    if (benchPollRef.current) { clearInterval(benchPollRef.current); benchPollRef.current = null; }
  };
  useEffect(() => () => stopPolling(), []);

  const startComparisonPolling = (sid: number) => {
    const poll = async () => {
      try {
        const res = await fetch(`/api/public/status/${sid}`);
        if (!res.ok) return;
        const data: PublicStatus = await res.json();
        setStatus(data);
        if (data.proof) setLastProof(data.proof);
        if (data.status === "completed")   { setRunState("completed");   stopPolling(); }
        else if (data.status === "hardlocked") { setRunState("hardlocked"); stopPolling(); }
      } catch { }
    };
    poll();
    pollRef.current = setInterval(poll, 2000);
  };

  const startBenchmarkPolling = (bid: string) => {
    const poll = async () => {
      try {
        const res = await fetch(`/api/public/benchmark/${bid}`);
        if (!res.ok) return;
        const data = await res.json();
        setBenchmarkResults(data.results || []);
        if (data.allDone) { setBenchmarkDone(true); setRunState("completed"); stopPolling(); }
      } catch { }
    };
    poll();
    benchPollRef.current = setInterval(poll, 2000);
  };

  const handleRun = async () => {
    if (!input.trim()) return;
    setRunState("running"); setStatus(null); setError(null); stopPolling();
    try {
      const res = await fetch("/api/public/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: input.trim(), provider }),
      });
      if (!res.ok) throw new Error((await res.json()).message || "Failed");
      const data = await res.json();
      setSessionId(data.sessionId);
      startComparisonPolling(data.sessionId);
    } catch (err: any) {
      setRunState("error"); setError(err.message);
    }
  };

  const handleRunBenchmark = async () => {
    if (!input.trim()) return;
    setRunState("running");
    setBenchmarkResults([
      { provider: "openai",    status: "pending", retries: 0, hardlocks: 0, integrityScore: 0, validation: "PENDING" },
      { provider: "anthropic", status: "pending", retries: 0, hardlocks: 0, integrityScore: 0, validation: "PENDING" },
      { provider: "gemini",    status: "pending", retries: 0, hardlocks: 0, integrityScore: 0, validation: "PENDING" },
    ]);
    setBenchmarkDone(false); setError(null); stopPolling();
    try {
      const res = await fetch("/api/public/benchmark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: input.trim() }),
      });
      if (!res.ok) throw new Error((await res.json()).message || "Failed");
      const data = await res.json();
      setBenchmarkId(data.benchmarkId);
      startBenchmarkPolling(data.benchmarkId);
    } catch (err: any) {
      setRunState("error"); setError(err.message);
    }
  };

  const handleReset = () => {
    stopPolling();
    setRunState("idle"); setStatus(null); setSessionId(null);
    setError(null); setBenchmarkId(null); setBenchmarkResults([]);
    setBenchmarkDone(false); setInput("");
  };

  const timeline = status?.timeline || DEFAULT_TIMELINE;
  const completedCount = status?.completedCount ?? 0;
  const isRunActive = runState === "running" || runState === "completed" || runState === "hardlocked";
  const isFinished  = runState === "completed" || runState === "hardlocked";

  return (
    <SidebarProvider style={{ "--sidebar-width": "13rem" } as CSSProperties}>
      <div className="flex h-screen w-full relative overflow-hidden">
        <AnimatedBackground />

        <PublicSidebar activeSection={activeSection} onSelect={s => {
          setActiveSection(s);
          if (s === "execution" && isRunActive) { /* stay in result view */ }
        }} />

        <SidebarInset className="flex flex-col flex-1 min-h-0 overflow-hidden relative z-10">
          {/* Top bar */}
          <header className="flex items-center justify-between px-4 py-2.5 border-b border-white/5 shrink-0 bg-black/30 backdrop-blur-sm">
            <div className="flex items-center gap-3">
              <SidebarTrigger className="text-white/30 hover:text-white/60" data-testid="button-sidebar-toggle" />
              <div className="h-4 w-px bg-white/8" />
              <div className="text-[10px] font-mono text-white/30 uppercase tracking-widest hidden sm:block">
                {NAV_ITEMS.find(n => n.key === activeSection)?.label ?? "Runtime"}
              </div>
            </div>
            <div className="flex items-center gap-4 text-[9px] font-mono">
              <div className="hidden md:flex items-center gap-2 text-white/20">
                <Shield className="w-3 h-3" />
                <span>21-PHASE PROTOCOL</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                <span className="text-green-400/70">OPERATIONAL</span>
              </div>
            </div>
          </header>

          {/* Content row: center + right telemetry */}
          <div className="flex flex-1 min-h-0 overflow-hidden">
            <main className="flex-1 overflow-y-auto p-5 space-y-5">

              {/* EXECUTION section */}
              {activeSection === "execution" && (
                <>
                  {/* Command input (always shown unless running/done) */}
                  {(runState === "idle" || runState === "error") && (
                    <CommandInputSection
                      input={input} setInput={setInput}
                      provider={provider} setProvider={setProvider}
                      isBenchmarkMode={false}
                      onRun={handleRun} onRunBenchmark={handleRunBenchmark}
                      runState={runState}
                    />
                  )}

                  {/* Error */}
                  {runState === "error" && (
                    <div className="glass-panel rounded-xl p-4 flex items-start gap-3 border-yellow-500/15">
                      <AlertCircle className="w-5 h-5 text-yellow-500 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-sm font-bold text-yellow-400/80 mb-1">Connection Error</div>
                        <div className="text-xs text-white/30 font-mono">{error}</div>
                      </div>
                      <Button onClick={handleReset} variant="outline" size="sm" className="ml-auto shrink-0 text-xs border-white/10">Reset</Button>
                    </div>
                  )}

                  {/* Active run: pipeline + panels */}
                  {isRunActive && (
                    <>
                      {/* Pipeline header */}
                      <div className="glass-panel rounded-xl p-4 space-y-4">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono text-white/30 uppercase tracking-widest">Execution Pipeline</span>
                          <div className="flex items-center gap-3 text-[9px] font-mono text-white/25">
                            {runState === "running" && status?.hasRetried && (
                              <span className="text-yellow-400/70 flex items-center gap-1"><RefreshCw className="w-2.5 h-2.5" />Retry in progress</span>
                            )}
                            <span>{completedCount} / {TOTAL_PHASES} phases</span>
                          </div>
                        </div>
                        <PipelineTimeline stages={timeline} />
                        {runState === "running" && (
                          <div className="h-0.5 bg-white/5 rounded-full overflow-hidden">
                            <div className="h-full bg-primary/60 rounded-full transition-all duration-700"
                              data-testid="progress-bar"
                              style={{ width: `${(completedCount / TOTAL_PHASES) * 100}%` }} />
                          </div>
                        )}
                      </div>

                      {/* Hardlock alert */}
                      {runState === "hardlocked" && (
                        <div className="glass-panel rounded-xl p-4 flex items-start gap-3 border-destructive/20 bg-red-950/10 animate-fade-up">
                          <Lock className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
                          <div>
                            <div className="text-sm font-bold text-destructive font-mono mb-1">Execution Halted — Protocol Hardlock Triggered</div>
                            <div className="text-xs text-white/30">Output blocked by protocol validation. No content released.</div>
                          </div>
                        </div>
                      )}

                      <ComparisonPanels status={status} runState={runState} onViewProof={() => setShowProof(true)} />

                      {isFinished && (
                        <Button onClick={handleReset} variant="outline" data-testid="button-run-again"
                          className="w-full border-white/10 text-white/30 hover:text-white/60 font-mono text-xs">
                          Run Another Comparison
                        </Button>
                      )}
                    </>
                  )}
                </>
              )}

              {/* BENCHMARKS section */}
              {activeSection === "benchmarks" && (
                <>
                  {(runState === "idle" || runState === "error" || (isRunActive && !isBenchmarkMode)) && (
                    <CommandInputSection
                      input={input} setInput={setInput}
                      provider={provider} setProvider={setProvider}
                      isBenchmarkMode={true}
                      onRun={handleRun} onRunBenchmark={handleRunBenchmark}
                      runState={runState === "idle" ? "idle" : "running"}
                    />
                  )}
                  {isBenchmarkMode && isRunActive && (
                    <>
                      {/* Active benchmark input */}
                      {runState === "running" && (
                        <CommandInputSection
                          input={input} setInput={setInput}
                          provider={provider} setProvider={setProvider}
                          isBenchmarkMode={true}
                          onRun={handleRun} onRunBenchmark={handleRunBenchmark}
                          runState="running"
                        />
                      )}
                      <BenchmarkSection results={benchmarkResults} runState={runState} />
                      {benchmarkDone && (
                        <Button onClick={handleReset} variant="outline" data-testid="button-run-again"
                          className="w-full border-white/10 text-white/30 hover:text-white/60 font-mono text-xs">
                          Run Another Benchmark
                        </Button>
                      )}
                    </>
                  )}
                  {/* Show benchmark table from ongoing run if already in progress */}
                  {!isBenchmarkMode && activeSection === "benchmarks" && benchmarkResults.length > 0 && (
                    <BenchmarkSection results={benchmarkResults} runState={runState} />
                  )}
                </>
              )}

              {/* RUNTIME section */}
              {activeSection === "runtime" && (
                <RuntimeOverviewSection onGoToExecution={() => setActiveSection("execution")} />
              )}

              {/* PROOF section */}
              {activeSection === "proof" && (
                <ProofSection proof={lastProof} onViewModal={() => setShowProof(true)} />
              )}

              {/* AUDIT section */}
              {activeSection === "audit" && <AuditSection />}

            </main>

            {/* Right telemetry panel */}
            <RightTelemetryPanel
              runState={runState}
              status={status}
              provider={provider}
              benchmarkResults={benchmarkResults}
              benchmarkDone={benchmarkDone}
              isBenchmarkMode={isBenchmarkMode && isRunActive}
            />
          </div>
        </SidebarInset>
      </div>

      {/* Proof modal overlay */}
      {showProof && (status?.proof || lastProof) && (
        <ProofModal proof={(status?.proof || lastProof)!} onClose={() => setShowProof(false)} />
      )}
    </SidebarProvider>
  );
}
