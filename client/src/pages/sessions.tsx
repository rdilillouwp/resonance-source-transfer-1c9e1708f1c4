import { WolfPageHeader } from "@/components/wolf-page-header";
import { useState, useMemo, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useSessions, useCreateSession } from "@/hooks/use-sessions";
import type { ProtocolDefinition } from "@shared/schema";
import { useProtocols } from "@/hooks/use-protocols";
import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, apiRequest, queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Loader2, Play, Terminal, Shield, Lock, Check, Activity, Globe, ShieldAlert, Server, Users, AlertTriangle, Trash2, Info, Clock, RefreshCw, XCircle, Award } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { DetailPanel, DetailSection, DetailField } from "@/components/detail-panel";
import { SectionHelper } from "@/components/section-helper";
import { useToast } from "@/hooks/use-toast";
import { format, formatDistanceToNow } from "date-fns";
import { StatusBadge } from "@/components/status-badge";
import { SessionTimestamps } from "@/components/session-timestamps";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";
import type { Session } from "@shared/schema";

interface IpIntelBatch {
  [ip: string]: {
    city?: string | null;
    country?: string | null;
    countryCode?: string | null;
    isVpn?: boolean;
    isHosting?: boolean;
    lookupStatus: string;
  };
}

function countryCodeToFlag(code: string | null | undefined): string {
  if (!code || code.length !== 2) return "";
  return String.fromCodePoint(
    ...code.toUpperCase().split("").map(c => 0x1F1E6 + c.charCodeAt(0) - 65)
  );
}




const PROVIDERS = [
  { value: "openai", label: "OpenAI (GPT-5.1)", status: "ACTIVE" },
  { value: "anthropic", label: "Anthropic (Claude)", status: "STUBBED" },
  { value: "gemini", label: "Google Gemini", status: "STUBBED" },
];

type SessionSortKey = "id" | "status" | "provider" | "createdAt";

const sessionComparators: Record<SessionSortKey, (a: Session, b: Session) => number> = {
  id: (a, b) => a.id - b.id,
  status: (a, b) => a.status.localeCompare(b.status),
  provider: (a, b) => a.provider.localeCompare(b.provider),
  createdAt: (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
};

const sortHeaderClass = "cursor-pointer select-none hover:text-foreground/70 transition-colors whitespace-nowrap";

export default function Sessions({ embedded }: { embedded?: boolean } = {}) {
  const { data: sessions, isLoading: isLoadingSessions } = useSessions();
  const { data: protocols, isLoading: isLoadingProtocols } = useProtocols();
  const createSession = useCreateSession();
  const { toast } = useToast();
  const [, navigate] = useLocation();

  const urlParams = new URLSearchParams(window.location.search);
  const filterIp = urlParams.get("ip");
  const filterInvite = urlParams.get("invite");
  const isFiltered = !!filterIp || !!filterInvite;

  const filteredSessions = useMemo(() => {
    if (!sessions) return undefined;
    if (!isFiltered) return sessions;
    return sessions.filter(s => {
      if (filterIp && s.clientIp === filterIp) return true;
      if (filterInvite && s.inviteCodeId === parseInt(filterInvite)) return true;
      return false;
    });
  }, [sessions, filterIp, filterInvite, isFiltered]);

  const { sortedData, sortConfig, toggleSort } = useSortableTable(
    filteredSessions, "createdAt" as SessionSortKey, "desc", sessionComparators
  );
  const [showAllRows, setShowAllRows] = useState(false);
  const ROW_LIMIT = 10;
  const displayData = showAllRows ? sortedData : sortedData.slice(0, ROW_LIMIT);
  const hasMoreRows = sortedData.length > ROW_LIMIT;

  const uniqueIps = useMemo(() => {
    if (!filteredSessions) return "";
    return Array.from(new Set(filteredSessions.map(s => s.clientIp).filter((ip): ip is string => !!ip))).join(",");
  }, [filteredSessions]);

  const { data: ipIntelMap } = useQuery<IpIntelBatch>({
    queryKey: ["/api/admin/intelligence/batch", uniqueIps],
    queryFn: () => uniqueIps
      ? adminFetch(`/api/admin/intelligence/batch?ips=${encodeURIComponent(uniqueIps)}`).then(r => r.json())
      : Promise.resolve({}),
    enabled: !!uniqueIps,
    staleTime: 60000,
  });

  const hasFailedSessions = useMemo(() => {
    return filteredSessions?.some(s => s.status === "failed" || s.status === "hardlocked") ?? false;
  }, [filteredSessions]);

  const { data: failureReasons } = useQuery<Record<string, string>>({
    queryKey: ["/api/admin/sessions/failure-reasons"],
    queryFn: () => adminFetch("/api/admin/sessions/failure-reasons").then(r => r.json()),
    enabled: hasFailedSessions,
    staleTime: 30000,
  });

  const { data: stuckData } = useQuery<{ stuck: { id: number }[]; count: number }>({
    queryKey: ["/api/admin/sessions/stuck"],
    queryFn: () => adminFetch("/api/admin/sessions/stuck").then(r => r.json()),
    refetchInterval: 30000,
    staleTime: 15000,
  });

  const stuckSessionIds = useMemo(() => {
    return new Set(stuckData?.stuck?.map(s => s.id) ?? []);
  }, [stuckData]);

  const forceResume = useMutation({
    mutationFn: async (sessionId: number) => {
      const res = await adminFetch(`/api/admin/sessions/${sessionId}/force-resume`, { method: "POST" });
      if (!res.ok) throw new Error((await res.json()).message);
      return res.json();
    },
    onSuccess: (_, sessionId) => {
      toast({ title: "Session resumed", description: `Session #${sessionId} has been force-resumed.` });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sessions/stuck"] });
    },
    onError: (err: Error) => {
      toast({ title: "Resume failed", description: err.message, variant: "destructive" });
    },
  });

  const forceFail = useMutation({
    mutationFn: async (sessionId: number) => {
      const res = await adminFetch(`/api/admin/sessions/${sessionId}/force-fail`, { method: "POST" });
      if (!res.ok) throw new Error((await res.json()).message);
      return res.json();
    },
    onSuccess: (_, sessionId) => {
      toast({ title: "Session failed", description: `Session #${sessionId} has been marked as failed.` });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sessions/stuck"] });
    },
    onError: (err: Error) => {
      toast({ title: "Force fail error", description: err.message, variant: "destructive" });
    },
  });

  const [purgeTarget, setPurgeTarget] = useState<Session | null>(null);
  const [purgeBanIp, setPurgeBanIp] = useState(false);

  const purgeSession = useMutation({
    mutationFn: async ({ sessionId, banIp }: { sessionId: number; banIp: boolean }) => {
      const res = await apiRequest("DELETE", `/api/admin/sessions/${sessionId}`, { banIp });
      return res.json();
    },
    onSuccess: (data) => {
      toast({ title: "Run purged", description: `Run #${data.sessionId} has been permanently deleted.${data.ipBanned ? " IP has been banned." : ""}` });
      setPurgeTarget(null);
      setPurgeBanIp(false);
      queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sessions/failure-reasons"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ip-bans"] });
    },
    onError: (err: Error) => {
      toast({ title: "Purge failed", description: err.message, variant: "destructive" });
    },
  });

  const [selectedRow, setSelectedRow] = useState<Session | null>(null);
  const [open, setOpen] = useState(false);
  const [formData, setFormData] = useState({
    protocolId: "",
    provider: "openai",
    subjectInput: "",
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.protocolId) {
      toast({ title: "Validation Error", description: "Please select a run rule", variant: "destructive" });
      return;
    }
    if (!formData.subjectInput.trim()) {
      toast({ title: "Validation Error", description: "Please enter the subject to analyze", variant: "destructive" });
      return;
    }
    createSession.mutate({
      protocolId: parseInt(formData.protocolId),
      provider: formData.provider,
      subjectInput: formData.subjectInput.trim(),
    }, {
      onSuccess: (session) => {
        toast({ title: "Run started", description: `Run #${session.id} is now auto-running all phases.` });
        setOpen(false);
        setFormData({ protocolId: "", provider: "openai", subjectInput: "" });
        navigate(`/sessions/${session.id}`);
      },
      onError: (err) => {
        toast({ title: "Error starting session", description: err.message, variant: "destructive" });
      }
    });
  };

  const activeSessions = filteredSessions?.filter(s => s.status === "in_progress") || [];
  const lockedSessions = filteredSessions?.filter(s => s.status === "hardlocked") || [];
  const completedSessions = filteredSessions?.filter(s => s.status === "completed") || [];

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      {isFiltered && (
        <div className="flex items-center gap-3 px-4 py-2.5 bg-indigo-950/30 border border-indigo-500/30 rounded-lg" data-testid="filter-banner">
          <Users className="w-4 h-4 text-indigo-400" />
          <span className="text-sm text-indigo-300">
            Showing sessions for {filterIp ? `IP: ${filterIp}` : `invite code: ${filterInvite}`}
            <span className="text-muted-foreground ml-2">({filteredSessions?.length ?? 0} sessions)</span>
          </span>
          <Link href="/sessions">
            <Button size="sm" variant="ghost" className="text-xs h-7 text-indigo-400 hover:text-indigo-300" data-testid="button-clear-filter">
              Clear filter
            </Button>
          </Link>
        </div>
      )}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          {!embedded && <WolfPageHeader title="Sessions" subtitle="All your runs: active, completed, and blocked" icon={Terminal} />}
          <SectionHelper text="View and manage all runs. Click any row for details, or start a new session." />
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="px-2 py-1 bg-blue-950/30 border border-blue-900/30 text-blue-400 rounded">{activeSessions.length} RUNNING</span>
            <span className="px-2 py-1 bg-red-950/30 border border-red-900/30 text-destructive rounded">{lockedSessions.length} BLOCKED</span>
            <span className="px-2 py-1 bg-green-950/30 border border-green-900/30 text-green-400 rounded">{completedSessions.length} DONE</span>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button className="hover-elevate shadow-lg shadow-primary/20 bg-primary hover:bg-primary/90 text-primary-foreground" data-testid="button-new-session">
                <Play className="w-4 h-4 mr-2" />
                New Session
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[480px] border-border bg-card">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-primary" />
                  Start New Session
                </DialogTitle>
                <DialogDescription>
                  Select a run rule and AI provider. Quality checks will run automatically.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4 mt-2">
                <div className="space-y-2">
                  <Label className="text-xs font-mono uppercase text-muted-foreground">Run Rule</Label>
                  <Select disabled={isLoadingProtocols} value={formData.protocolId} onValueChange={(val) => setFormData(p => ({ ...p, protocolId: val }))}>
                    <SelectTrigger className="bg-black/50" data-testid="select-protocol">
                      <SelectValue placeholder="Select a run rule..." />
                    </SelectTrigger>
                    <SelectContent>
                      {protocols?.map(p => {
                        const phases = ((p.definition as ProtocolDefinition))?.phases?.length || 0;
                        return (
                          <SelectItem key={p.id} value={p.id.toString()} data-testid={`option-protocol-${p.id}`}>
                            <div className="flex items-center gap-2">
                              <span>{p.name} v{p.version}</span>
                              <span className="text-xs text-muted-foreground">({phases} phases)</span>
                            </div>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label className="text-xs font-mono uppercase text-muted-foreground">AI Provider Engine</Label>
                  <Select value={formData.provider} onValueChange={(val) => setFormData(p => ({ ...p, provider: val }))}>
                    <SelectTrigger className="bg-black/50" data-testid="select-provider">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PROVIDERS.map(prov => (
                        <SelectItem key={prov.value} value={prov.value} data-testid={`option-provider-${prov.value}`}>
                          <div className="flex items-center gap-2">
                            <span>{prov.label}</span>
                            <span className={`text-xs font-mono px-1 py-0.5 rounded ${prov.status === "ACTIVE" ? "bg-green-950/40 text-green-400" : "bg-black/40 text-muted-foreground"}`}>
                              {prov.status}
                            </span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label className="text-xs font-mono uppercase text-muted-foreground">Subject Input</Label>
                  <Textarea
                    data-testid="input-session-subject"
                    value={formData.subjectInput}
                    onChange={(e) => setFormData(p => ({ ...p, subjectInput: e.target.value }))}
                    placeholder="Enter the subject matter to analyze..."
                    className="resize-none h-28 bg-black/50 font-mono text-sm"
                  />
                  <p className="text-xs text-muted-foreground">The subject will be analyzed through all protocol phases automatically.</p>
                </div>
                <div className="p-3 bg-primary/5 border border-primary/20 rounded-lg text-xs font-mono text-muted-foreground space-y-1">
                  <div className="flex items-center gap-2 text-primary font-bold">
                    <Shield className="w-3 h-3" />
                    ALL PHASES WILL AUTO-RUN
                  </div>
                  <div>• Structural deviation tolerance: ZERO</div>
                  <div>• Retry limit per phase: 3</div>
                  <div>• Block on validation failure: ENABLED</div>
                  <div>• Audit logging: FULL</div>
                </div>
                <div className="flex justify-end pt-3 border-t border-border">
                  <Button type="submit" disabled={createSession.isPending || !formData.protocolId || !formData.subjectInput.trim()} className="w-full sm:w-auto" data-testid="button-initialize-session">
                    {createSession.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Play className="w-4 h-4 mr-2" />}
                    Start Session
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <Card className="glass-panel">
        <CardContent className="p-0">
          {isLoadingSessions || isLoadingProtocols ? (
            <div className="p-4 space-y-3" data-testid="skeleton-sessions">
              <div className="grid grid-cols-6 gap-4 px-2 py-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-4 w-full" />
                ))}
              </div>
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="grid grid-cols-6 gap-4 px-2 py-3 border-t border-border/20">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-8" />
                </div>
              ))}
            </div>
          ) : !sessions?.length ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <Terminal className="w-12 h-12 text-muted-foreground/50 mb-4" />
              <h3 className="text-lg font-medium">No sessions yet</h3>
              <p className="text-muted-foreground mt-1">Start a new session to begin analysis.</p>
            </div>
          ) : (
            <>
            <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-black/40">
                <TableRow className="border-border/50 hover:bg-transparent">
                  <TableHead className={`w-[130px] ${sortHeaderClass}`} onClick={() => toggleSort("id")} data-testid="sort-session-id">
                    <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.55)" }}>
                      Session ID{sortIndicator("id", sortConfig)}
                    </span>
                  </TableHead>
                  <TableHead>
                    <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.45)" }}>Run Rule</span>
                  </TableHead>
                  <TableHead className={sortHeaderClass} onClick={() => toggleSort("status")} data-testid="sort-session-status">
                    <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.45)" }}>
                      Status{sortIndicator("status", sortConfig)}
                    </span>
                  </TableHead>
                  <TableHead className="hidden md:table-cell">
                    <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.45)" }}>Reason</span>
                  </TableHead>
                  <TableHead className="hidden lg:table-cell">
                    <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.45)" }}>Origin</span>
                  </TableHead>
                  <TableHead className="hidden md:table-cell">
                    <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.45)" }}>Convergence</span>
                  </TableHead>
                  <TableHead className={`hidden md:table-cell ${sortHeaderClass}`} onClick={() => toggleSort("provider")} data-testid="sort-session-provider">
                    <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.45)" }}>
                      Provider{sortIndicator("provider", sortConfig)}
                    </span>
                  </TableHead>
                  <TableHead className={`hidden md:table-cell ${sortHeaderClass}`} onClick={() => toggleSort("createdAt")} data-testid="sort-session-createdAt">
                    <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.45)" }}>
                      Timing{sortIndicator("createdAt", sortConfig)}
                    </span>
                  </TableHead>
                  <TableHead className="text-right">
                    <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.45)" }}>Action</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayData.map((session) => {
                  const protocol = protocols?.find(p => p.id === session.protocolId);
                  const def = protocol?.definition as { phases?: Array<{ name?: string }> } | undefined;
                  const phases = def?.phases || [];
                  const sessionRoute = session.phaseRoute;
                  const totalPhases = sessionRoute ? sessionRoute.length : phases.length;
                  const phasePct = totalPhases > 0 ? Math.round((session.currentPhaseIndex / totalPhases) * 100) : 0;
                  const currentPhaseId = sessionRoute?.[session.currentPhaseIndex];
                  const currentPhaseName = currentPhaseId
                    ? (currentPhaseId.replace(/^phase_/, "Phase ").replace(/^psych_/, "Psych "))
                    : phases[session.currentPhaseIndex]?.name;

                  return (
                    <TableRow key={session.id} className="border-border/50 hover:bg-black/40 transition-colors cursor-pointer" data-testid={`row-session-${session.id}`} onClick={() => setSelectedRow(session)}>
                      <TableCell className="font-mono text-sm">
                        <div className="flex items-center gap-2">
                          <div className="relative shrink-0">
                            <svg width="22" height="22" viewBox="0 0 22 22">
                              <circle cx="11" cy="11" r="9" fill="none" stroke="rgba(207,164,92,0.10)" strokeWidth="2.5" />
                              <circle cx="11" cy="11" r="9" fill="none"
                                stroke={session.status === "hardlocked" ? "rgba(239,68,68,0.65)" : session.status === "completed" ? "rgba(34,197,94,0.55)" : session.status === "in_progress" ? "rgba(207,164,92,0.65)" : "rgba(207,164,92,0.20)"}
                                strokeWidth="2.5"
                                strokeDasharray={`${2 * Math.PI * 9 * phasePct / 100} ${2 * Math.PI * 9 * (1 - phasePct / 100)}`}
                                strokeLinecap="round"
                                transform="rotate(-90 11 11)"
                                className="transition-all duration-700"
                              />
                              <text x="11" y="14.5" textAnchor="middle" fontSize="6" fontFamily="monospace"
                                fill={session.status === "hardlocked" ? "rgba(239,68,68,0.80)" : session.status === "completed" ? "rgba(34,197,94,0.75)" : "rgba(207,164,92,0.75)"}>
                                {phasePct}
                              </text>
                            </svg>
                          </div>
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[11px] font-mono tracking-wider" style={{ color: "rgba(207,164,92,0.75)" }} data-testid={`text-session-hex-${session.id}`}>
                              0x{session.id.toString(16).toUpperCase().padStart(4, "0")}
                            </span>
                            {session.priorSessionId && (
                              <span className="text-[9px] px-1 py-0 rounded border border-amber-500/30 text-amber-400/70 bg-amber-950/20 leading-tight w-fit" data-testid={`prior-badge-${session.id}`}>
                                F/U #{session.priorSessionId}
                              </span>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="min-w-0 max-w-[200px]">
                          <span className="font-medium text-sm truncate block">{protocol?.name || (session.routeProfile ? session.routeProfile.charAt(0).toUpperCase() + session.routeProfile.slice(1) : "Unknown")}</span>
                          {currentPhaseName && (
                            <div className="text-xs text-muted-foreground truncate max-w-[160px]">
                              Phase {session.currentPhaseIndex + 1}: {currentPhaseName}
                            </div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={session.status} />
                          {stuckSessionIds.has(session.id) && (
                            <Badge variant="outline" className="text-xs px-1 py-0 h-4 border-amber-500/40 text-amber-400 bg-amber-950/30 animate-pulse" data-testid={`badge-stuck-${session.id}`}>
                              <Clock className="w-2.5 h-2.5 mr-0.5" />STUCK
                            </Badge>
                          )}
                          {session.executionMode === "admin" && (
                            <Badge variant="outline" className="text-xs px-1 py-0 h-4 border-purple-500/40 text-purple-400 bg-purple-950/30" data-testid={`badge-admin-mode-${session.id}`}>
                              ADMIN
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell" data-testid={`cell-failure-reason-${session.id}`}>
                        {(session.status === "failed" || session.status === "hardlocked") && failureReasons?.[session.id] ? (
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <div className="flex items-center gap-1 max-w-[200px]">
                                  <AlertTriangle className="w-3 h-3 shrink-0 text-destructive" />
                                  <span className="text-xs text-muted-foreground truncate">{failureReasons[session.id]}</span>
                                </div>
                              </TooltipTrigger>
                              <TooltipContent side="top" className="max-w-[min(400px,90vw)] text-xs">
                                {failureReasons[session.id]}
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        ) : (
                          <span className="text-muted-foreground/30">-</span>
                        )}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-xs text-muted-foreground font-mono" data-testid={`cell-origin-${session.id}`}>
                        {session.clientIp ? (() => {
                          const intel = ipIntelMap?.[session.clientIp];
                          return (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <div className="flex items-center gap-1.5 max-w-[180px]">
                                    {intel?.countryCode ? (
                                      <span className="text-base leading-none" data-testid={`flag-${session.id}`}>{countryCodeToFlag(intel.countryCode)}</span>
                                    ) : (
                                      <Globe className="w-3 h-3 opacity-40" />
                                    )}
                                    <span className="truncate">
                                      {intel?.city || session.clientIp}
                                    </span>
                                    {intel?.isVpn && (
                                      <Badge variant="outline" className="text-xs px-1 py-0 h-4 border-amber-500/40 text-amber-400 bg-amber-950/30" data-testid={`vpn-badge-${session.id}`}>
                                        <ShieldAlert className="w-2.5 h-2.5 mr-0.5" />VPN
                                      </Badge>
                                    )}
                                    {intel?.isHosting && !intel?.isVpn && (
                                      <Badge variant="outline" className="text-xs px-1 py-0 h-4 border-orange-500/40 text-orange-400 bg-orange-950/30" data-testid={`hosting-badge-${session.id}`}>
                                        <Server className="w-2.5 h-2.5 mr-0.5" />DC
                                      </Badge>
                                    )}
                                  </div>
                                </TooltipTrigger>
                                <TooltipContent side="top" className="text-xs">
                                  <div>{session.clientIp}</div>
                                  {intel?.city && <div>{intel.city}, {intel.country}</div>}
                                  {intel?.isVpn && <div className="text-amber-400">VPN/Proxy detected</div>}
                                  {intel?.isHosting && <div className="text-orange-400">Datacenter/Hosting IP</div>}
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          );
                        })() : (
                          <span className="opacity-40">-</span>
                        )}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <div className="space-y-1 w-28" data-testid={`cell-convergence-${session.id}`}>
                          <div className="flex justify-between text-[10px] font-mono">
                            <span style={{ color: "rgba(229,233,240,0.40)" }}>{session.currentPhaseIndex}/{totalPhases}</span>
                            <span className="font-bold" style={{
                              color: session.status === "hardlocked" ? "rgba(239,68,68,0.75)" : session.status === "completed" ? "rgba(34,197,94,0.75)" : "rgba(207,164,92,0.75)"
                            }}>{phasePct}%</span>
                          </div>
                          <div className="h-1.5 rounded-sm overflow-hidden" style={{ background: "rgba(207,164,92,0.08)" }}>
                            <div
                              className="h-full rounded-sm transition-all duration-500"
                              style={{
                                width: `${phasePct}%`,
                                background: session.status === "hardlocked"
                                  ? "rgba(239,68,68,0.55)"
                                  : session.status === "completed" && (session.outputStatus === "withheld" || session.outputStatus === "missing" || session.outputStatus === "partial")
                                  ? "rgba(234,179,8,0.60)"
                                  : session.status === "completed"
                                  ? "rgba(34,197,94,0.55)"
                                  : "rgba(207,164,92,0.55)",
                              }}
                            />
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-muted-foreground text-xs font-mono">
                        <span>{session.provider.toUpperCase()}</span>
                        {session.comparisonGroupId && (
                          <span className="ml-1.5 text-xs px-1 py-0.5 rounded border border-amber-500/20 text-amber-400/60 bg-amber-500/5" data-testid={`badge-comparison-${session.id}`}>
                            CMP
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-muted-foreground text-xs">
                        <SessionTimestamps
                          startTime={session.createdAt}
                          endTime={session.updatedAt}
                          isRunning={session.status === "in_progress"}
                          compact
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          {stuckSessionIds.has(session.id) && (
                            <>
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="text-xs h-7 px-2 text-green-400/70 hover:text-green-400 hover:bg-green-950/30 border border-green-500/20 hover:border-green-500/40"
                                      onClick={(e) => { e.stopPropagation(); forceResume.mutate(session.id); }}
                                      disabled={forceResume.isPending}
                                      data-testid={`button-force-resume-${session.id}`}
                                    >
                                      <RefreshCw className={`w-3 h-3 mr-1 ${forceResume.isPending ? "animate-spin" : ""}`} />Resume
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent side="top" className="text-xs">Force resume this stuck session from its current phase</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="text-xs h-7 px-2 text-red-400/70 hover:text-red-400 hover:bg-red-950/30 border border-red-500/20 hover:border-red-500/40"
                                      onClick={(e) => { e.stopPropagation(); forceFail.mutate(session.id); }}
                                      disabled={forceFail.isPending}
                                      data-testid={`button-force-fail-${session.id}`}
                                    >
                                      <XCircle className={`w-3 h-3 mr-1 ${forceFail.isPending ? "animate-spin" : ""}`} />Fail
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent side="top" className="text-xs">Force-fail this stuck session</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </>
                          )}
                          {session.status === "completed" && (
                            <Link href={`/sessions/${session.id}/bundle`}>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-xs font-mono text-white/30 hover:text-white/60 hover:bg-white/5 border border-white/8 hover:border-white/15 h-7 px-2"
                                data-testid={`button-bundle-session-${session.id}`}
                              >
                                Bundle
                              </Button>
                            </Link>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive/60 hover:text-destructive hover:bg-destructive/10 h-7 w-7 p-0"
                            onClick={() => { setPurgeTarget(session); setPurgeBanIp(false); }}
                            data-testid={`button-purge-session-${session.id}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                          <Link href={`/sessions/${session.id}`}>
                            <Button
                              size="sm"
                              variant={session.status === "in_progress" ? "default" : "secondary"}
                              className="hover-elevate"
                              data-testid={`button-view-session-${session.id}`}
                            >
                              {session.status === "in_progress" ? (
                                <><Activity className="w-3 h-3 mr-1" />Run</>
                              ) : session.status === "hardlocked_reviewable" ? (
                                <><ShieldAlert className="w-3 h-3 mr-1" />Override</>
                              ) : session.status === "hardlocked" ? (
                                <><Lock className="w-3 h-3 mr-1" />Review</>
                              ) : (
                                <><Check className="w-3 h-3 mr-1" />View</>
                              )}
                            </Button>
                          </Link>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            </div>
            {hasMoreRows && !showAllRows && (
              <div className="flex justify-center py-3 border-t border-border/30">
                <Button variant="ghost" size="sm" className="text-xs font-mono text-muted-foreground hover:text-foreground" onClick={() => setShowAllRows(true)} data-testid="button-show-all-sessions">
                  Show all {sortedData.length} sessions
                </Button>
              </div>
            )}
            {showAllRows && hasMoreRows && (
              <div className="flex justify-center py-3 border-t border-border/30">
                <Button variant="ghost" size="sm" className="text-xs font-mono text-muted-foreground hover:text-foreground" onClick={() => setShowAllRows(false)} data-testid="button-collapse-sessions">
                  Show fewer
                </Button>
              </div>
            )}
            </>
          )}
        </CardContent>
      </Card>

      <DetailPanel
        open={!!selectedRow}
        onClose={() => setSelectedRow(null)}
        title={selectedRow ? `Run #${selectedRow.id}` : ""}
        subtitle={selectedRow?.clientIp ? `From ${selectedRow.clientIp}` : "Run details"}
      >
        {selectedRow && (() => {
          const protocol = protocols?.find(p => p.id === selectedRow.protocolId);
          const def = protocol?.definition as { phases?: Array<{ name?: string }> } | undefined;
          const phases = def?.phases || [];
          const selRoute = selectedRow.phaseRoute;
          const totalPhases = selRoute ? selRoute.length : phases.length;
          const phasePct = totalPhases > 0 ? Math.round((selectedRow.currentPhaseIndex / totalPhases) * 100) : 0;
          const intel = ipIntelMap?.[selectedRow.clientIp ?? ""];
          return (
            <>
              <DetailSection title="Run Info">
                <DetailField label="Run ID" value={selectedRow.id} />
                <DetailField label="Status" value={selectedRow.status === "hardlocked" ? "Blocked" : selectedRow.status === "in_progress" ? "Running" : selectedRow.status} />
                <DetailField label="Run Rule" value={protocol?.name || "Unknown"} />
                <DetailField label="Provider" value={selectedRow.provider.toUpperCase()} />
                <DetailField label="Progress" value={`${selectedRow.currentPhaseIndex}/${totalPhases} phases (${phasePct}%)`} />
                <DetailField label="Timing" value={
                  <SessionTimestamps
                    startTime={selectedRow.createdAt}
                    endTime={selectedRow.updatedAt}
                    isRunning={selectedRow.status === "in_progress"}
                  />
                } />
              </DetailSection>
              <DetailSection title="Origin">
                <DetailField label="IP Address" value={selectedRow.clientIp} />
                {intel?.city && <DetailField label="Location" value={`${intel.city}, ${intel.country}`} />}
                {intel?.isVpn && <DetailField label="VPN" value="Yes" color="text-amber-400" />}
                {intel?.isHosting && <DetailField label="Datacenter" value="Yes" color="text-orange-400" />}
              </DetailSection>
              {failureReasons?.[selectedRow.id] && (
                <DetailSection title="Failure Reason">
                  <p className="text-xs font-mono text-red-400/80">{failureReasons[selectedRow.id]}</p>
                </DetailSection>
              )}
              {selectedRow.adaptiveIntelligence && ((): ReactNode => {
                const ai = selectedRow.adaptiveIntelligence as Record<string, unknown>;
                return (
                  <DetailSection title="Adaptive Intelligence">
                    {Boolean(ai.goalClassification) && <DetailField label="Goal" value={String(ai.goalClassification)} />}
                    {ai.mutationTriggered !== undefined && <DetailField label="Mutation" value={ai.mutationTriggered ? `Yes (${String(ai.mutationType) || "-"})` : "No"} />}
                    {typeof ai.divergenceScore === "number" && <DetailField label="Lexical Div." value={ai.divergenceScore.toFixed(3)} />}
                    {typeof ai.outputDivergenceScore === "number" && <DetailField label="Output Div." value={ai.outputDivergenceScore.toFixed(3)} />}
                    {typeof ai.memoryEntriesUsed === "number" && <DetailField label="Memory Used" value={`${ai.memoryEntriesUsed} entries`} />}
                    {typeof ai.memoryInfluenceScore === "number" && <DetailField label="Memory Influence" value={`${(ai.memoryInfluenceScore * 100).toFixed(1)}%`} />}
                    {ai.memoryIntegrityPass !== undefined && <DetailField label="Integrity" value={ai.memoryIntegrityPass ? "Pass" : "Fail"} color={ai.memoryIntegrityPass ? "text-green-400" : "text-red-400"} />}
                    {typeof ai.valuePerRunScore === "number" && <DetailField label="Value/Run" value={`${ai.valuePerRunScore}/100`} color={ai.valuePerRunScore >= 70 ? "text-green-400" : ai.valuePerRunScore >= 40 ? "text-yellow-400" : "text-red-400"} />}
                    {typeof ai.confidenceLevel === "string" && <DetailField label="Confidence" value={ai.confidenceLevel} color={ai.confidenceLevel === "High" ? "text-green-400" : ai.confidenceLevel === "Medium" ? "text-yellow-400" : "text-red-400"} />}
                    {ai.qualityGate !== undefined && (() => {
                      const qg = ai.qualityGate as Record<string, unknown>;
                      return <DetailField label="Quality Gate" value={qg.passed ? "Passed" : "Flagged"} color={qg.passed ? "text-green-400" : "text-red-400"} />;
                    })()}
                    {typeof ai.simulatedMemoryNote === "string" && <DetailField label="Sim Memory" value={ai.simulatedMemoryNote} color="text-orange-400" />}
                  </DetailSection>
                );
              })()}
              <div className="pt-2 space-y-2">
                <Link href={`/sessions/${selectedRow.id}`}>
                  <button className="w-full text-left text-xs font-mono px-3 py-2 rounded border border-white/10 text-white/50 hover:text-white/80 hover:border-white/20 transition-colors" data-testid="button-open-run">
                    Open full run view
                  </button>
                </Link>
                <Link href={`/sessions/${selectedRow.id}`}>
                  <button className="w-full text-left text-xs font-mono px-3 py-2 rounded border border-white/10 text-white/50 hover:text-white/80 hover:border-white/20 transition-colors" data-testid="button-view-run-activity">
                    View activity log
                  </button>
                </Link>
                {selectedRow.status === "completed" && (
                  <button
                    className="w-full text-left text-xs font-mono px-3 py-2 rounded border border-white/10 text-white/50 hover:text-white/80 hover:border-white/20 transition-colors flex items-center gap-2"
                    data-testid={`button-download-certificate-${selectedRow.id}`}
                    onClick={async () => {
                      try {
                        const res = await adminFetch(`/api/public/sessions/${selectedRow.id}/certificate`);
                        if (!res.ok) {
                          const errData = await res.json().catch(() => ({ message: "Failed to download certificate" }));
                          toast({ title: "Error", description: errData.message, variant: "destructive" });
                          return;
                        }
                        const blob = await res.blob();
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `proof-certificate-${selectedRow.id}.html`;
                        a.style.display = "none";
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                      } catch {
                        toast({ title: "Error", description: "Failed to download certificate.", variant: "destructive" });
                      }
                    }}
                  >
                    <Award className="w-3 h-3" />
                    Download Proof Certificate
                  </button>
                )}
              </div>
            </>
          );
        })()}
      </DetailPanel>

      <Dialog open={!!purgeTarget} onOpenChange={(open) => { if (!open) { setPurgeTarget(null); setPurgeBanIp(false); } }}>
        <DialogContent className="sm:max-w-[440px] border-destructive/30 bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="w-4 h-4" />
              Purge Session
            </DialogTitle>
            <DialogDescription>
              This will permanently delete <span className="font-mono font-bold text-foreground">Run #{purgeTarget?.id ?? ""}</span> and all associated data including audit logs, phase executions, evidence data, generated assets, and output bundles. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          {purgeTarget?.clientIp && (
            <div className="flex items-center gap-3 p-3 bg-amber-950/20 border border-amber-500/20 rounded-lg">
              <Checkbox
                id="ban-ip"
                checked={purgeBanIp}
                onCheckedChange={(checked) => setPurgeBanIp(checked === true)}
                data-testid="checkbox-ban-ip"
              />
              <Label htmlFor="ban-ip" className="text-sm cursor-pointer">
                Also ban IP address <span className="font-mono text-xs text-muted-foreground">{purgeTarget.clientIp}</span>
              </Label>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="ghost" onClick={() => { setPurgeTarget(null); setPurgeBanIp(false); }} disabled={purgeSession.isPending} data-testid="button-cancel-purge">
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={purgeSession.isPending}
              onClick={() => purgeTarget && purgeSession.mutate({ sessionId: purgeTarget.id, banIp: purgeBanIp })}
              data-testid="button-confirm-purge"
            >
              {purgeSession.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Trash2 className="w-4 h-4 mr-2" />}
              Purge Session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
