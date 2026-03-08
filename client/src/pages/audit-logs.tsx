import { useState } from "react";
import { useLogs } from "@/hooks/use-logs";
import { useSessions, usePhaseExecutions } from "@/hooks/use-sessions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Search, Shield, ChevronDown, ChevronRight, Lock, Check, AlertTriangle, RefreshCw, X, Activity } from "lucide-react";
import { format } from "date-fns";
import { Link } from "wouter";

const PHASE_NAMES = [
  "Literal Observation","Symbolic Parsing","Emotional Tone Mapping","Legal Risk Tiering",
  "Output Correction Layer","Identity Tiering","Output Construction","Platform Risk Mitigation",
  "Tag Reporting","Affiliate Prompts","Bundle Construction","Marketing Voice",
  "Placeholder Handling","SEO Construction","Suppression Risk","Symbolic Variants",
  "Emotional Defense","Cross-Platform Mapping","Integrity Pre-Compilation","Final Integrity Audit",
  "Final Output Delivery",
];

function phaseGridColor(status: string | undefined) {
  switch (status) {
    case "passed":    return "bg-green-500/70 border-green-500/50";
    case "hardlocked":
    case "failed":    return "bg-red-500/70 border-red-500/50";
    case "executing":
    case "retrying":  return "bg-yellow-500/70 border-yellow-500/50";
    default:          return "bg-white/5 border-white/10";
  }
}

function PhaseGrid({ sessionId }: { sessionId: number }) {
  const { data: executions, isLoading } = usePhaseExecutions(sessionId);

  const getExec = (phaseNum: number) =>
    executions?.find(pe => pe.phaseId === `phase_${phaseNum}`);

  return (
    <div className="px-4 py-4 border-b border-border/30 bg-black/20 space-y-3">
      <div className="flex items-center gap-2">
        <Activity className="w-3.5 h-3.5 text-primary/60" />
        <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">Phase Execution Map</span>
        {isLoading && <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" />}
      </div>
      <div className="grid grid-cols-21 gap-1" style={{ gridTemplateColumns: "repeat(21, minmax(0, 1fr))" }}>
        {PHASE_NAMES.map((name, idx) => {
          const exec = getExec(idx + 1);
          return (
            <div
              key={idx}
              title={`${idx + 1}: ${name}${exec ? ` — ${exec.status}${exec.retries > 0 ? ` (${exec.retries}r)` : ""}` : " — pending"}`}
              className={`h-6 rounded-sm border transition-colors cursor-default ${phaseGridColor(exec?.status)}`}
            />
          );
        })}
      </div>
      <div className="flex items-center gap-4 text-[9px] font-mono text-muted-foreground/50">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-green-500/70 inline-block" /> passed</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-red-500/70 inline-block" /> failed / hardlocked</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-yellow-500/70 inline-block" /> retrying</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-white/5 border border-white/10 inline-block" /> pending</span>
      </div>
    </div>
  );
}

function ActionBadge({ action }: { action: string }) {
  const a = action.toLowerCase();
  if (a.includes("hardlock")) return <Badge variant="destructive" className="text-[10px] font-mono uppercase">{action}</Badge>;
  if (a.includes("passed") || a.includes("success")) return <Badge className="text-[10px] font-mono uppercase bg-green-700 hover:bg-green-700 text-white">{action}</Badge>;
  if (a.includes("retry")) return <Badge variant="outline" className="text-[10px] font-mono uppercase border-yellow-500/50 text-yellow-400">{action}</Badge>;
  if (a.includes("created") || a.includes("started")) return <Badge variant="outline" className="text-[10px] font-mono uppercase border-blue-500/50 text-blue-400">{action}</Badge>;
  if (a.includes("failed")) return <Badge variant="destructive" className="text-[10px] font-mono uppercase opacity-70">{action}</Badge>;
  return <Badge variant="outline" className="text-[10px] font-mono uppercase">{action}</Badge>;
}

function ActionIcon({ action }: { action: string }) {
  const a = action.toLowerCase();
  if (a.includes("hardlock")) return <Lock className="w-3.5 h-3.5 text-destructive" />;
  if (a.includes("passed")) return <Check className="w-3.5 h-3.5 text-green-500" />;
  if (a.includes("retry")) return <RefreshCw className="w-3.5 h-3.5 text-yellow-500" />;
  if (a.includes("failed")) return <X className="w-3.5 h-3.5 text-red-400" />;
  return <Shield className="w-3.5 h-3.5 text-blue-400" />;
}

export default function AuditLogs() {
  const [filterSessionId, setFilterSessionId] = useState<string>("all");
  const { data: logs, isLoading: isLoadingLogs } = useLogs(filterSessionId !== "all" ? parseInt(filterSessionId) : undefined);
  const { data: sessions, isLoading: isLoadingSessions } = useSessions();
  const [search, setSearch] = useState("");
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

  const filteredLogs = logs?.filter(log =>
    log.action.toLowerCase().includes(search.toLowerCase()) ||
    (log.output && log.output.toLowerCase().includes(search.toLowerCase())) ||
    (log.prompt && log.prompt.toLowerCase().includes(search.toLowerCase())) ||
    JSON.stringify(log.details || {}).toLowerCase().includes(search.toLowerCase())
  );

  const toggleRow = (id: number) => {
    setExpandedRows(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const hardlockCount = filteredLogs?.filter(l => l.action.includes("hardlock")).length || 0;
  const passedCount = filteredLogs?.filter(l => l.action.includes("passed")).length || 0;
  const retryCount = filteredLogs?.filter(l => l.action.includes("retry")).length || 0;

  const selectedSessionId = filterSessionId !== "all" ? parseInt(filterSessionId) : null;
  const selectedSession = sessions?.find(s => s.id === selectedSessionId);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Audit Logs</h1>
          <p className="text-muted-foreground mt-1">Immutable record of all engine executions, validations, and decisions.</p>
        </div>
        <div className="flex gap-3 text-xs font-mono">
          <div className="px-3 py-1.5 bg-green-950/20 border border-green-900/30 rounded text-green-400" data-testid="stat-passed">
            {passedCount} PASSED
          </div>
          <div className="px-3 py-1.5 bg-yellow-950/20 border border-yellow-900/30 rounded text-yellow-400" data-testid="stat-retries">
            {retryCount} RETRIES
          </div>
          <div className="px-3 py-1.5 bg-red-950/20 border border-red-900/30 rounded text-destructive" data-testid="stat-hardlocked">
            {hardlockCount} HARDLOCKED
          </div>
        </div>
      </div>

      <Card className="glass-panel border-t-4 border-t-accent">
        <div className="p-4 border-b border-border/50 flex flex-col sm:flex-row gap-4 bg-black/20">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              data-testid="input-search-logs"
              placeholder="Search actions, outputs, details..."
              className="pl-9 bg-black/50 border-border/50 focus-visible:ring-accent"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="w-full sm:w-[220px]">
            <Select disabled={isLoadingSessions} value={filterSessionId} onValueChange={setFilterSessionId}>
              <SelectTrigger className="bg-black/50 border-border/50" data-testid="select-session-filter">
                <SelectValue placeholder="All Sessions" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Sessions</SelectItem>
                {sessions?.map(s => (
                  <SelectItem key={s.id} value={s.id.toString()}>
                    SES-{String(s.id).padStart(4, "0")} · {s.status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {selectedSessionId && (
          <div className="border-b border-border/30">
            <div className="px-4 pt-3 pb-1 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono font-bold text-foreground/80">
                  SES-{String(selectedSessionId).padStart(4, "0")}
                </span>
                {selectedSession && (
                  <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                    selectedSession.status === "completed" ? "bg-green-950/40 text-green-400" :
                    selectedSession.status === "hardlocked" ? "bg-red-950/40 text-destructive" :
                    selectedSession.status === "failed" ? "bg-red-950/20 text-red-400/70" :
                    "bg-blue-950/40 text-blue-400"
                  }`}>
                    {selectedSession.status.replace("_", " ").toUpperCase()}
                  </span>
                )}
              </div>
              <Link href={`/admin/sessions/${selectedSessionId}`} className="text-[10px] font-mono text-primary/60 hover:text-primary">
                Open session →
              </Link>
            </div>
            <PhaseGrid sessionId={selectedSessionId} />
          </div>
        )}

        <CardContent className="p-0">
          {isLoadingLogs ? (
            <div className="flex justify-center p-12"><Loader2 className="w-8 h-8 animate-spin text-accent" /></div>
          ) : !filteredLogs?.length ? (
            <div className="flex flex-col items-center justify-center p-16 text-center">
              <Shield className="w-12 h-12 text-muted-foreground/30 mb-4" />
              <h3 className="text-lg font-medium">No logs found</h3>
              <p className="text-muted-foreground mt-1 text-sm">Start a session to generate audit entries.</p>
            </div>
          ) : (
            <div className="divide-y divide-border/30">
              {filteredLogs.map((log) => {
                const isExpanded = expandedRows.has(log.id);
                const details = log.details as any;
                const isHardlock = log.action.includes("hardlock");

                return (
                  <Collapsible key={log.id} open={isExpanded} onOpenChange={() => toggleRow(log.id)}>
                    <CollapsibleTrigger className="w-full" data-testid={`log-row-${log.id}`}>
                      <div className={`flex items-center gap-3 px-4 py-3 hover:bg-black/20 transition-colors text-left ${isHardlock ? "bg-red-950/5" : ""}`}>
                        <ActionIcon action={log.action} />
                        <div className="w-40 shrink-0">
                          <ActionBadge action={log.action} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <Link href={`/admin/sessions/${log.sessionId}`} className="text-xs font-mono text-primary hover:underline" onClick={e => e.stopPropagation()}>
                              SES-{String(log.sessionId).padStart(4, "0")}
                            </Link>
                            {details?.phaseId && (
                              <span className="text-xs font-mono text-muted-foreground/60">{details.phaseId}</span>
                            )}
                            {details?.phaseName && (
                              <span className="text-xs text-muted-foreground/60 truncate">{details.phaseName}</span>
                            )}
                          </div>
                          {details?.reason && (
                            <p className="text-xs text-red-400/70 truncate mt-0.5">{details.reason}</p>
                          )}
                          {details?.corrections?.length > 0 && (
                            <p className="text-xs text-yellow-400/70 truncate mt-0.5">{details.corrections[0]}</p>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-[10px] font-mono text-muted-foreground/50">
                            {format(new Date(log.createdAt), "MM-dd HH:mm:ss")}
                          </span>
                          <div className="mt-1">
                            {isExpanded ? <ChevronDown className="w-3 h-3 text-muted-foreground ml-auto" /> : <ChevronRight className="w-3 h-3 text-muted-foreground ml-auto" />}
                          </div>
                        </div>
                      </div>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="bg-black/20 border-t border-border/20 px-4 py-3 space-y-3">
                        {log.prompt && (
                          <div>
                            <p className="text-[10px] font-mono text-muted-foreground uppercase mb-1">Prompt (preview)</p>
                            <pre className="text-xs font-mono text-blue-300/60 bg-blue-950/10 p-2 rounded border border-blue-900/20 whitespace-pre-wrap max-h-28 overflow-auto">
                              {log.prompt.slice(0, 500)}{log.prompt.length > 500 ? "\n[...truncated]" : ""}
                            </pre>
                          </div>
                        )}
                        {log.output && (
                          <div>
                            <p className="text-[10px] font-mono text-muted-foreground uppercase mb-1">Output (preview)</p>
                            <pre className={`text-xs font-mono p-2 rounded border whitespace-pre-wrap max-h-40 overflow-auto ${isHardlock ? "text-red-300/60 bg-red-950/10 border-red-900/20" : "text-green-300/60 bg-green-950/10 border-green-900/20"}`}>
                              {log.output.slice(0, 600)}{log.output.length > 600 ? "\n[...truncated]" : ""}
                            </pre>
                          </div>
                        )}
                        {details && Object.keys(details).length > 0 && (
                          <div>
                            <p className="text-[10px] font-mono text-muted-foreground uppercase mb-1">Details</p>
                            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                              {details.promptHash && <div><span className="text-muted-foreground">Hash: </span><span className="text-foreground/70">{details.promptHash}</span></div>}
                              {details.retries !== undefined && <div><span className="text-muted-foreground">Retries: </span><span className="text-foreground/70">{details.retries}</span></div>}
                              {details.model && <div><span className="text-muted-foreground">Model: </span><span className="text-foreground/70">{details.model}</span></div>}
                              {details.provider && <div><span className="text-muted-foreground">Provider: </span><span className="text-foreground/70">{details.provider}</span></div>}
                              {details.promptTokens && <div><span className="text-muted-foreground">Prompt tokens: </span><span className="text-foreground/70">{details.promptTokens}</span></div>}
                              {details.completionTokens && <div><span className="text-muted-foreground">Completion tokens: </span><span className="text-foreground/70">{details.completionTokens}</span></div>}
                              {details.breachType && <div><span className="text-muted-foreground">Breach: </span><span className="text-destructive">{details.breachType}</span></div>}
                              {details.severity && <div><span className="text-muted-foreground">Severity: </span><span className="text-destructive">{details.severity}</span></div>}
                            </div>
                            {details.failureLocation && (
                              <div className="mt-2 p-2 bg-black/30 rounded text-[10px] font-mono text-muted-foreground/60">
                                {details.failureLocation.file} → {details.failureLocation.function} [{details.failureLocation.module}]
                              </div>
                            )}
                            {details.validatorResults?.rules && (
                              <div className="mt-2 space-y-1">
                                {details.validatorResults.rules.filter((r: any) => !r.passed).map((rule: any) => (
                                  <div key={rule.ruleId} className="flex items-start gap-2 text-xs text-red-300/70 bg-red-950/10 p-1.5 rounded">
                                    <X className="w-3 h-3 shrink-0 mt-0.5" />
                                    <div><span className="font-bold">{rule.ruleId}: </span>{rule.message}</div>
                                  </div>
                                ))}
                              </div>
                            )}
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
    </div>
  );
}
