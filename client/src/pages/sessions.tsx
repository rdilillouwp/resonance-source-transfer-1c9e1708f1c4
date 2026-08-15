import { WolfPageHeader } from "@/components/wolf-page-header";
import { useState, useMemo, useEffect, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useSessions, useCreateSession } from "@/hooks/use-sessions";
import type { ProtocolDefinition } from "@shared/schema";
import { useProtocols } from "@/hooks/use-protocols";
import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, apiRequest, queryClient } from "@/lib/queryClient";
import { api, type AdminIpIntelBatchResponse, type AdminSessionsStuckResponse } from "@shared/routes";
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
import { Loader2, Play, Terminal, Shield, Lock, Check, Activity, Globe, ShieldAlert, Server, Users, AlertTriangle, Trash2, Info, Clock, RefreshCw, XCircle, Award, ShieldCheck, TriangleAlert } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { DetailPanel, DetailSection, DetailField } from "@/components/detail-panel";
import { SectionHelper } from "@/components/section-helper";
import { useToast } from "@/hooks/use-toast";
import { format, formatDistanceToNow } from "date-fns";
import { StatusBadge } from "@/components/status-badge";
import { SessionTimestamps } from "@/components/session-timestamps";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";
import type { Session } from "@shared/schema";
import type { TerminalAssessment, DeliveryTier } from "@shared/delivery-tier";
import { GATE_FAILURE_WITHHOLD_REASON } from "@shared/output-contract-gate";

type DeliveryTiersResponse = {
  enabled: boolean;
  assessments: Record<string, TerminalAssessment>;
};

const DELIVERY_TIER_FILTERS: ReadonlyArray<DeliveryTier | "ALL" | "UNRATED"> = [
  "ALL",
  "certified",
  "advisory",
  "withheld",
  "UNRATED",
];

const GATE_FILTERS = ["ALL", "gate-repaired", "gate-withheld"] as const;
type GateFilter = typeof GATE_FILTERS[number];

function sessionGateStatus(session: Session): "gate-repaired" | "gate-withheld" | null {
  if (session.withholdReason === GATE_FAILURE_WITHHOLD_REASON) return "gate-withheld";
  const ai = session.adaptiveIntelligence as Record<string, unknown> | null | undefined;
  const gate = ai?.outputContractGate as Record<string, unknown> | null | undefined;
  if (gate?.repaired === true) return "gate-repaired";
  return null;
}

function DeliveryTierBadge({ tier }: { tier: DeliveryTier | null | undefined }) {
  if (!tier) return null;
  const cls = tier === "certified"
    ? "border-cyan-500/40 text-cyan-300 bg-cyan-950/30"
    : tier === "advisory"
      ? "border-amber-500/40 text-amber-300 bg-amber-950/30"
      : "border-red-500/40 text-red-300 bg-red-950/30";
  return (
    <Badge variant="outline" className={`text-[10px] px-1.5 py-0 h-4 ${cls}`} data-testid={`badge-tier-${tier}`}>
      {tier.toUpperCase()}
    </Badge>
  );
}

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




// Task #2248 — labels no longer bake in a specific model version; the live
// default model per provider is fetched from GET /api/public/provider-defaults
// and rendered alongside the label so it can never drift from what the
// server actually dispatches.
const PROVIDERS = [
  { value: "openai", label: "OpenAI", status: "ACTIVE" },
  { value: "anthropic", label: "Anthropic", status: "COMING_SOON" },
  { value: "gemini", label: "Google Gemini", status: "COMING_SOON" },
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

  const uniqueIps = useMemo(() => {
    if (!filteredSessions) return "";
    return Array.from(new Set(filteredSessions.map(s => s.clientIp).filter((ip): ip is string => !!ip))).join(",");
  }, [filteredSessions]);

  const { data: ipIntelMap } = useQuery<AdminIpIntelBatchResponse>({
    queryKey: [api.admin.intelligence.batch.path, uniqueIps],
    queryFn: () => uniqueIps
      ? adminFetch(`${api.admin.intelligence.batch.path}?ips=${encodeURIComponent(uniqueIps)}`).then(r => r.json())
      : Promise.resolve({}),
    enabled: !!uniqueIps,
    staleTime: 60000,
  });

  const hasFailedSessions = useMemo(() => {
    return filteredSessions?.some(s => s.status === "failed" || s.status === "hardlocked") ?? false;
  }, [filteredSessions]);

  const { data: failureReasons } = useQuery<Record<string, string>>({
    queryKey: [api.admin.sessions.failureReasons.path],
    queryFn: () => adminFetch(api.admin.sessions.failureReasons.path).then(r => r.json()),
    enabled: hasFailedSessions,
    staleTime: 30000,
  });

  const { data: stuckData } = useQuery<AdminSessionsStuckResponse>({
    queryKey: [api.admin.sessions.stuck.path],
    queryFn: () => adminFetch(api.admin.sessions.stuck.path).then(r => r.json()),
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    staleTime: 15000,
  });

  // Task #2248 — live per-provider default model names, so the "New Session"
  // provider dropdown never shows a hardcoded/stale model guess.
  const { data: providerDefaultsData } = useQuery<{ models: Partial<Record<string, string>> }>({
    queryKey: ["/api/public/provider-defaults"],
    queryFn: () => fetch("/api/public/provider-defaults").then(r => r.json()),
    staleTime: 60000,
  });
  const providerDefaultModels = providerDefaultsData?.models ?? {};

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
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId] });
      queryClient.invalidateQueries({ queryKey: [api.admin.sessions.stuck.path] });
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
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId] });
      queryClient.invalidateQueries({ queryKey: [api.admin.sessions.stuck.path] });
    },
    onError: (err: Error) => {
      toast({ title: "Force fail error", description: err.message, variant: "destructive" });
    },
  });

  const [purgeTarget, setPurgeTarget] = useState<Session | null>(null);
  const [purgeBanIp, setPurgeBanIp] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const BULK_PURGE_MAX = 100;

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
      queryClient.invalidateQueries({ queryKey: [api.admin.sessions.failureReasons.path] });
      queryClient.invalidateQueries({ queryKey: [api.admin.bans.list.path] });
    },
    onError: (err: Error) => {
      toast({ title: "Purge failed", description: err.message, variant: "destructive" });
    },
  });

  const bulkPurge = useMutation({
    mutationFn: async (sessionIds: number[]) => {
      const res = await apiRequest("POST", "/api/admin/sessions/bulk-purge", { sessionIds });
      return res.json() as Promise<{
        requested: number;
        succeeded: number;
        failed: number;
        results: Array<{ sessionId: number; ok: boolean; reason?: string }>;
      }>;
    },
    onSuccess: (data) => {
      const { succeeded, failed, requested, results } = data;
      if (failed === 0) {
        toast({ title: "Bulk purge complete", description: `${succeeded} of ${requested} runs purged.` });
      } else if (succeeded === 0) {
        const firstReason = results.find(r => !r.ok)?.reason ?? "unknown";
        toast({ title: "Bulk purge failed", description: `0 of ${requested} purged. First reason: ${firstReason}`, variant: "destructive" });
      } else {
        const failedIds = results.filter(r => !r.ok).map(r => `#${r.sessionId}`).slice(0, 5).join(", ");
        toast({
          title: "Bulk purge partially completed",
          description: `${succeeded} purged, ${failed} failed (${failedIds}${failed > 5 ? "…" : ""}).`,
          variant: "destructive",
        });
      }
      setBulkConfirmOpen(false);
      setSelectedIds(new Set());
      queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
      queryClient.invalidateQueries({ queryKey: [api.admin.sessions.failureReasons.path] });
    },
    onError: (err: Error) => {
      toast({ title: "Bulk purge failed", description: err.message, variant: "destructive" });
    },
  });

  // Task #923 — pull canonical delivery tier per session for the list view.
  const { data: tiersData } = useQuery<DeliveryTiersResponse>({
    queryKey: ["/api/admin/sessions/delivery-tiers"],
    queryFn: () => adminFetch("/api/admin/sessions/delivery-tiers").then(r => r.json()),
    staleTime: 30000,
  });
  const tierAssessments = tiersData?.assessments ?? {};
  const tierFiltersEnabled = tiersData?.enabled ?? false;
  const [tierFilter, setTierFilter] = useState<typeof DELIVERY_TIER_FILTERS[number]>("ALL");
  const [gateFilter, setGateFilter] = useState<GateFilter>("ALL");

  const tierBuckets = useMemo(() => {
    const counts: Record<DeliveryTier, number> = { certified: 0, advisory: 0, withheld: 0 };
    for (const a of Object.values(tierAssessments)) {
      counts[a.delivery_tier] = (counts[a.delivery_tier] ?? 0) + 1;
    }
    return counts;
  }, [tierAssessments]);

  const tierFilteredSorted = useMemo(() => {
    if (!tierFiltersEnabled || tierFilter === "ALL") return sortedData;
    return sortedData.filter(s => {
      const tier = tierAssessments[String(s.id)]?.delivery_tier;
      if (tierFilter === "UNRATED") return !tier;
      return tier === tierFilter;
    });
  }, [sortedData, tierAssessments, tierFilter, tierFiltersEnabled]);

  const gateFilteredSorted = useMemo(() => {
    if (gateFilter === "ALL") return tierFilteredSorted;
    return tierFilteredSorted.filter(s => sessionGateStatus(s) === gateFilter);
  }, [tierFilteredSorted, gateFilter]);

  const displayData = showAllRows ? gateFilteredSorted : gateFilteredSorted.slice(0, ROW_LIMIT);
  const hasMoreRows = gateFilteredSorted.length > ROW_LIMIT;

  // Reconcile selection when filters change: drop ids that are no longer in
  // the current filtered set so admins don't accidentally bulk-purge rows
  // they can no longer see.
  useEffect(() => {
    setSelectedIds(prev => {
      if (prev.size === 0) return prev;
      const visibleSet = new Set(gateFilteredSorted.map(s => s.id));
      let changed = false;
      const next = new Set<number>();
      for (const id of prev) {
        if (visibleSet.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [gateFilteredSorted]);

  const visibleSelectedIds = useMemo(
    () => displayData.filter(s => selectedIds.has(s.id)).map(s => s.id),
    [displayData, selectedIds],
  );
  const allVisibleSelected = displayData.length > 0 && visibleSelectedIds.length === displayData.length;
  const someVisibleSelected = visibleSelectedIds.length > 0 && !allVisibleSelected;
  const toggleSelectAllVisible = (checked: boolean) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (checked) {
        for (const s of displayData) next.add(s.id);
      } else {
        for (const s of displayData) next.delete(s.id);
      }
      return next;
    });
  };
  const toggleSelectOne = (sessionId: number, checked: boolean) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (checked) next.add(sessionId);
      else next.delete(sessionId);
      return next;
    });
  };
  const selectionCount = selectedIds.size;
  const overSelectionLimit = selectionCount > BULK_PURGE_MAX;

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

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-1.5 sm:gap-2 text-[10px] sm:text-xs font-mono flex-wrap">
            <span className="px-1.5 sm:px-2 py-1 bg-blue-950/30 border border-blue-900/30 text-blue-400 rounded whitespace-nowrap">{activeSessions.length} RUNNING</span>
            <span className="px-1.5 sm:px-2 py-1 bg-red-950/30 border border-red-900/30 text-destructive rounded whitespace-nowrap">{lockedSessions.length} BLOCKED</span>
            <span className="px-1.5 sm:px-2 py-1 bg-green-950/30 border border-green-900/30 text-green-400 rounded whitespace-nowrap">{completedSessions.length} DONE</span>
            {tierFiltersEnabled && (
              <>
                <span className="px-1.5 sm:px-2 py-1 bg-cyan-950/30 border border-cyan-900/30 text-cyan-400 rounded whitespace-nowrap" data-testid="tier-count-certified">{tierBuckets.certified} CERT</span>
                <span className="px-1.5 sm:px-2 py-1 bg-amber-950/30 border border-amber-900/30 text-amber-400 rounded whitespace-nowrap" data-testid="tier-count-provisional">{tierBuckets.advisory} PROV</span>
                <span className="px-1.5 sm:px-2 py-1 bg-red-950/30 border border-red-900/30 text-red-400 rounded whitespace-nowrap" data-testid="tier-count-failed">{tierBuckets.withheld} FAIL</span>
              </>
            )}
          </div>
          {tierFiltersEnabled && (
            <Select value={tierFilter} onValueChange={(v) => setTierFilter(v as typeof DELIVERY_TIER_FILTERS[number])}>
              <SelectTrigger className="w-[140px] h-8 text-xs" data-testid="select-tier-filter">
                <SelectValue placeholder="All tiers" />
              </SelectTrigger>
              <SelectContent>
                {DELIVERY_TIER_FILTERS.map(t => (
                  <SelectItem key={t} value={t} data-testid={`option-tier-${t.toLowerCase()}`}>
                    {t === "ALL" ? "All tiers" : t === "UNRATED" ? "Unrated" : t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Select value={gateFilter} onValueChange={(v) => setGateFilter(v as GateFilter)}>
            <SelectTrigger className="w-[150px] h-8 text-xs" data-testid="select-gate-filter">
              <ShieldCheck className="w-3 h-3 mr-1 opacity-60" />
              <SelectValue placeholder="All gate states" />
            </SelectTrigger>
            <SelectContent>
              {GATE_FILTERS.map(g => (
                <SelectItem key={g} value={g} data-testid={`option-gate-${g.toLowerCase()}`}>
                  {g === "ALL" ? "All gate states" : g === "gate-repaired" ? "Gate repaired" : "Gate withheld"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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
                            <span className="text-xs font-mono text-muted-foreground" data-testid={`text-provider-model-${prov.value}`}>
                              {providerDefaultModels[prov.value] || "Provider default"}
                            </span>
                            <span className={`text-xs font-mono px-1 py-0.5 rounded ${prov.status === "ACTIVE" ? "bg-green-950/40 text-green-400" : "bg-black/40 text-muted-foreground"}`}>
                              {prov.status === "COMING_SOON" ? "Coming Soon" : prov.status}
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

      {selectionCount > 0 && (
        <div
          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-2.5 rounded-lg border border-destructive/30 bg-destructive/5"
          data-testid="bulk-action-toolbar"
        >
          <div className="flex items-center gap-3 text-sm">
            <span className="font-mono text-destructive" data-testid="text-bulk-selection-count">
              {selectionCount} selected
            </span>
            {overSelectionLimit && (
              <span className="text-xs text-amber-400" data-testid="text-bulk-limit-warning">
                Maximum {BULK_PURGE_MAX} per bulk action — narrow your selection.
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              className="text-xs"
              onClick={() => setSelectedIds(new Set())}
              data-testid="button-bulk-clear-selection"
            >
              Clear
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={overSelectionLimit || bulkPurge.isPending}
              onClick={() => setBulkConfirmOpen(true)}
              data-testid="button-bulk-purge-open"
            >
              <Trash2 className="w-3.5 h-3.5 mr-1.5" />
              Purge {selectionCount}
            </Button>
          </div>
        </div>
      )}

      <Card className="">
        <CardContent className="p-0">
          {isLoadingSessions || isLoadingProtocols ? (
            <div className="p-4 space-y-3 overflow-x-auto" data-testid="skeleton-sessions">
              <div className="min-w-[600px]">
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
                  <TableHead className="w-[36px]">
                    <Checkbox
                      checked={allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false}
                      onCheckedChange={(checked) => toggleSelectAllVisible(checked === true)}
                      data-testid="checkbox-select-all-sessions"
                      aria-label="Select all sessions on this page"
                    />
                  </TableHead>
                  <TableHead className={`w-[100px] ${sortHeaderClass}`} onClick={() => toggleSort("id")} data-testid="sort-session-id">
                    Session{sortIndicator("id", sortConfig)}
                  </TableHead>
                  <TableHead>Run Rule</TableHead>
                  <TableHead className={sortHeaderClass} onClick={() => toggleSort("status")} data-testid="sort-session-status">
                    Status{sortIndicator("status", sortConfig)}
                  </TableHead>
                  <TableHead className="hidden md:table-cell">Reason</TableHead>
                  <TableHead className="hidden lg:table-cell">Origin</TableHead>
                  <TableHead className="hidden md:table-cell">Progress</TableHead>
                  <TableHead className={`hidden md:table-cell ${sortHeaderClass}`} onClick={() => toggleSort("provider")} data-testid="sort-session-provider">
                    Provider{sortIndicator("provider", sortConfig)}
                  </TableHead>
                  <TableHead className={`hidden md:table-cell ${sortHeaderClass}`} onClick={() => toggleSort("createdAt")} data-testid="sort-session-createdAt">
                    Timing{sortIndicator("createdAt", sortConfig)}
                  </TableHead>
                  <TableHead className="text-right">Action</TableHead>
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
                      <TableCell className="w-[36px]" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={selectedIds.has(session.id)}
                          onCheckedChange={(checked) => toggleSelectOne(session.id, checked === true)}
                          data-testid={`checkbox-select-session-${session.id}`}
                          aria-label={`Select run ${session.id}`}
                        />
                      </TableCell>
                      <TableCell className="font-mono text-sm">
                        <div className="flex items-center gap-1.5">
                          <span className="text-muted-foreground">Run #</span>
                          <span>{session.id}</span>
                          {session.priorSessionId && (
                            <span className="text-xs px-1 py-0 rounded border border-amber-500/30 text-amber-400/70 bg-amber-950/20" data-testid={`prior-badge-${session.id}`}>
                              F/U #{session.priorSessionId}
                            </span>
                          )}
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
                          {tierFiltersEnabled && (
                            <DeliveryTierBadge tier={tierAssessments[String(session.id)]?.delivery_tier ?? null} />
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell" data-testid={`cell-failure-reason-${session.id}`}>
                        {(session.status === "failed" || session.status === "hardlocked") ? (
                          <div className="flex flex-col gap-1">
                            {(() => {
                              const stdErr = session.standardError;
                              const isSynthFail = stdErr?.startsWith("SYNTHESIS_FAILURE:") || stdErr?.startsWith("RETRY_SYNTHESIS_FAILURE:");
                              const synthReason = isSynthFail && stdErr
                                ? stdErr.replace(/^(SYNTHESIS_FAILURE|RETRY_SYNTHESIS_FAILURE):\s*/, "").slice(0, 200)
                                : null;
                              const generalReason = failureReasons?.[session.id];
                              if (isSynthFail) {
                                return (
                                  <>
                                    <Badge variant="outline" className="text-xs px-1 py-0 h-4 w-fit border-amber-500/40 text-amber-400 bg-amber-950/30" data-testid={`badge-synth-fail-${session.id}`}>
                                      SYNTHESIS FAILED
                                    </Badge>
                                    {synthReason && (
                                      <TooltipProvider>
                                        <Tooltip>
                                          <TooltipTrigger asChild>
                                            <span className="text-xs text-amber-400/70 truncate max-w-[200px] block" data-testid={`text-synth-fail-reason-${session.id}`}>{synthReason}</span>
                                          </TooltipTrigger>
                                          <TooltipContent side="top" className="max-w-[min(400px,90vw)] text-xs">{synthReason}</TooltipContent>
                                        </Tooltip>
                                      </TooltipProvider>
                                    )}
                                  </>
                                );
                              }
                              if (generalReason) {
                                return (
                                  <TooltipProvider>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <div className="flex items-center gap-1 max-w-[200px]">
                                          <AlertTriangle className="w-3 h-3 shrink-0 text-destructive" />
                                          <span className="text-xs text-muted-foreground truncate">{generalReason}</span>
                                        </div>
                                      </TooltipTrigger>
                                      <TooltipContent side="top" className="max-w-[min(400px,90vw)] text-xs">{generalReason}</TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>
                                );
                              }
                              return <span className="text-muted-foreground/30">-</span>;
                            })()}
                          </div>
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
                        <div className="space-y-1 w-32">
                          <div className="flex justify-between text-xs font-mono text-muted-foreground">
                            <span>{session.currentPhaseIndex}/{totalPhases}</span>
                            <span>{phasePct}%</span>
                          </div>
                          <div className="h-1 bg-black/40 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${session.status === "hardlocked" ? "bg-destructive" : session.status === "completed" && (session.outputStatus === "withheld" || session.outputStatus === "missing" || session.outputStatus === "partial") ? "bg-yellow-500" : session.status === "completed" ? "bg-green-500" : "bg-primary"}`}
                              style={{ width: `${phasePct}%` }}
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
                                className="text-xs font-mono text-muted-foreground/60 hover:text-muted-foreground hover:bg-white/5 border border-white/8 hover:border-white/15 h-7 px-2"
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
          const aiMeta = selectedRow.adaptiveIntelligence as Record<string, unknown> | null | undefined;
          const finalPublicAnswerSource = typeof aiMeta?.finalPublicAnswerSource === "string" ? aiMeta.finalPublicAnswerSource : null;
          const isProvisionalFallback = finalPublicAnswerSource === "provisional_baseline_fallback";

          return (
            <>
              {isProvisionalFallback && (
                <div
                  className="mb-3 flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2.5"
                  data-testid="banner-provisional-fallback"
                >
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant="outline"
                        className="border-amber-500/50 bg-amber-950/40 text-amber-300 text-[10px] px-1.5 py-0 h-4 font-mono tracking-wide"
                        data-testid="badge-provisional-fallback"
                      >
                        PROVISIONAL FALLBACK
                      </Badge>
                      <span className="font-mono text-[10px] text-amber-400/70" data-testid="text-provisional-fallback-source">
                        source: {finalPublicAnswerSource}
                      </span>
                    </div>
                    <p className="text-xs text-amber-300/80">
                      This session's public answer was served from the standard AI baseline, not the full protocol synthesis. Review the phase timeline to investigate why synthesis did not produce a valid output.
                    </p>
                    <Link href={`/sessions/${selectedRow.id}`}>
                      <button
                        className="mt-0.5 text-[11px] font-mono text-amber-400/80 underline underline-offset-2 hover:text-amber-300 transition-colors"
                        data-testid="link-provisional-fallback-phase-timeline"
                      >
                        View phase timeline →
                      </button>
                    </Link>
                  </div>
                </div>
              )}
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
                const gate = ai.outputContractGate as Record<string, unknown> | null | undefined;
                return (
                  <>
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
                    {gate && (
                      <DetailSection title="Output Contract Gate">
                        <div data-testid="field-gate-result">
                          <DetailField
                            label="Assertion result"
                            value={gate.pass ? "Pass" : gate.repaired ? "Fail → repaired" : "Fail → withheld"}
                            color={gate.pass ? "text-green-400" : gate.repaired ? "text-amber-400" : "text-red-400"}
                          />
                        </div>
                        {!gate.pass && Array.isArray(gate.failedAssertions) && gate.failedAssertions.length > 0 && (
                          <div className="flex flex-col gap-1" data-testid="field-gate-failed-assertions">
                            <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest">Failed assertions</span>
                            <div className="flex flex-wrap gap-1">
                              {(gate.failedAssertions as string[]).map((a) => (
                                <Badge key={a} variant="outline" className="text-[10px] font-mono border-red-500/30 text-red-300/80 bg-red-950/20" data-testid={`badge-failed-assertion-${a}`}>
                                  {a}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        )}
                        {gate.repaired === true && Array.isArray(gate.repairFailedAssertions) && gate.repairFailedAssertions.length === 0 && (
                          <DetailField label="Repair" value="Succeeded — body substituted" color="text-amber-300" />
                        )}
                        {gate.repaired === false && Array.isArray(gate.repairFailedAssertions) && gate.repairFailedAssertions.length > 0 && (
                          <div className="flex flex-col gap-1" data-testid="field-gate-repair-failures">
                            <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest">Repair also failed</span>
                            <div className="flex flex-wrap gap-1">
                              {(gate.repairFailedAssertions as string[]).map((a) => (
                                <Badge key={a} variant="outline" className="text-[10px] font-mono border-orange-500/30 text-orange-300/80 bg-orange-950/20" data-testid={`badge-repair-assertion-${a}`}>
                                  {a}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        )}
                      </DetailSection>
                    )}
                  </>
                );
              })()}
              <div className="pt-2 space-y-2">
                <Link href={`/sessions/${selectedRow.id}`}>
                  <button className="w-full text-left text-xs font-mono px-3 py-2 rounded border border-white/10 text-muted-foreground hover:text-foreground/80 hover:border-white/20 transition-colors" data-testid="button-open-run">
                    Open full run view
                  </button>
                </Link>
                <Link href={`/sessions/${selectedRow.id}`}>
                  <button className="w-full text-left text-xs font-mono px-3 py-2 rounded border border-white/10 text-muted-foreground hover:text-foreground/80 hover:border-white/20 transition-colors" data-testid="button-view-run-activity">
                    View activity log
                  </button>
                </Link>
                {selectedRow.status === "completed" && (
                  <button
                    className="w-full text-left text-xs font-mono px-3 py-2 rounded border border-white/10 text-muted-foreground hover:text-foreground/80 hover:border-white/20 transition-colors flex items-center gap-2"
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

      <Dialog open={bulkConfirmOpen} onOpenChange={(open) => { if (!open && !bulkPurge.isPending) setBulkConfirmOpen(false); }}>
        <DialogContent className="sm:max-w-[460px] border-destructive/30 bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="w-4 h-4" />
              Bulk Purge Sessions
            </DialogTitle>
            <DialogDescription>
              You are about to permanently delete{" "}
              <span className="font-mono font-bold text-foreground" data-testid="text-bulk-confirm-count">
                {selectionCount} run{selectionCount === 1 ? "" : "s"}
              </span>{" "}
              and all associated data: audit logs, phase executions, evidence data, generated assets, and output bundles.{" "}
              <span className="text-destructive font-semibold">This action cannot be undone.</span>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="ghost"
              onClick={() => setBulkConfirmOpen(false)}
              disabled={bulkPurge.isPending}
              data-testid="button-cancel-bulk-purge"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={bulkPurge.isPending || selectionCount === 0 || overSelectionLimit}
              onClick={() => bulkPurge.mutate(Array.from(selectedIds))}
              data-testid="button-confirm-bulk-purge"
            >
              {bulkPurge.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Trash2 className="w-4 h-4 mr-2" />}
              Purge {selectionCount} run{selectionCount === 1 ? "" : "s"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
