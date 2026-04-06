import { WolfPageHeader } from "@/components/wolf-page-header";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Loader2, Zap, DollarSign, Server, Wifi, Search, BarChart3, Database, Droplets, ChevronDown, ChevronRight } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { format } from "date-fns";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";
import { useState, useMemo, useEffect } from "react";
import { Link, useSearch } from "wouter";
import { DetailPanel, DetailSection, DetailField } from "@/components/detail-panel";
import { EnrichedIpPanel } from "@/components/enriched-ip-panel";
import { SectionHelper } from "@/components/section-helper";

type SessionUsage = {
  sessionId: number;
  clientIp: string | null;
  status: string;
  routeProfile: string | null;
  provider: string | null;
  createdAt: string;
  accessCode: string | null;
  accessLabel: string | null;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  estimatedWaterLiters: number;
};

type IpUsage = {
  clientIp: string | null;
  sessionCount: number;
  totalTokens: number;
  estimatedCostUsd: number;
  estimatedWaterLiters: number;
  accessCode: string | null;
  accessLabel: string | null;
  city: string | null;
  country: string | null;
  countryCode: string | null;
  isVpn: boolean;
};

type UsageSummary = {
  totalSessions: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  totalCostUsd: number;
  totalWaterLiters: number;
};

type UsageData = {
  sessions: SessionUsage[];
  byIp: IpUsage[];
  summary: UsageSummary;
  waterRateLitersPer1m: number;
};

function fmt(n: number) {
  return n.toLocaleString();
}

function fmtCost(n: number) {
  return `$${n.toFixed(4)}`;
}

function fmtWater(liters: number) {
  if (liters < 0.001) return "<0.001 L";
  if (liters < 1) return `${(liters * 1000).toFixed(1)} mL`;
  return `${liters.toFixed(3)} L`;
}

function statusBadge(status: string) {
  const map: Record<string, { bg: string; text: string; border: string; label: string }> = {
    completed: { bg: "bg-green-950/40", text: "text-green-400", border: "border-green-500/25", label: "COMPLETED" },
    hardlocked: { bg: "bg-red-950/40", text: "text-red-400", border: "border-red-500/25", label: "BLOCKED" },
    failed: { bg: "bg-red-950/30", text: "text-red-400/70", border: "border-red-500/20", label: "FAILED" },
    in_progress: { bg: "bg-blue-950/40", text: "text-blue-400", border: "border-blue-500/25", label: "IN PROGRESS" },
  };
  const s = map[status] ?? { bg: "bg-white/5", text: "text-white/65", border: "border-white/10", label: status.replace("_", " ").toUpperCase() };
  return (
    <Badge variant="outline" className={`h-5 px-1.5 text-xs font-mono font-bold ${s.bg} ${s.text} ${s.border}`}>
      {s.label}
    </Badge>
  );
}

type IpSortKey = "clientIp" | "sessionCount" | "totalTokens" | "estimatedCostUsd";
type SessionSortKey = "sessionId" | "createdAt" | "clientIp" | "routeProfile" | "status" | "promptTokens" | "completionTokens" | "totalTokens" | "estimatedCostUsd" | "estimatedWaterLiters";

const ipComparators: Record<IpSortKey, (a: IpUsage, b: IpUsage) => number> = {
  clientIp: (a, b) => (a.clientIp ?? "").localeCompare(b.clientIp ?? ""),
  sessionCount: (a, b) => a.sessionCount - b.sessionCount,
  totalTokens: (a, b) => a.totalTokens - b.totalTokens,
  estimatedCostUsd: (a, b) => a.estimatedCostUsd - b.estimatedCostUsd,
};

const sessionComparators: Record<SessionSortKey, (a: SessionUsage, b: SessionUsage) => number> = {
  sessionId: (a, b) => a.sessionId - b.sessionId,
  createdAt: (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  clientIp: (a, b) => (a.clientIp ?? "").localeCompare(b.clientIp ?? ""),
  routeProfile: (a, b) => (a.routeProfile ?? "").localeCompare(b.routeProfile ?? ""),
  status: (a, b) => a.status.localeCompare(b.status),
  promptTokens: (a, b) => a.promptTokens - b.promptTokens,
  completionTokens: (a, b) => a.completionTokens - b.completionTokens,
  totalTokens: (a, b) => a.totalTokens - b.totalTokens,
  estimatedCostUsd: (a, b) => a.estimatedCostUsd - b.estimatedCostUsd,
  estimatedWaterLiters: (a, b) => a.estimatedWaterLiters - b.estimatedWaterLiters,
};

const sortBtnClass = "text-xs font-mono text-white/55 uppercase cursor-pointer select-none hover:text-white/65 transition-colors whitespace-nowrap inline-flex items-center gap-1";

export default function AdminUsage() {
  const searchStr = useSearch();
  const urlIp = new URLSearchParams(searchStr).get("ip");
  const [ipFilter, setIpFilter] = useState(urlIp || "");
  const [showAllIps, setShowAllIps] = useState(false);
  const [showAllSessions, setShowAllSessions] = useState(false);
  const ROW_LIMIT = 10;
  const [ipSectionOpen, setIpSectionOpen] = useState(!!urlIp);
  const [sessionSectionOpen, setSessionSectionOpen] = useState(!!urlIp);
  const [sessionFilter, setSessionFilter] = useState(urlIp || "");
  const [selectedIpAddr, setSelectedIpAddr] = useState<string | null>(null);
  const [selectedIpName, setSelectedIpName] = useState<string | undefined>(undefined);
  const [selectedSession, setSelectedSession] = useState<SessionUsage | null>(null);

  useEffect(() => {
    const ip = new URLSearchParams(searchStr).get("ip");
    if (ip) {
      setIpFilter(ip);
      setSessionFilter(ip);
      setIpSectionOpen(true);
      setSessionSectionOpen(true);
    }
  }, [searchStr]);

  const { data, isLoading, error } = useQuery<UsageData>({
    queryKey: ["/api/admin/usage"],
    staleTime: 30_000,
  });

  const filteredIps = useMemo(() => {
    if (!data?.byIp) return [];
    if (!ipFilter.trim()) return data.byIp;
    const q = ipFilter.toLowerCase();
    return data.byIp.filter(r => (r.clientIp ?? "unknown").toLowerCase().includes(q));
  }, [data?.byIp, ipFilter]);

  const filteredSessions = useMemo(() => {
    if (!data?.sessions) return [];
    if (!sessionFilter.trim()) return data.sessions;
    const q = sessionFilter.toLowerCase();
    return data.sessions.filter(r =>
      String(r.sessionId).includes(q) ||
      (r.clientIp ?? "").toLowerCase().includes(q) ||
      r.status.toLowerCase().includes(q) ||
      (r.routeProfile ?? "").toLowerCase().includes(q)
    );
  }, [data?.sessions, sessionFilter]);

  const { sortedData: sortedByIp, sortConfig: ipSort, toggleSort: toggleIpSort } = useSortableTable<IpUsage, IpSortKey>(
    filteredIps, "estimatedCostUsd", "desc", ipComparators
  );

  const { sortedData: sortedSessions, sortConfig: sessionSort, toggleSort: toggleSessionSort } = useSortableTable<SessionUsage, SessionSortKey>(
    filteredSessions, "estimatedCostUsd", "desc", sessionComparators
  );

  const topSession = data?.sessions.length ? data.sessions.reduce((a, b) => a.estimatedCostUsd >= b.estimatedCostUsd ? a : b) : undefined;
  const topIp = data?.byIp.length ? data.byIp.reduce((a, b) => a.totalTokens >= b.totalTokens ? a : b) : undefined;

  const promptPct = data?.summary ? Math.round((data.summary.totalPromptTokens / Math.max(data.summary.totalTokens, 1)) * 100) : 0;
  const completionPct = 100 - promptPct;

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <WolfPageHeader title="API Usage" subtitle="How much your runs are costing: tokens, dollars, and resources" icon={DollarSign} />
      <SectionHelper text="See token consumption, estimated costs, and resource usage across all runs and users" />

      {isLoading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-accent" data-testid="loader-usage" />
        </div>
      ) : error ? (
        <Card className="glass-panel border-red-900/30">
          <CardContent className="p-6 text-center text-sm text-red-400" data-testid="error-usage">
            Failed to load usage data. Ensure you are authenticated as admin.
          </CardContent>
        </Card>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <Card className="glass-panel bg-gradient-to-br from-violet-500/10 to-transparent" data-testid="stat-total-tokens">
              <CardContent className="p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-violet-500/10 border border-violet-500/20">
                  <Zap className="w-4 h-4 text-violet-400" />
                </div>
                <div>
                  <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Total Tokens</p>
                  <p className="text-2xl font-mono font-bold mt-0.5 text-white/90">{fmt(data.summary.totalTokens)}</p>
                  <p className="text-xs font-mono text-white/55 mt-1">
                    {fmt(data.summary.totalPromptTokens)} in · {fmt(data.summary.totalCompletionTokens)} out
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="glass-panel bg-gradient-to-br from-green-500/10 to-transparent" data-testid="stat-total-cost">
              <CardContent className="p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-green-500/10 border border-green-500/20">
                  <DollarSign className="w-4 h-4 text-green-400" />
                </div>
                <div>
                  <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Est. Total Cost</p>
                  <p className="text-2xl font-mono font-bold mt-0.5 text-green-400">${data.summary.totalCostUsd.toFixed(2)}</p>
                  <p className="text-xs font-mono text-white/55 mt-1">
                    {fmt(data.summary.totalSessions)} sessions
                  </p>
                </div>
              </CardContent>
            </Card>

            {topSession ? (
              <Link href={`/sessions/${topSession.sessionId}`}>
                <Card className="glass-panel bg-gradient-to-br from-amber-500/10 to-transparent cursor-pointer hover:border-amber-500/30 transition-all" data-testid="stat-top-session">
                  <CardContent className="p-4 flex items-start gap-3">
                    <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-amber-500/10 border border-amber-500/20">
                      <Server className="w-4 h-4 text-amber-400" />
                    </div>
                    <div>
                      <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Top Run</p>
                      <p className="text-2xl font-mono font-bold mt-0.5 text-white/90">
                        Run #{topSession.sessionId}
                      </p>
                      <p className="text-xs font-mono text-amber-400/60 mt-1">{fmtCost(topSession.estimatedCostUsd)}</p>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ) : (
              <Card className="glass-panel bg-gradient-to-br from-amber-500/10 to-transparent" data-testid="stat-top-session">
                <CardContent className="p-4 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-amber-500/10 border border-amber-500/20">
                    <Server className="w-4 h-4 text-amber-400" />
                  </div>
                  <div>
                    <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Top Session</p>
                    <p className="text-sm text-white/50 mt-1">-</p>
                  </div>
                </CardContent>
              </Card>
            )}

            {topIp?.clientIp ? (
              <Link href={`/audit-logs?ip=${encodeURIComponent(topIp.clientIp)}`}>
                <Card className="glass-panel bg-gradient-to-br from-blue-500/10 to-transparent cursor-pointer hover:border-blue-500/30 transition-all" data-testid="stat-top-ip">
                  <CardContent className="p-4 flex items-start gap-3">
                    <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-blue-500/10 border border-blue-500/20">
                      <Wifi className="w-4 h-4 text-blue-400" />
                    </div>
                    <div>
                      <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Highest-Use IP</p>
                      <p className="text-sm font-mono font-bold mt-1 truncate text-white/80">{topIp.clientIp}</p>
                      <p className="text-xs font-mono text-white/55 mt-1">{fmt(topIp.totalTokens)} tokens</p>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ) : (
              <Card className="glass-panel bg-gradient-to-br from-blue-500/10 to-transparent" data-testid="stat-top-ip">
                <CardContent className="p-4 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-blue-500/10 border border-blue-500/20">
                    <Wifi className="w-4 h-4 text-blue-400" />
                  </div>
                  <div>
                    <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Highest-Use IP</p>
                    <p className="text-sm text-white/50 mt-1">-</p>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card className="glass-panel bg-gradient-to-br from-cyan-500/10 to-transparent" data-testid="stat-total-water">
              <CardContent className="p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-[rgba(207,164,92,0.08)] border border-[rgba(207,164,92,0.25)]">
                  <Droplets className="w-4 h-4 text-[rgba(207,164,92,0.85)]" />
                </div>
                <div>
                  <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Total Water Used</p>
                  <p className="text-2xl font-mono font-bold mt-0.5 text-[rgba(207,164,92,0.85)]">{fmtWater(data.summary.totalWaterLiters)}</p>
                  <p className="text-xs font-mono text-white/55 mt-1">
                    {Number(data.waterRateLitersPer1m).toFixed(2)} L per 1M tokens
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="glass-panel" data-testid="panel-cost-breakdown">
            <CardContent className="p-4">
              <div className="flex items-center gap-2 mb-3">
                <BarChart3 className="w-4 h-4 text-white/55" />
                <span className="text-xs font-mono text-white/55 uppercase tracking-wider">Token Cost Breakdown</span>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <div className="flex h-3 rounded-full overflow-hidden bg-black/30 border border-white/5">
                    <div
                      className="bg-gradient-to-r from-violet-500/60 to-violet-400/40 transition-all duration-500"
                      style={{ width: `${promptPct}%` }}
                    />
                    <div
                      className="bg-gradient-to-r from-emerald-500/60 to-emerald-400/40 transition-all duration-500"
                      style={{ width: `${completionPct}%` }}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-violet-400/60" />
                    <span className="text-xs font-mono text-white/55">Prompt {promptPct}%</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-emerald-400/60" />
                    <span className="text-xs font-mono text-white/55">Completion {completionPct}%</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Collapsible open={ipSectionOpen} onOpenChange={setIpSectionOpen}>
            <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2 mb-2">
              <span className="text-xs font-mono text-white/55 uppercase tracking-widest">Usage by User ({sortedByIp.length} entries)</span>
              {ipSectionOpen ? <ChevronDown className="w-4 h-4 text-white/50" /> : <ChevronRight className="w-4 h-4 text-white/50" />}
            </CollapsibleTrigger>
            <CollapsibleContent>
          <Card className="glass-panel overflow-hidden" data-testid="table-usage-by-ip">
            <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-white/50" />
                <span className="text-sm font-mono text-white/75">Usage by User</span>
              </div>
              <div className="relative">
                <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-white/50" />
                <input
                  data-testid="input-filter-ip"
                  type="text"
                  placeholder="Filter by IP..."
                  value={ipFilter}
                  onChange={e => setIpFilter(e.target.value)}
                  aria-label="Filter by IP address"
                  className="bg-white/[0.04] border border-white/8 rounded-md pl-7 pr-3 py-1.5 text-xs font-mono text-white/75 placeholder:text-white/55 focus:outline-none focus:border-white/20 transition-colors w-44"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <div className="min-w-[500px]">
                <div className="grid grid-cols-5 px-4 py-2 bg-black/30 border-b border-white/5 sticky top-0 z-10">
                  <span className={`${sortBtnClass}`}>Identity</span>
                  <button className={sortBtnClass} onClick={() => toggleIpSort("clientIp")} data-testid="sort-ip-clientIp" aria-label="Sort by IP Address">
                    IP Address{sortIndicator("clientIp", ipSort)}
                  </button>
                  <button className={`${sortBtnClass} justify-end`} onClick={() => toggleIpSort("sessionCount")} data-testid="sort-ip-sessionCount" aria-label="Sort by Sessions">
                    Runs{sortIndicator("sessionCount", ipSort)}
                  </button>
                  <button className={`${sortBtnClass} justify-end`} onClick={() => toggleIpSort("totalTokens")} data-testid="sort-ip-totalTokens" aria-label="Sort by Total Tokens">
                    Total Tokens{sortIndicator("totalTokens", ipSort)}
                  </button>
                  <button className={`${sortBtnClass} justify-end`} onClick={() => toggleIpSort("estimatedCostUsd")} data-testid="sort-ip-estimatedCostUsd" aria-label="Sort by Est. Cost">
                    Est. Cost{sortIndicator("estimatedCostUsd", ipSort)}
                  </button>
                </div>
                {sortedByIp.length === 0 ? (
                  <div className="flex flex-col items-center py-10 gap-2">
                    <Wifi className="w-6 h-6 text-white/8" />
                    <p className="text-sm text-white/50 font-mono">{ipFilter ? "No IPs match your filter." : "No IP usage data yet."}</p>
                  </div>
                ) : (
                  (showAllIps ? sortedByIp : sortedByIp.slice(0, ROW_LIMIT)).map((row, i) => {
                    const isTop = sortedByIp.length > 1 && topIp !== undefined && row.clientIp === topIp.clientIp;
                    return (
                      <div
                        key={i}
                        className={`grid grid-cols-5 px-4 py-2.5 border-b border-white/5 text-sm font-mono transition-colors cursor-pointer ${
                          isTop ? "bg-amber-500/[0.04] border-l-2 border-l-amber-500/40" : i % 2 === 0 ? "bg-transparent" : "bg-white/[0.015]"
                        } hover:bg-white/[0.04]`}
                        data-testid={`row-ip-usage-${i}`}
                        onClick={() => { setSelectedIpAddr(row.clientIp); setSelectedIpName(row.accessLabel || row.accessCode || undefined); }}
                      >
                        <span className="text-white/75 truncate flex items-center gap-2">
                          {row.accessCode ? (
                            <span className="text-[rgba(207,164,92,0.85)]/80">{row.accessLabel || row.accessCode}</span>
                          ) : (
                            <span className="text-white/55 italic">No code</span>
                          )}
                          {isTop && <Badge variant="outline" className="h-4 px-1 text-xs font-mono text-amber-400 border-amber-500/25 bg-amber-500/10">TOP</Badge>}
                          {row.city && (
                            <span className="text-xs text-white/55">{row.city}, {row.countryCode || row.country}</span>
                          )}
                        </span>
                        <span className="text-white/55 truncate font-mono text-xs">
                          {row.clientIp ?? "unknown"}
                          {row.isVpn && <span className="text-amber-400/60 ml-1 text-xs">VPN</span>}
                        </span>
                        <span className="text-white/55 text-right">{row.sessionCount}</span>
                        <span className="text-white/55 text-right">{fmt(row.totalTokens)}</span>
                        <span className="text-green-400/80 text-right">{fmtCost(row.estimatedCostUsd)}</span>
                      </div>
                    );
                  })
                )}
                {sortedByIp.length > ROW_LIMIT && (
                  <div className="px-4 py-2 text-center border-t border-white/5">
                    <button className="text-xs font-mono text-white/55 hover:text-white/75 transition-colors" onClick={() => setShowAllIps(!showAllIps)} data-testid="button-toggle-ips">
                      {showAllIps ? "Show fewer" : `Show all ${sortedByIp.length}`}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </Card>
            </CollapsibleContent>
          </Collapsible>

          <Collapsible open={sessionSectionOpen} onOpenChange={setSessionSectionOpen}>
            <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2 mb-2">
              <span className="text-xs font-mono text-white/55 uppercase tracking-widest">Usage by Run ({sortedSessions.length} entries)</span>
              {sessionSectionOpen ? <ChevronDown className="w-4 h-4 text-white/50" /> : <ChevronRight className="w-4 h-4 text-white/50" />}
            </CollapsibleTrigger>
            <CollapsibleContent>
          <Card className="glass-panel overflow-hidden" data-testid="table-usage-by-session">
            <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-white/50" />
                <span className="text-sm font-mono text-white/75">Usage by Run</span>
              </div>
              <div className="relative">
                <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-white/50" />
                <input
                  data-testid="input-filter-session"
                  type="text"
                  placeholder="Filter by ID, IP, status..."
                  value={sessionFilter}
                  onChange={e => setSessionFilter(e.target.value)}
                  aria-label="Filter by session ID, IP, or status"
                  className="bg-white/[0.04] border border-white/8 rounded-md pl-7 pr-3 py-1.5 text-xs font-mono text-white/75 placeholder:text-white/55 focus:outline-none focus:border-white/20 transition-colors w-52"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <div className="min-w-[800px]">
                <div className="grid grid-cols-10 px-4 py-2 bg-black/30 border-b border-white/5 sticky top-0 z-10">
                  <button className={sortBtnClass} onClick={() => toggleSessionSort("sessionId")} data-testid="sort-session-sessionId" aria-label="Sort by Session ID">
                    Session{sortIndicator("sessionId", sessionSort)}
                  </button>
                  <button className={sortBtnClass} onClick={() => toggleSessionSort("createdAt")} data-testid="sort-session-createdAt" aria-label="Sort by Date">
                    Date{sortIndicator("createdAt", sessionSort)}
                  </button>
                  <button className={sortBtnClass} onClick={() => toggleSessionSort("clientIp")} data-testid="sort-session-clientIp" aria-label="Sort by IP">
                    IP{sortIndicator("clientIp", sessionSort)}
                  </button>
                  <button className={sortBtnClass} onClick={() => toggleSessionSort("routeProfile")} data-testid="sort-session-routeProfile" aria-label="Sort by Profile">
                    Profile{sortIndicator("routeProfile", sessionSort)}
                  </button>
                  <button className={sortBtnClass} onClick={() => toggleSessionSort("status")} data-testid="sort-session-status" aria-label="Sort by Status">
                    Status{sortIndicator("status", sessionSort)}
                  </button>
                  <button className={`${sortBtnClass} justify-end`} onClick={() => toggleSessionSort("promptTokens")} data-testid="sort-session-promptTokens" aria-label="Sort by Prompt Tokens">
                    Prompt{sortIndicator("promptTokens", sessionSort)}
                  </button>
                  <button className={`${sortBtnClass} justify-end`} onClick={() => toggleSessionSort("completionTokens")} data-testid="sort-session-completionTokens" aria-label="Sort by Completion Tokens">
                    Completion{sortIndicator("completionTokens", sessionSort)}
                  </button>
                  <button className={`${sortBtnClass} justify-end`} onClick={() => toggleSessionSort("totalTokens")} data-testid="sort-session-totalTokens" aria-label="Sort by Total Tokens">
                    Total{sortIndicator("totalTokens", sessionSort)}
                  </button>
                  <button className={`${sortBtnClass} justify-end`} onClick={() => toggleSessionSort("estimatedWaterLiters")} data-testid="sort-session-estimatedWaterLiters" aria-label="Sort by Water Used">
                    Water{sortIndicator("estimatedWaterLiters", sessionSort)}
                  </button>
                  <button className={`${sortBtnClass} justify-end`} onClick={() => toggleSessionSort("estimatedCostUsd")} data-testid="sort-session-estimatedCostUsd" aria-label="Sort by Est. Cost">
                    Est. Cost{sortIndicator("estimatedCostUsd", sessionSort)}
                  </button>
                </div>
                {sortedSessions.length === 0 ? (
                  <div className="flex flex-col items-center py-10 gap-2">
                    <Server className="w-6 h-6 text-white/8" />
                    <p className="text-sm text-white/50 font-mono">{sessionFilter ? "No sessions match your filter." : "No session usage data yet."}</p>
                  </div>
                ) : (
                  (showAllSessions ? sortedSessions : sortedSessions.slice(0, ROW_LIMIT)).map((row, i) => (
                    <div
                      key={row.sessionId}
                      className={`grid grid-cols-10 px-4 py-2.5 border-b border-white/5 text-xs font-mono transition-colors cursor-pointer ${
                        i % 2 === 0 ? "bg-transparent" : "bg-white/[0.015]"
                      } hover:bg-white/[0.04]`}
                      data-testid={`row-session-usage-${row.sessionId}`}
                      onClick={() => setSelectedSession(row)}
                    >
                      <Link href={`/sessions/${row.sessionId}`} className="font-bold text-white/70 hover:text-amber-400/90 transition-colors" data-testid={`link-session-${row.sessionId}`}>Run #{row.sessionId}</Link>
                      <span className="text-white/50">{format(new Date(row.createdAt), "MMM d HH:mm")}</span>
                      {row.clientIp ? (
                        <Link href={`/audit-logs?ip=${encodeURIComponent(row.clientIp)}`} className="text-white/55 truncate hover:text-blue-400/70 transition-colors" data-testid={`link-ip-${row.sessionId}`}>{row.clientIp}</Link>
                      ) : (
                        <span className="text-white/55 truncate">-</span>
                      )}
                      <span className="text-white/55 truncate">{row.routeProfile ?? "-"}</span>
                      <span>
                        {(row.status === "hardlocked" || row.status === "hardlocked_reviewable") ? (
                          <Link href={`/sessions/${row.sessionId}`} onClick={(e) => e.stopPropagation()} data-testid={`link-status-${row.sessionId}`}>
                            <span className="cursor-pointer hover:brightness-125 transition-all">{statusBadge(row.status)}</span>
                          </Link>
                        ) : statusBadge(row.status)}
                      </span>
                      <span className="text-white/50 text-right">{fmt(row.promptTokens)}</span>
                      <span className="text-white/50 text-right">{fmt(row.completionTokens)}</span>
                      <span className="text-white/75 text-right">{fmt(row.totalTokens)}</span>
                      <span className="text-[rgba(207,164,92,0.85)]/70 text-right">{fmtWater(row.estimatedWaterLiters)}</span>
                      <span className="text-green-400/80 text-right">{fmtCost(row.estimatedCostUsd)}</span>
                    </div>
                  ))
                )}
                {sortedSessions.length > ROW_LIMIT && (
                  <div className="px-4 py-2 text-center border-t border-white/5">
                    <button className="text-xs font-mono text-white/55 hover:text-white/75 transition-colors" onClick={() => setShowAllSessions(!showAllSessions)} data-testid="button-toggle-sessions">
                      {showAllSessions ? "Show fewer" : `Show all ${sortedSessions.length}`}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </Card>
            </CollapsibleContent>
          </Collapsible>

          <p className="text-xs font-mono text-white/55 text-center pb-4">
            Cost estimates based on configured pricing rates. Actual billed amounts may differ.
          </p>
        </>
      ) : null}

      <EnrichedIpPanel
        ip={selectedIpAddr}
        onClose={() => setSelectedIpAddr(null)}
        displayName={selectedIpName}
      />

      <DetailPanel
        open={!!selectedSession}
        onClose={() => setSelectedSession(null)}
        title={selectedSession ? `Run #${selectedSession.sessionId}` : ""}
        subtitle={selectedSession?.clientIp ? `From ${selectedSession.clientIp}` : "Run usage details"}
      >
        {selectedSession && (
          <>
            <DetailSection title="Run Details">
              <DetailField label="Run ID" value={selectedSession.sessionId} />
              <DetailField label="Status" value={selectedSession.status === "hardlocked" ? "Blocked" : selectedSession.status === "in_progress" ? "Running" : selectedSession.status} />
              <DetailField label="IP Address" value={selectedSession.clientIp} />
              <DetailField label="Profile" value={selectedSession.routeProfile} />
              <DetailField label="Provider" value={selectedSession.provider} />
              <DetailField label="Started" value={format(new Date(selectedSession.createdAt), "MMM d, yyyy HH:mm")} />
            </DetailSection>
            <DetailSection title="Token Usage">
              <DetailField label="Prompt Tokens" value={fmt(selectedSession.promptTokens)} />
              <DetailField label="Completion Tokens" value={fmt(selectedSession.completionTokens)} />
              <DetailField label="Total Tokens" value={fmt(selectedSession.totalTokens)} />
              <DetailField label="Est. Cost" value={fmtCost(selectedSession.estimatedCostUsd)} />
              <DetailField label="Water Usage" value={fmtWater(selectedSession.estimatedWaterLiters)} />
            </DetailSection>
            <div className="pt-2">
              <Link href={`/sessions/${selectedSession.sessionId}`}>
                <button className="w-full text-left text-xs font-mono px-3 py-2 rounded border border-white/10 text-white/50 hover:text-white/80 hover:border-white/20 transition-colors" data-testid="button-view-run-detail">
                  Open full run details
                </button>
              </Link>
            </div>
          </>
        )}
      </DetailPanel>
    </div>
  );
}
