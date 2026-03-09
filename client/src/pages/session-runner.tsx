import { useState } from "react";
import { useParams, Link } from "wouter";
import { useSession, useExecuteSession, usePhaseExecutions } from "@/hooks/use-sessions";
import { useProtocol } from "@/hooks/use-protocols";
import { useLogs } from "@/hooks/use-logs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Loader2, Terminal, PlayCircle, AlertCircle, ArrowLeft, Shield, Check, X, RefreshCw, ChevronDown, ChevronRight, Lock, Activity, FileText, AlertTriangle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/status-badge";
import { format, formatDistanceToNow } from "date-fns";

const ROMAN_NUMERALS = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII","XIII","XIV","XV","XVI","XVII","XVIII","XIX","XX","XXI"];

const PHASE_NAMES = [
  "Literal Observation",
  "Symbolic Parsing",
  "Emotional Tone Mapping",
  "Legal Risk Tiering",
  "Output Correction Layer",
  "Identity Tiering",
  "Output Construction",
  "Platform Risk Mitigation",
  "Tag Reporting",
  "Affiliate Prompts",
  "Bundle Construction",
  "Marketing Voice",
  "Placeholder Handling",
  "SEO Construction",
  "Suppression Risk",
  "Symbolic Variants",
  "Emotional Defense",
  "Cross-Platform Mapping",
  "Integrity Pre-Compilation",
  "Final Integrity Audit",
  "Final Output Delivery",
];

function PhaseStatusIcon({ status }: { status: string }) {
  switch (status) {
    case "passed": return <Check className="w-3 h-3 text-green-500" />;
    case "hardlocked": return <Lock className="w-3 h-3 text-red-500" />;
    case "executing":
    case "retrying": return <RefreshCw className="w-3 h-3 text-yellow-500 animate-spin" />;
    case "failed": return <X className="w-3 h-3 text-red-400" />;
    default: return null;
  }
}

function PhaseStatusColor(status: string): string {
  switch (status) {
    case "passed": return "border-l-green-500/70 bg-green-950/10";
    case "hardlocked": return "border-l-red-500/70 bg-red-950/10";
    case "executing":
    case "retrying": return "border-l-yellow-500/70 bg-yellow-950/10";
    case "failed": return "border-l-red-400/70 bg-red-950/10";
    default: return "border-l-border/50";
  }
}

function ValidatorResultBlock({ validatorResults }: { validatorResults: any }) {
  if (!validatorResults?.rules) return null;
  return (
    <div className="space-y-1 mt-2">
      {validatorResults.rules.map((rule: any) => (
        <div key={rule.ruleId} className={`flex items-start gap-2 text-xs p-1.5 rounded ${rule.passed ? "bg-green-950/20 text-green-300/80" : "bg-red-950/20 text-red-300/80"}`}>
          {rule.passed ? <Check className="w-3 h-3 mt-0.5 shrink-0" /> : <X className="w-3 h-3 mt-0.5 shrink-0" />}
          <div>
            <span className="font-mono font-bold">{rule.ruleId}</span>
            {rule.message && <div className="opacity-80 mt-0.5">{rule.message}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function SessionRunner() {
  const { id } = useParams<{ id: string }>();
  const sessionId = parseInt(id || "0");

  const { data: session, isLoading: isSessionLoading } = useSession(sessionId);
  const { data: protocol, isLoading: isProtocolLoading } = useProtocol(session?.protocolId || 0);
  const { data: logs, isLoading: isLogsLoading } = useLogs(sessionId);
  const { data: phaseExecutions } = usePhaseExecutions(sessionId);

  const executeSession = useExecuteSession();
  const { toast } = useToast();
  const [input, setInput] = useState("");
  const [lastResult, setLastResult] = useState<any>(null);
  const [expandedLogs, setExpandedLogs] = useState<Set<number>>(new Set());

  if (isSessionLoading || isProtocolLoading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!session || !protocol) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-destructive" />
        <h2 className="text-xl font-bold">Session Not Found</h2>
        <Link href="/sessions"><Button variant="outline">Back to Sessions</Button></Link>
      </div>
    );
  }

  const phases = (protocol.definition as any).phases || [];
  const totalPhases = phases.length;
  const currentPhaseIndex = session.currentPhaseIndex;
  const currentPhase = phases[currentPhaseIndex];
  const isComplete = session.status === "completed";
  const isLocked = session.status === "hardlocked";
  const progressPct = totalPhases > 0 ? Math.round((currentPhaseIndex / totalPhases) * 100) : 0;

  const handleExecute = () => {
    executeSession.mutate({ id: sessionId, input }, {
      onSuccess: (data) => {
        setLastResult(data?.controllerResult);
        const result = data?.controllerResult;
        if (result?.hardlocked) {
          toast({ title: "HARDLOCK TRIGGERED", description: result.hardlockReason, variant: "destructive" });
        } else if (result?.success) {
          toast({ title: "Phase passed validation", description: result.message });
        } else {
          toast({ title: "Phase failed", description: result?.message, variant: "destructive" });
        }
        setInput("");
      },
      onError: (err) => {
        toast({ title: "Execution error", description: err.message, variant: "destructive" });
      }
    });
  };

  const toggleLog = (id: number) => {
    setExpandedLogs(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  return (
    <div className="flex flex-col gap-4 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center gap-3">
          <Link href="/sessions">
            <Button variant="ghost" size="icon" className="hover-elevate -ml-2 text-muted-foreground hover:text-foreground" data-testid="button-back-sessions">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight font-mono" data-testid="text-session-id">SES-{String(session.id).padStart(4, "0")}</h1>
              <StatusBadge status={session.status} />
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">{protocol.name} v{protocol.version}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono">
          <div className="flex items-center gap-2 bg-black/40 px-3 py-1.5 rounded-lg border border-border/50">
            <Shield className="w-3 h-3 text-primary" />
            <span className="text-primary">S0: ENFORCED</span>
          </div>
          <div className="flex items-center gap-2 bg-black/40 px-3 py-1.5 rounded-lg border border-border/50">
            <Activity className="w-3 h-3 text-blue-400" />
            <span className="text-muted-foreground">Phase</span>
            <span className="text-blue-400" data-testid="text-phase-index">{currentPhaseIndex + 1}/{totalPhases}</span>
          </div>
          <div className="flex items-center gap-2 bg-black/40 px-3 py-1.5 rounded-lg border border-border/50">
            <span className="text-muted-foreground">Engine:</span>
            <span className="text-foreground">{session.provider}</span>
          </div>
        </div>
      </div>

      {/* Progress bar */}
      <div className="space-y-1">
        <div className="flex justify-between text-xs font-mono text-muted-foreground">
          <span>Protocol Progress</span>
          <span>{progressPct}%</span>
        </div>
        <div className="h-1.5 bg-black/40 rounded-full border border-border/30 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${isLocked ? "bg-destructive" : isComplete ? "bg-green-500" : "bg-primary"}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Main content */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        {/* Phase List - Left Panel */}
        <div className="xl:col-span-1">
          <Card className="glass-panel" data-testid="card-phase-list">
            <CardHeader className="py-3 px-4 border-b border-border/50">
              <CardTitle className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Phase Sequence</CardTitle>
            </CardHeader>
            <CardContent className="p-0 max-h-[500px] overflow-auto">
              {PHASE_NAMES.map((phaseName, idx) => {
                const phaseExec = phaseExecutions?.find(pe => pe.phaseId === `phase_${idx + 1}`);
                const isCurrent = idx === currentPhaseIndex && !isComplete && !isLocked;
                const isPast = idx < currentPhaseIndex;

                return (
                  <div
                    key={idx}
                    data-testid={`row-phase-${idx + 1}`}
                    className={`flex items-center gap-2 px-3 py-2 border-b border-border/20 text-xs transition-colors
                      ${isCurrent ? "bg-primary/10 border-l-2 border-l-primary" : ""}
                      ${phaseExec ? PhaseStatusColor(phaseExec.status) + " border-l-2" : ""}
                      ${!isCurrent && !phaseExec ? "text-muted-foreground/50" : ""}
                    `}
                  >
                    <span className="font-mono w-7 shrink-0 text-muted-foreground/60">{ROMAN_NUMERALS[idx]}</span>
                    <span className={`flex-1 truncate ${isCurrent ? "text-primary font-medium" : isPast ? "text-foreground/70" : ""}`}>
                      {phaseName}
                    </span>
                    {phaseExec && <PhaseStatusIcon status={phaseExec.status} />}
                    {isCurrent && !phaseExec && <ChevronRight className="w-3 h-3 text-primary shrink-0" />}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>

        {/* Main Panel */}
        <div className="xl:col-span-4 flex flex-col gap-4">
          <Tabs defaultValue={isComplete || isLocked ? "output" : "execute"}>
            <TabsList className="bg-black/40 border border-border/50 h-9">
              <TabsTrigger value="execute" className="text-xs" data-testid="tab-execute">Execute</TabsTrigger>
              <TabsTrigger value="output" className="text-xs" data-testid="tab-output">Output</TabsTrigger>
              <TabsTrigger value="logs" className="text-xs" data-testid="tab-logs">Audit Logs</TabsTrigger>
            </TabsList>

            {/* Execute Tab */}
            <TabsContent value="execute">
              <div className="space-y-4">
                {/* Current Phase Info */}
                {currentPhase && !isComplete && !isLocked && (
                  <Card className="glass-panel border-l-4 border-l-primary" data-testid="card-current-phase">
                    <CardHeader className="pb-2 pt-4 px-4">
                      <div className="flex items-center gap-3">
                        <div className="px-2 py-1 bg-primary/20 rounded text-primary text-xs font-mono font-bold">
                          PHASE {ROMAN_NUMERALS[currentPhaseIndex]}
                        </div>
                        <CardTitle className="text-base">{currentPhase.name}</CardTitle>
                      </div>
                      <CardDescription className="text-xs mt-1">{currentPhase.description}</CardDescription>
                    </CardHeader>
                    <CardContent className="px-4 pb-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="font-mono text-muted-foreground mb-1 uppercase text-[10px]">Required Headings</p>
                          <div className="flex flex-wrap gap-1">
                            {currentPhase.requiredHeadings?.map((h: string) => (
                              <span key={h} className="px-1.5 py-0.5 bg-blue-950/30 border border-blue-900/30 rounded text-blue-300/80 font-mono text-[10px]">{h}</span>
                            ))}
                          </div>
                        </div>
                        <div>
                          <p className="font-mono text-muted-foreground mb-1 uppercase text-[10px]">Forbidden Patterns</p>
                          <div className="flex flex-wrap gap-1">
                            {currentPhase.forbiddenPatterns?.slice(0, 5).map((p: string) => (
                              <span key={p} className="px-1.5 py-0.5 bg-red-950/30 border border-red-900/30 rounded text-red-300/80 font-mono text-[10px]">{p}</span>
                            ))}
                            {(currentPhase.forbiddenPatterns?.length || 0) > 5 && (
                              <span className="text-muted-foreground/60 text-[10px]">+{currentPhase.forbiddenPatterns.length - 5} more</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {isComplete ? (
                  <Card className="glass-panel border-green-500/30">
                    <CardContent className="p-6 text-center">
                      <Check className="w-12 h-12 text-green-500 mx-auto mb-3" />
                      <p className="text-green-500 font-bold text-lg">Session Completed</p>
                      <p className="text-sm text-muted-foreground mt-1">All 21 phases completed successfully. Final output delivered.</p>
                    </CardContent>
                  </Card>
                ) : isLocked ? (
                  <Card className="glass-panel border-destructive/50" data-testid="card-hardlocked">
                    <CardContent className="p-6">
                      <div className="flex items-center gap-3 mb-3">
                        <Lock className="w-8 h-8 text-destructive" />
                        <div>
                          <p className="text-destructive font-bold text-lg">SESSION HARDLOCKED</p>
                          <p className="text-xs text-muted-foreground font-mono mt-0.5">BREACH TYPE: HARDLOCK_CONDITION_MET</p>
                        </div>
                      </div>
                      <div className="p-3 bg-destructive/10 border border-destructive/20 rounded text-xs font-mono text-destructive/80 space-y-1">
                        <p className="font-bold text-destructive">ENFORCEMENT ENGINE OUTPUT:</p>
                        <p>Session hardlocked at Phase {ROMAN_NUMERALS[currentPhaseIndex - 1] || "I"}</p>
                        <p>Manual review required. No further execution permitted.</p>
                        <p>All outputs archived. Audit log sealed.</p>
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <Card className="glass-panel" data-testid="card-execute-control">
                    <CardHeader className="py-3 px-4 border-b border-border/50">
                      <CardTitle className="text-sm font-medium flex items-center gap-2">
                        <Terminal className="w-4 h-4 text-primary" />
                        Execution Input
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 space-y-4">
                      <div className="space-y-2">
                        <label className="text-xs font-mono text-muted-foreground uppercase">Subject Input for Phase {ROMAN_NUMERALS[currentPhaseIndex]}</label>
                        <Textarea
                          data-testid="input-subject-matter"
                          placeholder="Enter subject matter for analysis (image description, product details, content description)..."
                          value={input}
                          onChange={e => setInput(e.target.value)}
                          className="resize-none h-28 bg-black/50 font-mono text-sm focus-visible:ring-primary"
                        />
                        <p className="text-[10px] text-muted-foreground font-mono">
                          Section 0 enforced. Output will be validated against {currentPhase?.requiredHeadings?.length || 0} required headings and {currentPhase?.forbiddenPatterns?.length || 0} forbidden patterns.
                        </p>
                      </div>
                      <Button
                        data-testid="button-execute-phase"
                        onClick={handleExecute}
                        disabled={executeSession.isPending}
                        className="w-full hover-elevate active-elevate shadow-lg shadow-primary/20"
                      >
                        {executeSession.isPending ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin mr-2" />
                            Executing Phase {ROMAN_NUMERALS[currentPhaseIndex]}...
                          </>
                        ) : (
                          <>
                            <PlayCircle className="w-4 h-4 mr-2" />
                            Execute Phase {ROMAN_NUMERALS[currentPhaseIndex]}: {currentPhase?.name}
                          </>
                        )}
                      </Button>
                    </CardContent>
                  </Card>
                )}

                {/* Last Result Summary */}
                {lastResult && (
                  <Card className={`glass-panel border-l-4 ${lastResult.hardlocked ? "border-l-destructive" : lastResult.success ? "border-l-green-500" : "border-l-yellow-500"}`} data-testid="card-last-result">
                    <CardHeader className="py-3 px-4 border-b border-border/50">
                      <CardTitle className="text-xs font-mono uppercase flex items-center gap-2">
                        {lastResult.hardlocked ? <Lock className="w-3 h-3 text-destructive" /> : lastResult.success ? <Check className="w-3 h-3 text-green-500" /> : <AlertTriangle className="w-3 h-3 text-yellow-500" />}
                        Last Execution Result
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 space-y-3">
                      <p className={`text-sm font-mono ${lastResult.hardlocked ? "text-destructive" : lastResult.success ? "text-green-400" : "text-yellow-400"}`}>
                        {lastResult.message}
                      </p>
                      {lastResult.phaseResult?.validatorResults && (
                        <div>
                          <p className="text-[10px] font-mono text-muted-foreground uppercase mb-1">Validator Results</p>
                          <ValidatorResultBlock validatorResults={lastResult.phaseResult.validatorResults} />
                        </div>
                      )}
                      {lastResult.phaseResult?.retries > 0 && (
                        <p className="text-xs text-muted-foreground font-mono">
                          Retries used: {lastResult.phaseResult.retries} / {phases[currentPhaseIndex - 1]?.retryLimit || 3}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                )}
              </div>
            </TabsContent>

            {/* Output Tab */}
            <TabsContent value="output">
              <Card className="glass-panel" data-testid="card-last-output">
                <CardHeader className="py-3 px-4 border-b border-border/50">
                  <CardTitle className="text-xs font-mono text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                    <FileText className="w-3 h-3" />
                    {isComplete ? "Session Output — All Phases" : "Last Phase Output"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {isComplete && logs && logs.length > 0 ? (
                    (() => {
                      const phaseLogs = [...logs]
                        .filter(l => l.action === "phase_passed")
                        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
                      if (!phaseLogs.length) {
                        return (
                          <div className="p-8 text-center text-muted-foreground text-sm">
                            No phase outputs recorded for this session.
                          </div>
                        );
                      }
                      return (
                        <div className="divide-y divide-border/20 max-h-[800px] overflow-auto" data-testid="completed-phase-outputs">
                          {phaseLogs.map((log, i) => {
                            const details = log.details as any;
                            const phaseNum = details?.phaseId ? parseInt(details.phaseId.replace("phase_", "")) : i + 1;
                            const phaseName = PHASE_NAMES[phaseNum - 1] || `Phase ${phaseNum}`;
                            const hasOutput = log.output && log.output.trim().length > 0;
                            return (
                              <div key={log.id} className={`border-l-2 ${hasOutput ? "border-l-green-500/30" : "border-l-white/10"}`}>
                                <div className="flex items-center gap-2 px-4 py-2 bg-green-950/10 border-b border-border/20 sticky top-0">
                                  <Check className="w-3 h-3 text-green-500 shrink-0" />
                                  <span className="text-xs font-mono font-bold text-green-400/80">
                                    PHASE {ROMAN_NUMERALS[phaseNum - 1]} — {phaseName}
                                  </span>
                                  <span className="text-[10px] font-mono text-muted-foreground/40 ml-auto">
                                    {format(new Date(log.createdAt), "HH:mm:ss")}
                                  </span>
                                </div>
                                {hasOutput ? (
                                  <pre className="p-4 text-xs font-mono text-foreground/80 whitespace-pre-wrap break-words">
                                    {log.output}
                                  </pre>
                                ) : (
                                  <p className="p-4 text-xs font-mono text-muted-foreground/30 italic">
                                    (No output stored for this phase)
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()
                  ) : lastResult?.phaseResult?.output ? (
                    <pre className="p-4 text-xs font-mono text-foreground/80 whitespace-pre-wrap break-words max-h-[600px] overflow-auto">
                      {lastResult.phaseResult.output}
                    </pre>
                  ) : (
                    <div className="p-8 text-center text-muted-foreground text-sm">
                      No output yet. Execute a phase to see results.
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* Logs Tab */}
            <TabsContent value="logs">
              <Card className="glass-panel" data-testid="card-execution-logs">
                <CardHeader className="py-3 px-4 border-b border-border/50 flex flex-row items-center justify-between">
                  <CardTitle className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                    Audit Trail
                  </CardTitle>
                  <span className="text-xs font-mono text-muted-foreground">{logs?.length || 0} entries</span>
                </CardHeader>
                <CardContent className="p-0 max-h-[600px] overflow-auto">
                  {isLogsLoading ? (
                    <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
                  ) : !logs?.length ? (
                    <div className="flex items-center justify-center p-8 text-muted-foreground text-sm">
                      No audit entries yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-border/30">
                      {logs.map((log) => {
                        const isExpanded = expandedLogs.has(log.id);
                        const details = log.details as any;
                        const isHardlock = log.action.includes("hardlock");
                        const isPassed = log.action === "phase_passed";

                        return (
                          <Collapsible key={log.id} open={isExpanded} onOpenChange={() => toggleLog(log.id)}>
                            <CollapsibleTrigger className="w-full" data-testid={`log-entry-${log.id}`}>
                              <div className={`flex items-center gap-3 px-4 py-2.5 hover:bg-black/20 transition-colors text-left ${isHardlock ? "bg-red-950/10" : ""}`}>
                                <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${isPassed ? "bg-green-500" : isHardlock ? "bg-red-500" : log.action.includes("retry") ? "bg-yellow-500" : "bg-blue-400"}`} />
                                <span className="text-xs font-mono font-bold uppercase text-muted-foreground/80 w-36 shrink-0">
                                  {log.action}
                                </span>
                                {details?.phaseId && (
                                  <span className="text-xs font-mono text-primary/60 w-20 shrink-0">
                                    {details.phaseId.replace("phase_", "P")}
                                  </span>
                                )}
                                <span className="text-[10px] font-mono text-muted-foreground/50 ml-auto shrink-0">
                                  {format(new Date(log.createdAt), "HH:mm:ss.SSS")}
                                </span>
                                {isExpanded ? <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" /> : <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />}
                              </div>
                            </CollapsibleTrigger>
                            <CollapsibleContent>
                              <div className="px-4 pb-3 pt-1 bg-black/20 space-y-3">
                                {details?.reason && (
                                  <div className="text-xs text-red-300/80 font-mono bg-red-950/20 p-2 rounded">
                                    {details.reason}
                                  </div>
                                )}
                                {log.prompt && (
                                  <div>
                                    <p className="text-[10px] font-mono text-muted-foreground uppercase mb-1">Prompt (truncated)</p>
                                    <pre className="text-xs font-mono text-blue-300/70 bg-blue-950/10 p-2 rounded border border-blue-900/20 whitespace-pre-wrap max-h-32 overflow-auto">
                                      {log.prompt.slice(0, 400)}...
                                    </pre>
                                  </div>
                                )}
                                {log.output && (
                                  <div>
                                    <p className="text-[10px] font-mono text-muted-foreground uppercase mb-1">Output (truncated)</p>
                                    <pre className={`text-xs font-mono p-2 rounded border whitespace-pre-wrap max-h-32 overflow-auto ${isHardlock ? "text-red-300/70 bg-red-950/10 border-red-900/20" : "text-green-300/70 bg-green-950/10 border-green-900/20"}`}>
                                      {log.output.slice(0, 600)}...
                                    </pre>
                                  </div>
                                )}
                                {details?.validatorResults?.rules && (
                                  <div>
                                    <p className="text-[10px] font-mono text-muted-foreground uppercase mb-1">Validators</p>
                                    <ValidatorResultBlock validatorResults={details.validatorResults} />
                                  </div>
                                )}
                              </div>
                            </CollapsibleContent>
                          </Collapsible>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
