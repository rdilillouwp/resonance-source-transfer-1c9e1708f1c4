import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { useToast } from "@/hooks/use-toast";
import {
  Loader2, Flag, AlertCircle, CheckCircle2, EyeOff, Clock,
  ChevronDown, ChevronRight, ExternalLink, RefreshCw, X,
} from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { Link } from "wouter";

const CATEGORIES: Record<string, string> = {
  stuck: "Analysis stuck / failed",
  wrong_result: "Result doesn't seem right",
  too_slow: "Took too long / timed out",
  visual_bug: "Visual / UI issue",
  other: "Other",
};

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  open: { label: "Open", color: "bg-red-500/10 text-red-400 border-red-500/20", icon: <AlertCircle className="w-3 h-3" /> },
  investigating: { label: "Investigating", color: "bg-amber-500/10 text-amber-400 border-amber-500/20", icon: <Clock className="w-3 h-3" /> },
  resolved: { label: "Resolved", color: "bg-green-500/10 text-green-400 border-green-500/20", icon: <CheckCircle2 className="w-3 h-3" /> },
  dismissed: { label: "Dismissed", color: "bg-zinc-500/10 text-zinc-400 border-zinc-500/20", icon: <EyeOff className="w-3 h-3" /> },
};

interface UserReport {
  id: number;
  sessionId: number | null;
  inviteCode: string | null;
  category: string;
  description: string | null;
  sessionStatus: string | null;
  phaseIndex: number | null;
  lastError: string | null;
  priority: string;
  status: string;
  adminNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

interface ReportsResponse {
  reports: UserReport[];
  total: number;
}

interface CountsResponse {
  open: number;
  investigating: number;
  resolved: number;
  dismissed: number;
}

function StatCard({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <Card className="glass-panel">
      <CardContent className="p-4">
        <div className={`text-2xl font-mono font-bold ${color}`}>{value}</div>
        <div className="text-xs text-muted-foreground mt-0.5 uppercase tracking-wider font-mono">{label}</div>
      </CardContent>
    </Card>
  );
}

function ReportRow({
  report,
  selected,
  onToggleSelect,
  onUpdated,
}: {
  report: UserReport;
  selected: boolean;
  onToggleSelect: () => void;
  onUpdated: () => void;
}) {
  const { toast } = useToast();
  const [expanded, setExpanded] = useState(false);
  const [note, setNote] = useState(report.adminNote ?? "");
  const [savingNote, setSavingNote] = useState(false);

  const updateMutation = useMutation({
    mutationFn: async (data: { status?: string; adminNote?: string }) => {
      const res = await adminFetch(`/api/admin/reports/${report.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error("Update failed");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/reports"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/reports/count"] });
      onUpdated();
    },
    onError: () => toast({ title: "Update failed", variant: "destructive" }),
  });

  const statusCfg = STATUS_CONFIG[report.status] ?? STATUS_CONFIG.open;

  const handleSaveNote = async () => {
    setSavingNote(true);
    try {
      await updateMutation.mutateAsync({ adminNote: note });
      toast({ title: "Note saved" });
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <>
      <tr
        className={`border-b border-white/5 hover:bg-white/[0.02] transition-colors cursor-pointer ${selected ? "bg-primary/5" : ""}`}
        onClick={() => setExpanded(e => !e)}
      >
        <td className="p-3 w-10" onClick={e => { e.stopPropagation(); onToggleSelect(); }}>
          <Checkbox checked={selected} onCheckedChange={onToggleSelect} data-testid={`checkbox-report-${report.id}`} />
        </td>
        <td className="p-3">
          <div className="flex items-center gap-2">
            {report.priority === "high" && (
              <Badge className="bg-red-500/10 text-red-400 border-red-500/20 text-xs px-1.5 py-0.5">HIGH</Badge>
            )}
            <span className="text-xs font-mono text-white/80">{CATEGORIES[report.category] ?? report.category}</span>
          </div>
        </td>
        <td className="p-3 max-w-xs">
          <p className="text-xs text-muted-foreground truncate">
            {report.description ?? <span className="italic opacity-50">No description</span>}
          </p>
        </td>
        <td className="p-3">
          {report.sessionId ? (
            <Link
              href={`/sessions/${report.sessionId}`}
              onClick={e => e.stopPropagation()}
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
              data-testid={`link-report-session-${report.id}`}
            >
              #{report.sessionId} <ExternalLink className="w-3 h-3" />
            </Link>
          ) : (
            <span className="text-xs text-muted-foreground/40">—</span>
          )}
        </td>
        <td className="p-3">
          <span className="text-xs text-muted-foreground font-mono">
            {formatDistanceToNow(new Date(report.createdAt), { addSuffix: true })}
          </span>
        </td>
        <td className="p-3">
          <Badge className={`${statusCfg.color} flex items-center gap-1 w-fit text-xs px-2 py-0.5`}>
            {statusCfg.icon}
            {statusCfg.label}
          </Badge>
        </td>
        <td className="p-3 text-right">
          {expanded ? <ChevronDown className="w-4 h-4 text-muted-foreground ml-auto" /> : <ChevronRight className="w-4 h-4 text-muted-foreground ml-auto" />}
        </td>
      </tr>
      {expanded && (
        <tr className="border-b border-white/5 bg-white/[0.015]">
          <td colSpan={7} className="p-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">Description</p>
                  <p className="text-sm text-white/80">{report.description ?? <span className="italic text-muted-foreground">None provided</span>}</p>
                </div>
                {(report.sessionStatus || report.phaseIndex != null || report.lastError) && (
                  <div>
                    <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1.5">Session Context at Report Time</p>
                    <div className="space-y-1 font-mono text-xs text-white/60">
                      {report.sessionStatus && <p>Status: <span className="text-white/80">{report.sessionStatus}</span></p>}
                      {report.phaseIndex != null && <p>Phase: <span className="text-white/80">{report.phaseIndex + 1}</span></p>}
                      {report.lastError && <p>Last error: <span className="text-white/80">{report.lastError}</span></p>}
                    </div>
                  </div>
                )}
                <div>
                  <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">Reported</p>
                  <p className="text-xs text-white/60 font-mono">{format(new Date(report.createdAt), "MMM d, yyyy 'at' h:mm a")}</p>
                </div>
              </div>
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1.5">Admin Note</p>
                  <Textarea
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    placeholder="Add investigation notes…"
                    className="text-xs font-mono h-20 resize-none bg-white/5 border-white/10"
                    data-testid={`textarea-admin-note-${report.id}`}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-2 text-xs h-7 border-white/10"
                    onClick={handleSaveNote}
                    disabled={savingNote}
                    data-testid={`button-save-note-${report.id}`}
                  >
                    {savingNote ? <Loader2 className="w-3 h-3 animate-spin" /> : "Save Note"}
                  </Button>
                </div>
                <div>
                  <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1.5">Update Status</p>
                  <div className="flex flex-wrap gap-2">
                    {["investigating", "resolved", "dismissed"].filter(s => s !== report.status).map(s => (
                      <Button
                        key={s}
                        size="sm"
                        variant="outline"
                        className={`text-xs h-7 border-white/10 ${s === "resolved" ? "border-green-500/30 text-green-400 hover:bg-green-500/10" : s === "investigating" ? "border-amber-500/30 text-amber-400 hover:bg-amber-500/10" : "border-zinc-500/30 text-zinc-400"}`}
                        onClick={() => updateMutation.mutate({ status: s })}
                        disabled={updateMutation.isPending}
                        data-testid={`button-status-${s}-${report.id}`}
                      >
                        {STATUS_CONFIG[s]?.label}
                      </Button>
                    ))}
                    {report.status !== "open" && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs h-7 border-white/10 border-red-500/20 text-red-400 hover:bg-red-500/10"
                        onClick={() => updateMutation.mutate({ status: "open" })}
                        disabled={updateMutation.isPending}
                        data-testid={`button-status-reopen-${report.id}`}
                      >
                        Reopen
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

export default function AdminReports() {
  const { toast } = useToast();
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [page, setPage] = useState(0);
  const pageSize = 50;

  const { data: counts } = useQuery<CountsResponse>({
    queryKey: ["/api/admin/reports/count"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/reports/count");
      if (!res.ok) throw new Error("Failed to load counts");
      return res.json();
    },
    refetchInterval: 30000,
  });

  const { data, isLoading, refetch } = useQuery<ReportsResponse>({
    queryKey: ["/api/admin/reports", statusFilter, categoryFilter, page],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (categoryFilter !== "all") params.set("category", categoryFilter);
      params.set("limit", String(pageSize));
      params.set("offset", String(page * pageSize));
      const res = await adminFetch(`/api/admin/reports?${params}`);
      if (!res.ok) throw new Error("Failed to load reports");
      return res.json();
    },
    refetchInterval: 60000,
  });

  const bulkMutation = useMutation({
    mutationFn: async ({ ids, status }: { ids: number[]; status: string }) => {
      await Promise.all(ids.map(id =>
        adminFetch(`/api/admin/reports/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        })
      ));
    },
    onSuccess: () => {
      setSelectedIds(new Set());
      queryClient.invalidateQueries({ queryKey: ["/api/admin/reports"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/reports/count"] });
      toast({ title: "Reports updated" });
    },
    onError: () => toast({ title: "Bulk update failed", variant: "destructive" }),
  });

  const reports = data?.reports ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.ceil(total / pageSize);

  const toggleSelect = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedIds.size === reports.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(reports.map(r => r.id)));
    }
  };

  const categoryBreakdown = reports.reduce<Record<string, number>>((acc, r) => {
    acc[r.category] = (acc[r.category] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="space-y-6 p-6">
      <WolfPageHeader
        title="Issue Reports"
        subtitle="User-submitted reports and investigation queue"
        icon={<Flag className="w-5 h-5 text-red-400" />}
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard label="Open" value={counts?.open ?? 0} color="text-red-400" />
        <StatCard label="Investigating" value={counts?.investigating ?? 0} color="text-amber-400" />
        <StatCard label="Resolved" value={counts?.resolved ?? 0} color="text-green-400" />
        <StatCard label="Dismissed" value={counts?.dismissed ?? 0} color="text-zinc-400" />
      </div>

      {Object.keys(categoryBreakdown).length > 0 && (
        <Card className="glass-panel">
          <CardContent className="p-4">
            <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-3">Pattern Breakdown (current filter)</p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(categoryBreakdown).map(([cat, count]) => (
                <Badge key={cat} className="bg-white/5 text-white/60 border-white/10 font-mono text-xs">
                  {CATEGORIES[cat] ?? cat}: {count}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Select value={statusFilter} onValueChange={v => { setStatusFilter(v); setPage(0); setSelectedIds(new Set()); }}>
          <SelectTrigger className="w-40 text-xs bg-white/5 border-white/10" data-testid="select-status-filter">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="investigating">Investigating</SelectItem>
            <SelectItem value="resolved">Resolved</SelectItem>
            <SelectItem value="dismissed">Dismissed</SelectItem>
          </SelectContent>
        </Select>

        <Select value={categoryFilter} onValueChange={v => { setCategoryFilter(v); setPage(0); setSelectedIds(new Set()); }}>
          <SelectTrigger className="w-52 text-xs bg-white/5 border-white/10" data-testid="select-category-filter">
            <SelectValue placeholder="All categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {Object.entries(CATEGORIES).map(([key, label]) => (
              <SelectItem key={key} value={key}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {(statusFilter !== "all" || categoryFilter !== "all") && (
          <Button
            variant="ghost"
            size="sm"
            className="text-xs text-muted-foreground h-8"
            onClick={() => { setStatusFilter("all"); setCategoryFilter("all"); setPage(0); }}
            data-testid="button-clear-filters"
          >
            <X className="w-3 h-3 mr-1" /> Clear filters
          </Button>
        )}

        <Button variant="ghost" size="sm" className="text-xs h-8 ml-auto text-muted-foreground" onClick={() => refetch()} data-testid="button-refresh-reports">
          <RefreshCw className="w-3 h-3 mr-1" /> Refresh
        </Button>
      </div>

      {selectedIds.size > 0 && (
        <div className="flex items-center gap-3 p-3 rounded-lg bg-primary/5 border border-primary/20" data-testid="bulk-actions-bar">
          <span className="text-xs font-mono text-white/60">{selectedIds.size} selected</span>
          <Button size="sm" variant="outline" className="text-xs h-7 border-amber-500/30 text-amber-400 hover:bg-amber-500/10"
            onClick={() => bulkMutation.mutate({ ids: Array.from(selectedIds), status: "investigating" })}
            disabled={bulkMutation.isPending}
            data-testid="button-bulk-investigating"
          >
            Mark Investigating
          </Button>
          <Button size="sm" variant="outline" className="text-xs h-7 border-green-500/30 text-green-400 hover:bg-green-500/10"
            onClick={() => bulkMutation.mutate({ ids: Array.from(selectedIds), status: "resolved" })}
            disabled={bulkMutation.isPending}
            data-testid="button-bulk-resolve"
          >
            Resolve
          </Button>
          <Button size="sm" variant="outline" className="text-xs h-7 border-zinc-500/30 text-zinc-400"
            onClick={() => bulkMutation.mutate({ ids: Array.from(selectedIds), status: "dismissed" })}
            disabled={bulkMutation.isPending}
            data-testid="button-bulk-dismiss"
          >
            Dismiss
          </Button>
          <Button size="sm" variant="ghost" className="text-xs h-7 ml-auto text-muted-foreground"
            onClick={() => setSelectedIds(new Set())}
            data-testid="button-clear-selection"
          >
            <X className="w-3 h-3 mr-1" /> Clear
          </Button>
        </div>
      )}

      <Card className="glass-panel overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center p-12">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : reports.length === 0 ? (
            <div className="text-center p-12">
              <Flag className="w-8 h-8 text-muted-foreground/30 mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">No reports found</p>
              {(statusFilter !== "all" || categoryFilter !== "all") && (
                <p className="text-xs text-muted-foreground/60 mt-1">Try clearing the filters</p>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left" data-testid="table-reports">
                <thead>
                  <tr className="border-b border-white/5 bg-white/[0.02]">
                    <th className="p-3 w-10">
                      <Checkbox
                        checked={selectedIds.size === reports.length && reports.length > 0}
                        onCheckedChange={toggleAll}
                        data-testid="checkbox-select-all"
                      />
                    </th>
                    <th className="p-3 text-xs font-mono text-muted-foreground uppercase tracking-wider">Category</th>
                    <th className="p-3 text-xs font-mono text-muted-foreground uppercase tracking-wider">Description</th>
                    <th className="p-3 text-xs font-mono text-muted-foreground uppercase tracking-wider">Session</th>
                    <th className="p-3 text-xs font-mono text-muted-foreground uppercase tracking-wider">Reported</th>
                    <th className="p-3 text-xs font-mono text-muted-foreground uppercase tracking-wider">Status</th>
                    <th className="p-3 w-8" />
                  </tr>
                </thead>
                <tbody>
                  {reports.map(report => (
                    <ReportRow
                      key={report.id}
                      report={report}
                      selected={selectedIds.has(report.id)}
                      onToggleSelect={() => toggleSelect(report.id)}
                      onUpdated={() => {}}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
          <span>{total} total reports</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="h-7 text-xs border-white/10" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0} data-testid="button-prev-page">
              Previous
            </Button>
            <span>Page {page + 1} of {totalPages}</span>
            <Button variant="outline" size="sm" className="h-7 text-xs border-white/10" onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1} data-testid="button-next-page">
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
