import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, CheckCircle2, Lock, AlertCircle, Cog, Zap } from "lucide-react";

const TOTAL_PHASES = 21;

const PROVIDERS = [
  { value: "openai", label: "OpenAI" },
  { value: "anthropic", label: "Claude" },
  { value: "gemini", label: "Gemini" },
];

type RunState = "idle" | "running" | "completed" | "hardlocked" | "error";

interface PublicStatus {
  status: "running" | "completed" | "hardlocked";
  currentPhase: number;
  totalPhases: number;
  completedPhases: number[];
  output?: string;
  hardlockMessage?: string;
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

    poll(); // immediate first poll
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

  const completedCount = status?.completedPhases?.length || 0;
  const currentPhase = status?.currentPhase || 0;

  return (
    <div className="min-h-screen bg-background flex flex-col items-center">
      {/* Top bar */}
      <div className="w-full border-b border-border/30 bg-black/40 backdrop-blur-md">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-primary/20 border border-primary/50 flex items-center justify-center shadow-[0_0_15px_rgba(59,130,246,0.3)]">
              <Cog className="w-4 h-4 text-primary" />
            </div>
            <div>
              <div className="flex items-baseline gap-1">
                <span className="font-bold tracking-widest text-sm">RES</span>
                <Cog className="w-3 h-3 text-primary inline -mx-0.5 -mt-1" />
                <span className="font-bold tracking-widest text-sm">NANCE</span>
              </div>
              <div className="text-[9px] font-mono text-muted-foreground tracking-widest leading-none">ENFORCEMENT ENGINE</div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[10px] font-mono">
            <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
            <span className="text-green-400">OPERATIONAL</span>
            <span className="text-muted-foreground/50 mx-1">|</span>
            <span className="text-muted-foreground/60">v1.1</span>
          </div>
        </div>
      </div>

      {/* Main content */}
      <div className="flex-1 w-full max-w-3xl mx-auto px-6 py-12 flex flex-col gap-8">
        {/* Hero */}
        {runState === "idle" && (
          <div className="text-center space-y-3 mb-4">
            <div className="inline-flex items-center gap-2 text-[10px] font-mono text-primary/70 border border-primary/20 bg-primary/5 px-3 py-1.5 rounded-full">
              <Zap className="w-3 h-3" />
              PROTOCOL v1.1 — 21-PHASE ENFORCEMENT
            </div>
            <h1 className="text-4xl font-bold tracking-tight bg-gradient-to-r from-white to-white/60 bg-clip-text text-transparent">
              Controlled AI Analysis
            </h1>
            <p className="text-muted-foreground text-lg max-w-xl mx-auto leading-relaxed">
              Submit content for structured multi-phase protocol analysis. Every output is validated, enforced, and delivered with full integrity assurance.
            </p>
          </div>
        )}

        {/* Input area — only show when idle */}
        {runState === "idle" && (
          <div className="space-y-4">
            <div className="relative">
              <Textarea
                data-testid="input-subject"
                placeholder="Enter your content, subject matter, or image description for protocol analysis..."
                value={input}
                onChange={e => setInput(e.target.value)}
                className="resize-none h-36 bg-black/50 border-border/50 font-mono text-sm focus-visible:ring-primary/50 rounded-xl"
              />
              <div className="absolute bottom-3 right-3 text-[10px] font-mono text-muted-foreground/40">
                {input.length} chars
              </div>
            </div>

            <div className="flex gap-3">
              <Select value={provider} onValueChange={setProvider}>
                <SelectTrigger className="bg-black/50 border-border/50 w-48" data-testid="select-provider">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROVIDERS.map(p => (
                    <SelectItem key={p.value} value={p.value} data-testid={`option-${p.value}`}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                data-testid="button-run-protocol"
                onClick={handleRun}
                disabled={!input.trim()}
                className="flex-1 hover-elevate shadow-lg shadow-primary/20 bg-primary hover:bg-primary/90 font-mono tracking-wider"
                size="lg"
              >
                <Zap className="w-4 h-4 mr-2" />
                RUN PROTOCOL
              </Button>
            </div>

            {/* Feature callouts */}
            <div className="grid grid-cols-3 gap-3 pt-4">
              {[
                { label: "21 Phases", desc: "Sequential validation" },
                { label: "Section 0", desc: "Zero tolerance enforcement" },
                { label: "Hardlock", desc: "Automatic breach detection" },
              ].map(item => (
                <div key={item.label} className="p-3 rounded-lg bg-black/30 border border-border/30 text-center">
                  <div className="text-xs font-bold text-foreground/80">{item.label}</div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">{item.desc}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Running state */}
        {runState === "running" && (
          <div className="space-y-6 animate-in fade-in duration-300">
            <div className="text-center">
              <div className="inline-flex items-center gap-3 text-sm font-mono text-primary bg-primary/10 border border-primary/20 px-4 py-2 rounded-full">
                <Loader2 className="w-4 h-4 animate-spin" />
                Protocol Processing...
              </div>
              <p className="text-sm text-muted-foreground mt-3">
                Running {TOTAL_PHASES}-phase enforcement sequence. Do not close this window.
              </p>
            </div>

            {/* Phase progress grid */}
            <div className="bg-black/40 border border-border/40 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-muted-foreground">PHASE PROGRESS</span>
                <span className="text-primary">{completedCount} / {TOTAL_PHASES}</span>
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: TOTAL_PHASES }, (_, i) => {
                  const phaseNum = i + 1;
                  const isDone = status?.completedPhases?.includes(phaseNum);
                  const isRunning = !isDone && phaseNum === currentPhase;

                  return (
                    <div
                      key={i}
                      data-testid={`phase-indicator-${phaseNum}`}
                      className={`h-8 rounded flex items-center justify-center text-[10px] font-mono font-bold transition-all duration-500 ${
                        isDone ? "bg-green-500/20 border border-green-500/50 text-green-400"
                          : isRunning ? "bg-primary/20 border border-primary/50 text-primary animate-pulse"
                          : "bg-black/30 border border-border/30 text-muted-foreground/30"
                      }`}
                    >
                      {isDone ? <CheckCircle2 className="w-3 h-3" /> : phaseNum}
                    </div>
                  );
                })}
              </div>

              {/* Progress bar */}
              <div className="space-y-1.5">
                <div className="h-1.5 bg-black/50 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-700"
                    style={{ width: `${(completedCount / TOTAL_PHASES) * 100}%` }}
                  />
                </div>
                <div className="text-[10px] font-mono text-muted-foreground text-center">
                  {Math.round((completedCount / TOTAL_PHASES) * 100)}% complete
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Completed state */}
        {runState === "completed" && (
          <div className="space-y-6 animate-in fade-in duration-300">
            <div className="p-6 rounded-xl bg-green-950/20 border border-green-500/30 text-center">
              <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto mb-3" />
              <div className="text-xl font-bold text-green-400 font-mono mb-1">VALIDATED</div>
              <div className="text-xs font-mono text-green-400/60">All {TOTAL_PHASES} phases completed. Output integrity confirmed.</div>
            </div>

            {status?.output && (
              <div className="bg-black/50 border border-border/40 rounded-xl overflow-hidden">
                <div className="px-4 py-2 bg-black/40 border-b border-border/30 flex items-center justify-between">
                  <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Final Output</span>
                  <div className="flex items-center gap-2 text-[10px] font-mono text-green-400/60">
                    <CheckCircle2 className="w-3 h-3" />
                    VALIDATED
                  </div>
                </div>
                <div className="p-4 max-h-[400px] overflow-auto">
                  <pre className="text-sm font-mono text-foreground/80 whitespace-pre-wrap break-words">
                    {status.output}
                  </pre>
                </div>
              </div>
            )}

            <Button
              data-testid="button-run-again"
              onClick={handleReset}
              variant="outline"
              className="w-full"
            >
              Run Another Analysis
            </Button>
          </div>
        )}

        {/* Hardlocked state */}
        {runState === "hardlocked" && (
          <div className="space-y-6 animate-in fade-in duration-300">
            <div className="p-6 rounded-xl bg-red-950/20 border border-destructive/30 text-center">
              <Lock className="w-12 h-12 text-destructive mx-auto mb-3" />
              <div className="text-xl font-bold text-destructive font-mono mb-1">HARDLOCKED</div>
              <div className="text-sm text-muted-foreground mt-2">
                Output blocked by protocol validation.
              </div>
              <div className="text-xs text-muted-foreground/60 mt-1">
                The submitted content triggered a breach condition. Please revise your input and try again.
              </div>
            </div>

            <Button
              data-testid="button-run-again-locked"
              onClick={handleReset}
              variant="outline"
              className="w-full border-destructive/30 hover:border-destructive/60"
            >
              Try Again
            </Button>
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
      </div>

      {/* Footer */}
      <div className="w-full border-t border-border/20 py-4">
        <div className="max-w-3xl mx-auto px-6 flex items-center justify-between text-[10px] font-mono text-muted-foreground/40">
          <span>RESONANCE ENFORCEMENT ENGINE v1.1</span>
          <span>SECTION 0: ACTIVE</span>
        </div>
      </div>
    </div>
  );
}
