import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Loader2, CheckCircle2, Lock, AlertCircle, Cog, Zap, RefreshCw,
  ChevronRight, Shield, FileText, ChevronDown, ChevronUp, BarChart3, X,
} from "lucide-react";

const TOTAL_PHASES = 21;

const PROVIDERS = [
  { value: "openai", label: "OpenAI" },
  { value: "anthropic", label: "Claude" },
  { value: "gemini", label: "Gemini" },
];

const BENCHMARK_PROVIDER_LABELS: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Claude (Anthropic)",
  gemini: "Gemini (Google)",
};

type RunState = "idle" | "running" | "completed" | "hardlocked" | "error";
type StageState = "pending" | "processing" | "complete" | "retry" | "hardlock";
type AppMode = "comparison" | "benchmark";

interface TimelineStage { name: string; state: StageState }

interface ProofData {
  runId: string;
  protocolVersion: string;
  provider: string;
  retriesApplied: number;
  hardlocks: number;
  integrityScore: number;
  inputHash: string;
  executionHash: string;
  validationResult: "CERTIFIED" | "BLOCKED";
}

interface PublicStatus {
  status: "running" | "completed" | "hardlocked";
  currentPhase: number;
  totalPhases: number;
  completedPhases: number[];
  completedCount: number;
  totalRetries: number;
  hasRetried: boolean;
  timeline: TimelineStage[];
  standardOutput: string | null;
  standardLoading: boolean;
  protocolOutput: string | null;
  integrityScore: number;
  proof: ProofData | null;
}

interface BenchmarkResult {
  provider: string;
  status: "pending" | "running" | "completed" | "hardlocked";
  retries: number;
  hardlocks: number;
  integrityScore: number;
  validation: "PASS" | "FAIL" | "RUNNING" | "PENDING";
  completedCount?: number;
}

// ── Sub-components ──────────────────────────────────────────────────────────

function StageIcon({ state }: { state: StageState }) {
  switch (state) {
    case "complete": return <CheckCircle2 className="w-4 h-4 text-green-400 shrink-0" />;
    case "processing": return <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" />;
    case "retry": return <RefreshCw className="w-4 h-4 text-yellow-400 animate-spin shrink-0" />;
    case "hardlock": return <Lock className="w-4 h-4 text-destructive shrink-0" />;
    default: return <div className="w-4 h-4 rounded-full border border-border/40 shrink-0" />;
  }
}

function stageBg(state: StageState): string {
  switch (state) {
    case "complete": return "border-green-500/40 bg-green-950/20";
    case "processing": return "border-primary/40 bg-primary/10";
    case "retry": return "border-yellow-500/40 bg-yellow-950/20";
    case "hardlock": return "border-destructive/40 bg-red-950/20";
    default: return "border-border/20 bg-black/20";
  }
}

function stageText(state: StageState): string {
  switch (state) {
    case "complete": return "text-green-300/80";
    case "processing": return "text-primary";
    case "retry": return "text-yellow-300/80";
    case "hardlock": return "text-destructive";
    default: return "text-muted-foreground/40";
  }
}

function Timeline({ stages }: { stages: TimelineStage[] }) {
  return (
    <div className="w-full overflow-x-auto pb-2">
      <div className="flex items-center gap-0 min-w-max mx-auto">
        {stages.map((stage, idx) => (
          <div key={stage.name} className="flex items-center">
            <div className={`flex items-center gap-2 px-3 py-2 rounded-lg border transition-all duration-500 ${stageBg(stage.state)}`}
              data-testid={`timeline-stage-${idx + 1}`}>
              <StageIcon state={stage.state} />
              <span className={`text-xs font-mono whitespace-nowrap transition-colors duration-300 ${stageText(stage.state)}`}>
                {stage.name}
              </span>
            </div>
            {idx < stages.length - 1 && (
              <ChevronRight className={`w-4 h-4 mx-1 shrink-0 transition-colors duration-300 ${stage.state === "complete" ? "text-green-500/40" : "text-border/30"}`} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function StatusBadge({ hasRetried, status }: { hasRetried: boolean; status: PublicStatus["status"] }) {
  if (status === "hardlocked") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-red-950/40 border border-destructive/40 text-destructive">
        <Lock className="w-2.5 h-2.5" /> HARDLOCK TRIGGERED
      </span>
    );
  }
  if (status === "completed" && hasRetried) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-yellow-950/30 border border-yellow-500/40 text-yellow-400">
        <RefreshCw className="w-2.5 h-2.5" /> RETRY APPLIED — VALIDATED
      </span>
    );
  }
  if (status === "completed") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-green-950/30 border border-green-500/40 text-green-400">
        <CheckCircle2 className="w-2.5 h-2.5" /> PROTOCOL VALIDATED
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-primary/10 border border-primary/30 text-primary">
      <Loader2 className="w-2.5 h-2.5 animate-spin" /> EXECUTING
    </span>
  );
}

function IntegrityScorePanel({ status, integrityScore, hasRetried }: {
  status: PublicStatus["status"];
  integrityScore: number;
  hasRetried: boolean;
}) {
  const scoreColor = integrityScore === 100 ? "text-green-400"
    : integrityScore >= 80 ? "text-yellow-400"
    : integrityScore > 0 ? "text-orange-400"
    : "text-destructive";

  return (
    <div className="bg-black/40 border border-border/30 rounded-xl overflow-hidden" data-testid="integrity-score-panel">
      <div className="px-4 py-2.5 bg-black/30 border-b border-border/20">
        <span className="text-[10px] font-mono text-muted-foreground/60 uppercase tracking-widest">Output Quality Analysis</span>
      </div>
      <div className="grid grid-cols-2 divide-x divide-border/20">
        <div className="p-4 space-y-2">
          <div className="text-xs font-bold text-muted-foreground/70 mb-3">Standard AI</div>
          <div className="flex justify-between text-xs">
            <span className="font-mono text-muted-foreground/50">Structure Compliance</span>
            <span className="font-mono text-muted-foreground/40 font-bold">Low</span>
          </div>
          <div className="flex justify-between text-xs">
            <span className="font-mono text-muted-foreground/50">Validation</span>
            <span className="font-mono text-muted-foreground/40 font-bold">None</span>
          </div>
          <div className="flex justify-between text-xs">
            <span className="font-mono text-muted-foreground/50">Integrity Score</span>
            <span className="font-mono text-muted-foreground/30 font-bold">N/A</span>
          </div>
        </div>
        <div className="p-4 space-y-2">
          <div className="text-xs font-bold text-primary/80 mb-3">RES⚙NANCE Engine</div>
          <div className="flex justify-between text-xs">
            <span className="font-mono text-muted-foreground/50">Structure Compliance</span>
            <span className="font-mono text-green-400/70 font-bold">
              {status === "completed" ? "High" : status === "hardlocked" ? "Blocked" : "Measuring..."}
            </span>
          </div>
          <div className="flex justify-between text-xs">
            <span className="font-mono text-muted-foreground/50">Validation</span>
            <span className={`font-mono font-bold ${status === "completed" ? "text-green-400/70" : status === "hardlocked" ? "text-destructive" : "text-primary/60"}`}>
              {status === "completed" ? (hasRetried ? "Passed (Retry)" : "Passed") : status === "hardlocked" ? "Blocked" : "Running..."}
            </span>
          </div>
          <div className="flex justify-between text-xs">
            <span className="font-mono text-muted-foreground/50">Integrity Score</span>
            <span className={`font-mono font-bold ${scoreColor}`}>
              {status === "running" ? `${integrityScore}%...` : `${integrityScore}%`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProofPanel({ proof, onClose }: { proof: ProofData; onClose: () => void }) {
  const isCertified = proof.validationResult === "CERTIFIED";
  return (
    <div className="bg-black/60 border border-border/50 rounded-xl overflow-hidden" data-testid="proof-panel">
      <div className="px-4 py-3 bg-black/40 border-b border-border/30 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-primary/70" />
          <span className="text-xs font-mono font-bold text-primary/80 uppercase tracking-widest">Execution Proof</span>
        </div>
        <button onClick={onClose} className="text-muted-foreground/40 hover:text-muted-foreground/70 transition-colors">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-4 space-y-4 font-mono text-xs">
        <div className="grid grid-cols-2 gap-x-8 gap-y-2">
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground/50 shrink-0">Run ID</span>
            <span className="text-foreground/80 font-bold">{proof.runId}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground/50 shrink-0">Protocol Version</span>
            <span className="text-foreground/80 font-bold">v{proof.protocolVersion}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground/50 shrink-0">Provider</span>
            <span className="text-foreground/80 font-bold capitalize">{proof.provider}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground/50 shrink-0">Retries Applied</span>
            <span className={`font-bold ${proof.retriesApplied > 0 ? "text-yellow-400/80" : "text-green-400/70"}`}>{proof.retriesApplied}</span>
          </div>
        </div>
        <div className="border-t border-border/20 pt-3 grid grid-cols-2 gap-x-8 gap-y-2">
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground/50 shrink-0">Hardlocks</span>
            <span className={`font-bold ${proof.hardlocks > 0 ? "text-destructive" : "text-green-400/70"}`}>{proof.hardlocks}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground/50 shrink-0">Integrity Score</span>
            <span className={`font-bold ${proof.integrityScore === 100 ? "text-green-400" : proof.integrityScore >= 80 ? "text-yellow-400" : "text-destructive"}`}>
              {proof.integrityScore}%
            </span>
          </div>
        </div>
        <div className="border-t border-border/20 pt-3 space-y-2">
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground/50 shrink-0">Input Hash</span>
            <span className="text-foreground/60 text-[10px] tracking-widest">{proof.inputHash}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground/50 shrink-0">Execution Hash</span>
            <span className="text-foreground/60 text-[10px] tracking-widest">{proof.executionHash}</span>
          </div>
        </div>
        <div className="border-t border-border/20 pt-3">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground/50">Validation Result</span>
            <span className={`font-bold text-sm flex items-center gap-2 ${isCertified ? "text-green-400" : "text-destructive"}`}>
              {isCertified ? <CheckCircle2 className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              {proof.validationResult}
            </span>
          </div>
        </div>
        <div className="border-t border-border/20 pt-3 text-center text-[10px] text-muted-foreground/30 tracking-widest uppercase">
          Certified by RES⚙NANCE Runtime v{proof.protocolVersion}
        </div>
      </div>
    </div>
  );
}

function BenchmarkValidationBadge({ validation }: { validation: BenchmarkResult["validation"] }) {
  switch (validation) {
    case "PASS":
      return <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-green-400"><CheckCircle2 className="w-3 h-3" />PASS</span>;
    case "FAIL":
      return <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-destructive"><X className="w-3 h-3" />FAIL</span>;
    case "RUNNING":
      return <span className="inline-flex items-center gap-1 text-[10px] font-mono text-primary"><Loader2 className="w-3 h-3 animate-spin" />RUNNING</span>;
    default:
      return <span className="text-[10px] font-mono text-muted-foreground/40">—</span>;
  }
}

function BenchmarkTable({ results }: { results: BenchmarkResult[] }) {
  return (
    <div className="bg-black/40 border border-border/40 rounded-xl overflow-hidden" data-testid="benchmark-table">
      <div className="px-4 py-3 bg-black/30 border-b border-border/30 flex items-center gap-2">
        <BarChart3 className="w-4 h-4 text-primary/70" />
        <span className="text-xs font-mono font-bold text-primary/80 uppercase tracking-widest">Protocol Benchmark</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs font-mono">
          <thead>
            <tr className="border-b border-border/20 text-muted-foreground/40 uppercase text-[9px] tracking-widest">
              <th className="text-left px-4 py-2.5">Provider</th>
              <th className="text-center px-4 py-2.5">Validation</th>
              <th className="text-center px-4 py-2.5">Retries</th>
              <th className="text-center px-4 py-2.5">Hardlocks</th>
              <th className="text-center px-4 py-2.5">Integrity</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r, idx) => {
              const isRunning = r.status === "running" || r.status === "pending";
              const scoreColor = r.integrityScore === 100 ? "text-green-400"
                : r.integrityScore >= 80 ? "text-yellow-400"
                : r.integrityScore > 0 ? "text-orange-400"
                : r.status === "pending" ? "text-muted-foreground/30"
                : "text-destructive";
              return (
                <tr key={r.provider}
                  className={`border-b border-border/10 transition-colors ${isRunning ? "opacity-60" : ""}`}
                  data-testid={`benchmark-row-${idx}`}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {isRunning ? <Loader2 className="w-3 h-3 text-primary animate-spin shrink-0" />
                        : r.validation === "PASS" ? <CheckCircle2 className="w-3 h-3 text-green-400 shrink-0" />
                        : <Lock className="w-3 h-3 text-destructive shrink-0" />}
                      <span className="text-foreground/80">{BENCHMARK_PROVIDER_LABELS[r.provider] || r.provider}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <BenchmarkValidationBadge validation={r.validation} />
                  </td>
                  <td className="px-4 py-3 text-center text-foreground/60">
                    {r.status === "pending" ? <span className="text-muted-foreground/30">—</span> : r.retries}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {r.status === "pending" ? <span className="text-muted-foreground/30">—</span>
                      : r.hardlocks > 0 ? <span className="text-destructive font-bold">{r.hardlocks} ⚑</span>
                      : <span className="text-green-400/70">0</span>}
                  </td>
                  <td className={`px-4 py-3 text-center font-bold ${scoreColor}`}>
                    {r.status === "pending" ? "—"
                      : isRunning ? `${r.integrityScore}%...`
                      : `${r.integrityScore}%`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Main Component ───────────────────────────────────────────────────────────

const DEFAULT_TIMELINE: TimelineStage[] = [
  { name: "Input Received", state: "complete" },
  { name: "Protocol Runtime", state: "processing" },
  { name: "AI Generation", state: "pending" },
  { name: "Validation Layer", state: "pending" },
  { name: "Integrity Check", state: "pending" },
  { name: "Output Approval", state: "pending" },
];

export default function PublicHome() {
  const [mode, setMode] = useState<AppMode>("comparison");
  const [input, setInput] = useState("");
  const [provider, setProvider] = useState("openai");
  const [runState, setRunState] = useState<RunState>("idle");
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showProof, setShowProof] = useState(false);
  const [benchmarkId, setBenchmarkId] = useState<string | null>(null);
  const [benchmarkResults, setBenchmarkResults] = useState<BenchmarkResult[]>([]);
  const [benchmarkDone, setBenchmarkDone] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const benchPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = () => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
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
        if (data.status === "completed") { setRunState("completed"); stopPolling(); }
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
        if (data.allDone) {
          setBenchmarkDone(true);
          setRunState("completed");
          stopPolling();
        }
      } catch { }
    };
    poll();
    benchPollRef.current = setInterval(poll, 2000);
  };

  const handleRunComparison = async () => {
    if (!input.trim()) return;
    setRunState("running");
    setStatus(null);
    setShowProof(false);
    setError(null);
    stopPolling();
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
      setRunState("error");
      setError(err.message);
    }
  };

  const handleRunBenchmark = async () => {
    if (!input.trim()) return;
    setRunState("running");
    setBenchmarkResults([
      { provider: "openai", status: "pending", retries: 0, hardlocks: 0, integrityScore: 0, validation: "PENDING" },
      { provider: "anthropic", status: "pending", retries: 0, hardlocks: 0, integrityScore: 0, validation: "PENDING" },
      { provider: "gemini", status: "pending", retries: 0, hardlocks: 0, integrityScore: 0, validation: "PENDING" },
    ]);
    setBenchmarkDone(false);
    setError(null);
    stopPolling();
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
      setRunState("error");
      setError(err.message);
    }
  };

  const handleReset = () => {
    stopPolling();
    setRunState("idle");
    setStatus(null);
    setSessionId(null);
    setError(null);
    setShowProof(false);
    setBenchmarkId(null);
    setBenchmarkResults([]);
    setBenchmarkDone(false);
    setInput("");
  };

  const completedCount = status?.completedCount || 0;
  const timeline = status?.timeline || DEFAULT_TIMELINE;
  const isFinished = runState === "completed" || runState === "hardlocked";
  const benchmarkRunning = runState === "running" && mode === "benchmark";
  const benchmarkRunningCount = benchmarkResults.filter(r => r.status === "running").length;

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Top bar */}
      <div className="w-full border-b border-border/30 bg-black/40 backdrop-blur-md sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-6 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-primary/20 border border-primary/50 flex items-center justify-center shadow-[0_0_15px_rgba(59,130,246,0.3)]">
              <Cog className="w-4 h-4 text-primary" />
            </div>
            <div>
              <div className="flex items-baseline gap-0.5">
                <span className="font-bold tracking-widest text-sm">RES</span>
                <Cog className="w-3 h-3 text-primary -mt-1" />
                <span className="font-bold tracking-widest text-sm">NANCE</span>
              </div>
              <div className="text-[9px] font-mono text-muted-foreground/60 tracking-widest leading-none">ENFORCEMENT ENGINE v1.1</div>
            </div>
          </div>
          <div className="flex items-center gap-3 text-[10px] font-mono">
            <div className="flex items-center gap-1.5">
              <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
              <span className="text-green-400">OPERATIONAL</span>
            </div>
            <div className="hidden sm:flex items-center gap-1.5 text-muted-foreground/50">
              <Shield className="w-3 h-3" />
              <span>S0: ACTIVE</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main */}
      <div className="flex-1 w-full max-w-5xl mx-auto px-4 md:px-6 py-8 flex flex-col gap-6">

        {/* Hero — idle only */}
        {runState === "idle" && (
          <div className="text-center space-y-3">
            <div className="inline-flex items-center gap-2 text-[10px] font-mono text-primary/70 border border-primary/20 bg-primary/5 px-3 py-1.5 rounded-full">
              <Zap className="w-3 h-3" />
              21-PHASE ENFORCEMENT PROTOCOL — SEE THE DIFFERENCE
            </div>
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight bg-gradient-to-r from-white to-white/60 bg-clip-text text-transparent">
              AI Response Comparison
            </h1>
            <p className="text-muted-foreground max-w-xl mx-auto text-sm leading-relaxed">
              Submit content and see how standard AI and the RESONANCE protocol-validated engine produce measurably different, verifiable outputs.
            </p>
          </div>
        )}

        {/* Input form — idle only */}
        {runState === "idle" && (
          <div className="space-y-3">
            {/* Mode toggle */}
            <div className="flex gap-1 p-1 bg-black/40 border border-border/30 rounded-lg w-fit">
              <button
                data-testid="mode-comparison"
                onClick={() => setMode("comparison")}
                className={`px-4 py-1.5 text-xs font-mono rounded-md transition-all duration-200 flex items-center gap-1.5 ${mode === "comparison" ? "bg-primary text-white shadow-md" : "text-muted-foreground/60 hover:text-muted-foreground"}`}>
                <Zap className="w-3 h-3" /> Comparison
              </button>
              <button
                data-testid="mode-benchmark"
                onClick={() => setMode("benchmark")}
                className={`px-4 py-1.5 text-xs font-mono rounded-md transition-all duration-200 flex items-center gap-1.5 ${mode === "benchmark" ? "bg-primary text-white shadow-md" : "text-muted-foreground/60 hover:text-muted-foreground"}`}>
                <BarChart3 className="w-3 h-3" /> Benchmark
              </button>
            </div>

            <Textarea
              data-testid="input-subject"
              placeholder={mode === "benchmark"
                ? "Enter content for multi-provider benchmark..."
                : "Enter content, subject matter, or description for analysis..."}
              value={input}
              onChange={e => setInput(e.target.value)}
              className="resize-none h-28 bg-black/50 border-border/50 font-mono text-sm focus-visible:ring-primary/50 rounded-xl"
            />

            <div className="flex gap-3 items-center">
              {mode === "comparison" && (
                <Select value={provider} onValueChange={setProvider}>
                  <SelectTrigger className="bg-black/50 border-border/50 w-40" data-testid="select-provider">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROVIDERS.map(p => (
                      <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {mode === "benchmark" && (
                <div className="flex items-center gap-2 text-[10px] font-mono text-muted-foreground/50 bg-black/30 border border-border/30 px-3 py-2 rounded-lg">
                  <BarChart3 className="w-3 h-3" />
                  Testing: OpenAI · Claude · Gemini
                </div>
              )}
              <Button
                data-testid="button-run-protocol"
                onClick={mode === "comparison" ? handleRunComparison : handleRunBenchmark}
                disabled={!input.trim()}
                className="flex-1 shadow-lg shadow-primary/20 bg-primary hover:bg-primary/90 font-mono tracking-wider">
                {mode === "benchmark" ? <><BarChart3 className="w-4 h-4 mr-2" />RUN BENCHMARK</> : <><Zap className="w-4 h-4 mr-2" />RUN COMPARISON</>}
              </Button>
            </div>

            {mode === "benchmark" && (
              <p className="text-xs text-muted-foreground/40 font-mono">
                Runs the same 21-phase protocol against OpenAI, Claude, and Gemini simultaneously. Results show how each model behaves under enforcement.
              </p>
            )}
          </div>
        )}

        {/* ── COMPARISON MODE RESULTS ────────────────────────────────── */}
        {(runState === "running" || runState === "completed" || runState === "hardlocked") && mode === "comparison" && (
          <div className="space-y-5 animate-in fade-in duration-300">
            {/* Pipeline */}
            <div className="bg-black/40 border border-border/40 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="text-muted-foreground uppercase tracking-wider">Execution Pipeline</span>
                <div className="flex items-center gap-2">
                  {runState === "running" && status?.hasRetried && (
                    <span className="text-yellow-400 flex items-center gap-1"><RefreshCw className="w-2.5 h-2.5" />Retrying Output...</span>
                  )}
                  <span className="text-muted-foreground/50">{completedCount}/{TOTAL_PHASES} phases</span>
                </div>
              </div>
              <Timeline stages={timeline} />
              {runState === "running" && (
                <div className="h-1 bg-black/50 rounded-full overflow-hidden">
                  <div className="h-full bg-primary rounded-full transition-all duration-700" style={{ width: `${(completedCount / TOTAL_PHASES) * 100}%` }} data-testid="progress-bar" />
                </div>
              )}
            </div>

            {/* Hardlock alert */}
            {runState === "hardlocked" && (
              <div className="p-4 rounded-xl bg-red-950/20 border border-destructive/30 flex items-start gap-3">
                <Lock className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-destructive font-mono text-sm">EXECUTION HALTED — PROTOCOL HARDLOCK TRIGGERED</div>
                  <div className="text-sm text-muted-foreground mt-1">Output blocked by protocol validation.</div>
                </div>
              </div>
            )}

            {/* Comparison panels */}
            <div className="space-y-3">
              <h2 className="text-xs font-mono uppercase text-muted-foreground tracking-widest text-center">AI Response Comparison</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Standard AI */}
                <div className="flex flex-col bg-black/40 border border-border/40 rounded-xl overflow-hidden" data-testid="panel-standard-ai">
                  <div className="px-4 py-2.5 bg-black/30 border-b border-border/30 flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-muted-foreground/40" />
                      <span className="text-xs font-mono font-bold text-muted-foreground">Standard AI</span>
                    </div>
                    <span className="text-[9px] font-mono text-muted-foreground/40 uppercase">Unvalidated</span>
                  </div>
                  <div className="flex-1 p-4 min-h-[160px] flex flex-col">
                    {status?.standardLoading ? (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground/50 m-auto">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /><span className="font-mono">Generating...</span>
                      </div>
                    ) : status?.standardOutput ? (
                      <pre className="text-xs font-mono text-muted-foreground/70 whitespace-pre-wrap break-words leading-relaxed flex-1">{status.standardOutput}</pre>
                    ) : (
                      <div className="flex items-center justify-center flex-1 text-xs text-muted-foreground/30 font-mono">Awaiting response...</div>
                    )}
                    <div className="grid grid-cols-3 gap-2 mt-4">
                      {[["Speed", "Fast"], ["Structure", "Uncontrolled"], ["Validation", "None"]].map(([l, v]) => (
                        <div key={l} className="p-2 rounded bg-black/30 border border-border/20 text-center">
                          <div className="text-[9px] font-mono text-muted-foreground/50 uppercase">{l}</div>
                          <div className="text-[10px] font-mono text-muted-foreground/70 mt-0.5">{v}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* RESONANCE */}
                <div className={`flex flex-col border rounded-xl overflow-hidden transition-colors duration-500 ${runState === "hardlocked" ? "bg-red-950/10 border-destructive/30" : runState === "completed" ? "bg-primary/5 border-primary/30" : "bg-black/40 border-primary/20"}`}
                  data-testid="panel-resonance">
                  <div className={`px-4 py-2.5 border-b flex items-center justify-between shrink-0 ${runState === "hardlocked" ? "bg-red-950/20 border-destructive/20" : "bg-primary/5 border-primary/20"}`}>
                    <div className="flex items-center gap-2">
                      <Shield className="w-3 h-3 text-primary" />
                      <span className="text-xs font-mono font-bold text-primary">RES⚙NANCE Engine</span>
                    </div>
                    <StatusBadge hasRetried={status?.hasRetried || false} status={status?.status || "running"} />
                  </div>
                  <div className="flex-1 p-4 min-h-[160px] flex flex-col">
                    {runState === "hardlocked" ? (
                      <div className="flex flex-col items-center justify-center flex-1 gap-2 text-center">
                        <Lock className="w-8 h-8 text-destructive/60" />
                        <span className="text-sm font-mono text-destructive/70">Output blocked by protocol validation.</span>
                        <span className="text-xs text-muted-foreground/40">No output released.</span>
                      </div>
                    ) : runState === "completed" && status?.protocolOutput ? (
                      <pre className="text-xs font-mono text-foreground/75 whitespace-pre-wrap break-words leading-relaxed flex-1">{status.protocolOutput}</pre>
                    ) : runState === "completed" ? (
                      <div className="flex flex-col items-center justify-center flex-1 gap-2">
                        <CheckCircle2 className="w-8 h-8 text-green-500/60" />
                        <span className="text-sm font-mono text-green-400/70">Output validated. All {TOTAL_PHASES} phases passed.</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center flex-1 gap-3">
                        <Loader2 className="w-5 h-5 text-primary animate-spin" />
                        <span className="text-xs font-mono text-primary/60">
                          {completedCount < 1 ? "Initializing protocol..."
                            : completedCount < 5 ? "Running early phases..."
                            : completedCount < 10 ? "Validating structure..."
                            : completedCount < 15 ? "Deep analysis in progress..."
                            : completedCount < 20 ? "Integrity checks running..."
                            : "Final output preparation..."}
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground/40">Phase {completedCount} of {TOTAL_PHASES}</span>
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-2 mt-4">
                      {[["Execution", "Controlled Runtime"], ["Validation", "Enforced"], ["Output Integrity", "Verified"]].map(([l, v]) => (
                        <div key={l} className="p-2 rounded bg-primary/5 border border-primary/20 text-center">
                          <div className="text-[9px] font-mono text-muted-foreground/50 uppercase">{l}</div>
                          <div className="text-[10px] font-mono text-primary/60 mt-0.5">{v}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Integrity score panel — shows during running and after */}
            {(runState === "running" || isFinished) && status && (
              <IntegrityScorePanel
                status={status.status}
                integrityScore={status.integrityScore ?? 0}
                hasRetried={status.hasRetried}
              />
            )}

            {/* Execution proof — shows button when finished, expands to proof panel */}
            {isFinished && status?.proof && (
              <div className="space-y-3">
                {!showProof ? (
                  <Button
                    data-testid="button-view-proof"
                    onClick={() => setShowProof(true)}
                    variant="outline"
                    className="w-full border-border/40 text-muted-foreground/60 hover:text-foreground hover:border-primary/40 font-mono text-xs">
                    <FileText className="w-4 h-4 mr-2" />
                    View Execution Proof
                  </Button>
                ) : (
                  <ProofPanel proof={status.proof} onClose={() => setShowProof(false)} />
                )}
              </div>
            )}

            {/* Run again */}
            {isFinished && (
              <Button data-testid="button-run-again" onClick={handleReset} variant="outline" className="w-full">
                Run Another Comparison
              </Button>
            )}
          </div>
        )}

        {/* ── BENCHMARK MODE RESULTS ──────────────────────────────────── */}
        {(runState === "running" || runState === "completed" || runState === "hardlocked") && mode === "benchmark" && (
          <div className="space-y-5 animate-in fade-in duration-300">
            {/* Status header */}
            <div className="bg-black/40 border border-border/40 rounded-xl p-4 flex items-center justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-mono font-bold">
                  <BarChart3 className="w-4 h-4 text-primary" />
                  Protocol Benchmark
                </div>
                <div className="text-xs text-muted-foreground/50 font-mono">
                  Running same 21-phase protocol against all providers simultaneously
                </div>
              </div>
              <div className="text-right">
                {!benchmarkDone ? (
                  <div className="flex items-center gap-2 text-[10px] font-mono text-primary">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    {benchmarkRunningCount > 0 ? `${benchmarkRunningCount} running` : "Initializing..."}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-green-400">
                    <CheckCircle2 className="w-3 h-3" /> Complete
                  </div>
                )}
              </div>
            </div>

            {/* Benchmark table */}
            {benchmarkResults.length > 0 && (
              <BenchmarkTable results={benchmarkResults} />
            )}

            {/* Run again */}
            {benchmarkDone && (
              <Button data-testid="button-run-again" onClick={handleReset} variant="outline" className="w-full">
                Run Another Benchmark
              </Button>
            )}
          </div>
        )}

        {/* Error state */}
        {runState === "error" && (
          <div className="space-y-4 animate-in fade-in duration-300">
            <div className="p-5 rounded-xl bg-yellow-950/20 border border-yellow-500/30 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-yellow-500 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-bold text-yellow-400 mb-1">Connection Error</div>
                <div className="text-xs text-muted-foreground">{error || "Unable to connect to enforcement engine."}</div>
              </div>
            </div>
            <Button onClick={handleReset} variant="outline" className="w-full" data-testid="button-retry-error">Try Again</Button>
          </div>
        )}

        {/* Feature callouts — idle only */}
        {runState === "idle" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            <div className="p-4 rounded-xl bg-black/30 border border-border/30">
              <div className="text-xs font-bold text-muted-foreground/80 mb-2">Standard AI</div>
              <div className="text-xs text-muted-foreground/60 leading-relaxed">
                Generates a single, unvalidated response directly from the model. No structure enforcement, no retry logic, no integrity checking.
              </div>
            </div>
            <div className="p-4 rounded-xl bg-black/30 border border-border/30 text-center flex items-center justify-center">
              <div>
                <div className="text-2xl font-bold text-primary/40 font-mono">VS</div>
                <div className="text-[9px] font-mono text-muted-foreground/30 mt-1 uppercase tracking-widest">The Difference</div>
              </div>
            </div>
            <div className="p-4 rounded-xl bg-primary/5 border border-primary/20">
              <div className="text-xs font-bold text-primary/80 mb-2">RES⚙NANCE Protocol</div>
              <div className="text-xs text-muted-foreground/60 leading-relaxed">
                Runs a structured 21-phase enforcement sequence. Every output is validated, retried if needed, and hardlocked if integrity cannot be guaranteed.
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="w-full border-t border-border/20 py-3">
        <div className="max-w-5xl mx-auto px-6 flex items-center justify-between text-[9px] font-mono text-muted-foreground/30">
          <span>RESONANCE ENFORCEMENT ENGINE v1.1</span>
          <span>SECTION 0: ACTIVE — 21-PHASE PROTOCOL</span>
        </div>
      </div>
    </div>
  );
}
