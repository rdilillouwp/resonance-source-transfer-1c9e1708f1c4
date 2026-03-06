import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, CheckCircle2, Lock, AlertCircle, Cog, Zap, RefreshCw, ChevronRight, Shield } from "lucide-react";

const TOTAL_PHASES = 21;

const PROVIDERS = [
  { value: "openai", label: "OpenAI" },
  { value: "anthropic", label: "Claude" },
  { value: "gemini", label: "Gemini" },
];

type RunState = "idle" | "running" | "completed" | "hardlocked" | "error";
type StageState = "pending" | "processing" | "complete" | "retry" | "hardlock";

interface TimelineStage {
  name: string;
  state: StageState;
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
}

function StageIcon({ state }: { state: StageState }) {
  switch (state) {
    case "complete":
      return <CheckCircle2 className="w-4 h-4 text-green-400 shrink-0" />;
    case "processing":
      return <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" />;
    case "retry":
      return <RefreshCw className="w-4 h-4 text-yellow-400 animate-spin shrink-0" />;
    case "hardlock":
      return <Lock className="w-4 h-4 text-destructive shrink-0" />;
    default:
      return <div className="w-4 h-4 rounded-full border border-border/40 shrink-0" />;
  }
}

function stageBorderColor(state: StageState): string {
  switch (state) {
    case "complete": return "border-green-500/40 bg-green-950/20";
    case "processing": return "border-primary/40 bg-primary/10";
    case "retry": return "border-yellow-500/40 bg-yellow-950/20";
    case "hardlock": return "border-destructive/40 bg-red-950/20";
    default: return "border-border/20 bg-black/20";
  }
}

function Timeline({ stages }: { stages: TimelineStage[] }) {
  return (
    <div className="w-full overflow-x-auto pb-2">
      <div className="flex items-center gap-0 min-w-max mx-auto">
        {stages.map((stage, idx) => (
          <div key={stage.name} className="flex items-center">
            <div
              className={`flex items-center gap-2 px-3 py-2 rounded-lg border transition-all duration-500 ${stageBorderColor(stage.state)}`}
              data-testid={`timeline-stage-${idx + 1}`}
            >
              <StageIcon state={stage.state} />
              <span className={`text-xs font-mono whitespace-nowrap transition-colors duration-300 ${
                stage.state === "complete" ? "text-green-300/80"
                  : stage.state === "processing" ? "text-primary"
                  : stage.state === "retry" ? "text-yellow-300/80"
                  : stage.state === "hardlock" ? "text-destructive"
                  : "text-muted-foreground/40"
              }`}>
                {stage.name}
              </span>
            </div>
            {idx < stages.length - 1 && (
              <ChevronRight className={`w-4 h-4 mx-1 shrink-0 transition-colors duration-300 ${
                stage.state === "complete" ? "text-green-500/40" : "text-border/30"
              }`} />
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
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-red-950/40 border border-destructive/40 text-destructive">
        <Lock className="w-2.5 h-2.5" />
        HARDLOCK TRIGGERED
      </div>
    );
  }
  if (status === "completed" && hasRetried) {
    return (
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-yellow-950/30 border border-yellow-500/40 text-yellow-400">
        <RefreshCw className="w-2.5 h-2.5" />
        RETRY APPLIED — VALIDATED
      </div>
    );
  }
  if (status === "completed") {
    return (
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-green-950/30 border border-green-500/40 text-green-400">
        <CheckCircle2 className="w-2.5 h-2.5" />
        PROTOCOL VALIDATED
      </div>
    );
  }
  return (
    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-primary/10 border border-primary/30 text-primary">
      <Loader2 className="w-2.5 h-2.5 animate-spin" />
      EXECUTING
    </div>
  );
}

function InfoBox({ type }: { type: "standard" | "resonance" }) {
  if (type === "standard") {
    return (
      <div className="grid grid-cols-3 gap-2 mt-4">
        {[
          { label: "Speed", value: "Fast" },
          { label: "Structure", value: "Uncontrolled" },
          { label: "Validation", value: "None" },
        ].map(item => (
          <div key={item.label} className="p-2 rounded bg-black/30 border border-border/20 text-center">
            <div className="text-[9px] font-mono text-muted-foreground/50 uppercase">{item.label}</div>
            <div className="text-[10px] font-mono text-muted-foreground/70 mt-0.5">{item.value}</div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-3 gap-2 mt-4">
      {[
        { label: "Execution", value: "Multi-Phase" },
        { label: "Validation", value: "Enforced" },
        { label: "Output Integrity", value: "Verified" },
      ].map(item => (
        <div key={item.label} className="p-2 rounded bg-primary/5 border border-primary/20 text-center">
          <div className="text-[9px] font-mono text-muted-foreground/50 uppercase">{item.label}</div>
          <div className="text-[10px] font-mono text-primary/60 mt-0.5">{item.value}</div>
        </div>
      ))}
    </div>
  );
}

export default function PublicHome() {
  const [input, setInput] = useState("");
  const [provider, setProvider] = useState("openai");
  const [runState, setRunState] = useState<RunState>("idle");
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopPolling();
  }, []);

  const startPolling = (sid: number) => {
    const poll = async () => {
      try {
        const res = await fetch(`/api/public/status/${sid}`);
        if (!res.ok) return;
        const data: PublicStatus = await res.json();
        setStatus(data);

        if (data.status === "completed") {
          setRunState("completed");
          stopPolling();
        } else if (data.status === "hardlocked") {
          setRunState("hardlocked");
          stopPolling();
        }
      } catch {
        // silently continue polling
      }
    };

    poll();
    pollRef.current = setInterval(poll, 2000);
  };

  const handleRun = async () => {
    if (!input.trim()) return;

    setRunState("running");
    setStatus(null);
    setError(null);
    setSessionId(null);
    stopPolling();

    try {
      const res = await fetch("/api/public/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: input.trim(), provider }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Failed to start protocol");
      }

      const data = await res.json();
      setSessionId(data.sessionId);
      startPolling(data.sessionId);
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
    setInput("");
  };

  const completedCount = status?.completedCount || 0;
  const defaultTimeline: TimelineStage[] = [
    { name: "Input Received", state: "complete" },
    { name: "Protocol Processing", state: "processing" },
    { name: "AI Generation", state: "pending" },
    { name: "Validation", state: "pending" },
    { name: "Integrity Check", state: "pending" },
    { name: "Output Approval", state: "pending" },
  ];
  const timeline = status?.timeline || defaultTimeline;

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

      {/* Main content */}
      <div className="flex-1 w-full max-w-5xl mx-auto px-4 md:px-6 py-8 flex flex-col gap-6">
        {/* Hero — only on idle */}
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
              Submit content and see side-by-side how standard AI and the RESONANCE protocol-validated engine produce fundamentally different outputs.
            </p>
          </div>
        )}

        {/* Input form — always visible unless running */}
        {runState === "idle" && (
          <div className="space-y-3">
            <Textarea
              data-testid="input-subject"
              placeholder="Enter content, subject matter, or description for analysis..."
              value={input}
              onChange={e => setInput(e.target.value)}
              className="resize-none h-28 bg-black/50 border-border/50 font-mono text-sm focus-visible:ring-primary/50 rounded-xl"
            />
            <div className="flex gap-3 items-center">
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
              <Button
                data-testid="button-run-protocol"
                onClick={handleRun}
                disabled={!input.trim()}
                className="flex-1 hover-elevate shadow-lg shadow-primary/20 bg-primary hover:bg-primary/90 font-mono tracking-wider"
              >
                <Zap className="w-4 h-4 mr-2" />
                RUN COMPARISON
              </Button>
            </div>
          </div>
        )}

        {/* Running / Completed / Hardlocked state */}
        {(runState === "running" || runState === "completed" || runState === "hardlocked") && (
          <div className="space-y-5 animate-in fade-in duration-300">
            {/* Timeline */}
            <div className="bg-black/40 border border-border/40 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="text-muted-foreground uppercase tracking-wider">Execution Pipeline</span>
                <div className="flex items-center gap-2">
                  {runState === "running" && status?.hasRetried && (
                    <span className="text-yellow-400 flex items-center gap-1">
                      <RefreshCw className="w-2.5 h-2.5" />
                      Retrying Output...
                    </span>
                  )}
                  <span className="text-muted-foreground/50">
                    {completedCount}/{TOTAL_PHASES} phases
                  </span>
                </div>
              </div>
              <Timeline stages={timeline} />
              {runState === "running" && (
                <div className="h-1 bg-black/50 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-700"
                    style={{ width: `${(completedCount / TOTAL_PHASES) * 100}%` }}
                    data-testid="progress-bar"
                  />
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
              <h2 className="text-xs font-mono uppercase text-muted-foreground tracking-widest text-center">AI RESPONSE COMPARISON</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Left: Standard AI */}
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
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span className="font-mono">Generating...</span>
                      </div>
                    ) : status?.standardOutput ? (
                      <pre className="text-xs font-mono text-muted-foreground/70 whitespace-pre-wrap break-words leading-relaxed flex-1">
                        {status.standardOutput}
                      </pre>
                    ) : (
                      <div className="flex items-center justify-center flex-1 text-xs text-muted-foreground/30 font-mono">
                        Awaiting response...
                      </div>
                    )}
                    <InfoBox type="standard" />
                  </div>
                </div>

                {/* Right: RESONANCE Engine */}
                <div className={`flex flex-col border rounded-xl overflow-hidden transition-colors duration-500 ${
                  runState === "hardlocked"
                    ? "bg-red-950/10 border-destructive/30"
                    : runState === "completed"
                    ? "bg-primary/5 border-primary/30"
                    : "bg-black/40 border-primary/20"
                }`} data-testid="panel-resonance">
                  <div className={`px-4 py-2.5 border-b flex items-center justify-between shrink-0 ${
                    runState === "hardlocked" ? "bg-red-950/20 border-destructive/20" : "bg-primary/5 border-primary/20"
                  }`}>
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
                      <pre className="text-xs font-mono text-foreground/75 whitespace-pre-wrap break-words leading-relaxed flex-1">
                        {status.protocolOutput}
                      </pre>
                    ) : runState === "completed" ? (
                      <div className="flex flex-col items-center justify-center flex-1 gap-2">
                        <CheckCircle2 className="w-8 h-8 text-green-500/60" />
                        <span className="text-sm font-mono text-green-400/70">Output validated. All {TOTAL_PHASES} phases passed.</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center flex-1 gap-3">
                        <div className="flex flex-col items-center gap-2">
                          <Loader2 className="w-5 h-5 text-primary animate-spin" />
                          <span className="text-xs font-mono text-primary/60">
                            {completedCount < 1 ? "Initializing protocol..."
                              : completedCount < 5 ? "Running early phases..."
                              : completedCount < 10 ? "Validating structure..."
                              : completedCount < 15 ? "Deep analysis in progress..."
                              : completedCount < 20 ? "Integrity checks running..."
                              : "Final output preparation..."}
                          </span>
                          <span className="text-[10px] font-mono text-muted-foreground/40">
                            Phase {completedCount} of {TOTAL_PHASES} complete
                          </span>
                        </div>
                      </div>
                    )}
                    <InfoBox type="resonance" />
                  </div>
                </div>
              </div>
            </div>

            {/* Run again button */}
            {(runState === "completed" || runState === "hardlocked") && (
              <Button
                data-testid="button-run-again"
                onClick={handleReset}
                variant="outline"
                className="w-full"
              >
                Run Another Comparison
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
            <Button onClick={handleReset} variant="outline" className="w-full" data-testid="button-retry-error">
              Try Again
            </Button>
          </div>
        )}

        {/* Feature callouts — only on idle */}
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
