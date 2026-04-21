import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Loader2,
  DollarSign,
  Clock,
  Zap,
  TrendingUp,
  ChevronDown,
  ChevronRight,
  Cpu,
  SkipForward,
  Activity,
  Gauge,
  Target,
} from "lucide-react";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { ReceiptArchiveAlertBanner } from "@/components/receipt-archive-alert-banner";
import { format } from "date-fns";

interface SummaryData {
  totalSessions: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalCost: number;
  avgCostPerSession: number;
  avgLatencySeconds: number;
  avgSkippedPhases: number;
  phaseSkipRate: number;
  avgSavingsPerSession: number;
  routeProfiles: {
    routeProfile: string;
    sessionCount: number;
    totalPromptTokens: number;
    totalCompletionTokens: number;
    avgCost: number;
  }[];
}

interface PhaseDetail {
  phaseId: string;
  phaseName: string;
  model: string;
  provider: string;
  promptTokens: number;
  completionTokens: number;
  retries: number;
  status: string;
  estimatedCost: number;
  createdAt: string;
}

interface SessionRow {
  id: number;
  status: string;
  provider: string;
  routeProfile: string;
  createdAt: string;
  updatedAt: string;
  durationSeconds: number;
  routeLength: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalCost: number;
  phases: PhaseDetail[];
}

interface ModelRow {
  model: string;
  displayName: string;
  provider: string;
  callCount: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  estimatedCost: number;
  inputPer1k: number;
  outputPer1k: number;
}

interface TrendRow {
  day: string;
  sessionCount: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  phaseCalls: number;
  estimatedCost: number;
  avgLatencySeconds: number | null;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

function formatCost(cost: number): string {
  if (cost < 0.01) return `$${cost.toFixed(4)}`;
  if (cost < 1) return `$${cost.toFixed(3)}`;
  return `$${cost.toFixed(2)}`;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

const statusColors: Record<string, string> = {
  completed: "text-green-400 border-green-500/25",
  running: "text-blue-400 border-blue-500/25",
  in_progress: "text-blue-400 border-blue-500/25",
  hardlocked: "text-red-400 border-red-500/25",
  hardlocked_reviewable: "text-orange-400 border-orange-500/25",
  failed: "text-red-400 border-red-500/25",
};

function TrendChart({ data }: { data: TrendRow[] }) {
  if (data.length === 0) {
    return (
      <div className="flex flex-col items-center py-12 gap-2">
        <TrendingUp className="w-6 h-6 text-white/8" />
        <p className="text-sm text-white/50 font-mono" data-testid="text-no-trend-data">No trend data available yet.</p>
      </div>
    );
  }

  const maxCost = Math.max(...data.map(d => d.estimatedCost), 0.001);
  const maxLatency = Math.max(...data.filter(d => d.avgLatencySeconds !== null).map(d => d.avgLatencySeconds!), 1);
  const maxSessions = Math.max(...data.map(d => d.sessionCount), 1);

  return (
    <div className="space-y-4" data-testid="chart-trends">
      <div className="flex items-center gap-4 text-xs font-mono text-white/50 px-2">
        <span className="flex items-center gap-1"><span className="w-3 h-1 rounded bg-cyan-400 inline-block" /> Cost</span>
        <span className="flex items-center gap-1"><span className="w-3 h-1 rounded bg-amber-400 inline-block" /> Latency</span>
        <span className="flex items-center gap-1"><span className="w-3 h-1 rounded bg-violet-400 inline-block" /> Sessions</span>
      </div>
      <div className="flex items-end gap-[2px] h-40 px-2">
        {data.map((d, i) => {
          const costHeight = (d.estimatedCost / maxCost) * 100;
          const latencyHeight = d.avgLatencySeconds !== null ? (d.avgLatencySeconds / maxLatency) * 100 : 0;
          const sessionHeight = (d.sessionCount / maxSessions) * 100;
          return (
            <div key={d.day} className="flex-1 flex flex-col items-center gap-0 group relative" data-testid={`bar-trend-${i}`}>
              <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-black/90 border border-white/10 rounded px-2 py-1 text-[10px] font-mono text-white/80 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-10">
                {format(new Date(d.day), "MMM d")}: {formatCost(d.estimatedCost)} · {d.sessionCount} sessions
                {d.avgLatencySeconds !== null && ` · ${formatDuration(d.avgLatencySeconds)}`}
              </div>
              <div className="w-full flex gap-[1px] items-end h-full">
                <div className="flex-1 bg-cyan-400/60 rounded-t-sm transition-all" style={{ height: `${Math.max(costHeight, 2)}%` }} />
                <div className="flex-1 bg-amber-400/60 rounded-t-sm transition-all" style={{ height: `${Math.max(latencyHeight, latencyHeight > 0 ? 2 : 0)}%` }} />
                <div className="flex-1 bg-violet-400/60 rounded-t-sm transition-all" style={{ height: `${Math.max(sessionHeight, 2)}%` }} />
              </div>
              {i % Math.max(1, Math.floor(data.length / 7)) === 0 && (
                <span className="text-[9px] font-mono text-white/30 mt-1 whitespace-nowrap">{format(new Date(d.day), "M/d")}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function OperationsDashboard() {
  const [expandedSession, setExpandedSession] = useState<number | null>(null);

  const { data: sessions = [], isLoading: sessionsLoading, isError: sessionsError } = useQuery<SessionRow[]>({
    queryKey: ["/api/admin/operations/sessions"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/operations/sessions?limit=100");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    refetchInterval: (query) => {
      const data = query.state.data;
      if (Array.isArray(data) && data.some(s => s.status === "in_progress" || s.status === "running")) {
        return 30000;
      }
      return false;
    },
  });

  const hasActiveSessions = sessions.some(s => s.status === "in_progress" || s.status === "running");

  const { data: summary, isLoading: summaryLoading, isError: summaryError } = useQuery<SummaryData>({
    queryKey: ["/api/admin/operations/summary"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/operations/summary");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    refetchInterval: hasActiveSessions ? 30000 : false,
  });

  const { data: models = [], isLoading: modelsLoading, isError: modelsError } = useQuery<ModelRow[]>({
    queryKey: ["/api/admin/operations/models"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/operations/models");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    refetchInterval: hasActiveSessions ? 30000 : false,
  });

  const { data: trends = [], isLoading: trendsLoading, isError: trendsError } = useQuery<TrendRow[]>({
    queryKey: ["/api/admin/operations/trends"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/operations/trends");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    refetchInterval: hasActiveSessions ? 60000 : false,
  });

  const isLoading = summaryLoading || sessionsLoading || modelsLoading || trendsLoading;
  const hasError = summaryError || sessionsError || modelsError || trendsError;

  if (isLoading) {
    return (
      <div className="flex justify-center py-20" data-testid="loader-operations">
        <Loader2 className="w-8 h-8 animate-spin text-accent" />
      </div>
    );
  }

  if (hasError) {
    return (
      <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-operations-dashboard">
        <WolfPageHeader title="Cost & Speed" subtitle="Token usage, estimated costs, latency metrics, and route governance savings" icon={Gauge} />
        <Card className="glass-panel">
          <CardContent className="p-8 flex flex-col items-center gap-3">
            <Activity className="w-8 h-8 text-red-400/60" />
            <p className="text-sm font-mono text-red-400/80" data-testid="text-error">Failed to load operations data. Please try refreshing the page.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const totalModelTokens = models.reduce((s, m) => s + m.totalTokens, 0);

  return (
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-operations-dashboard">
      <WolfPageHeader title="Cost & Speed" subtitle="Token usage, estimated costs, latency metrics, and route governance savings" icon={Gauge} />
      <ReceiptArchiveAlertBanner />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="glass-panel bg-gradient-to-br from-green-500/10 to-transparent" data-testid="stat-total-cost">
          <CardContent className="p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-green-500/10 border border-green-500/20">
              <DollarSign className="w-4 h-4 text-green-400" />
            </div>
            <div>
              <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Total Cost</p>
              <p className="text-2xl font-mono font-bold mt-0.5 text-green-400" data-testid="value-total-cost">{formatCost(summary?.totalCost || 0)}</p>
              <p className="text-[10px] font-mono text-white/35 mt-0.5">{formatTokens((summary?.totalPromptTokens || 0) + (summary?.totalCompletionTokens || 0))} tokens</p>
            </div>
          </CardContent>
        </Card>

        <Card className="glass-panel bg-gradient-to-br from-cyan-500/10 to-transparent" data-testid="stat-avg-cost">
          <CardContent className="p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-cyan-500/10 border border-cyan-500/20">
              <Zap className="w-4 h-4 text-cyan-400" />
            </div>
            <div>
              <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Avg Cost / Session</p>
              <p className="text-2xl font-mono font-bold mt-0.5 text-cyan-400" data-testid="value-avg-cost">{formatCost(summary?.avgCostPerSession || 0)}</p>
              <p className="text-[10px] font-mono text-white/35 mt-0.5">{summary?.totalSessions || 0} sessions</p>
            </div>
          </CardContent>
        </Card>

        <Card className="glass-panel bg-gradient-to-br from-amber-500/10 to-transparent" data-testid="stat-avg-latency">
          <CardContent className="p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-amber-500/10 border border-amber-500/20">
              <Clock className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Avg Latency</p>
              <p className="text-2xl font-mono font-bold mt-0.5 text-amber-400" data-testid="value-avg-latency">{formatDuration(summary?.avgLatencySeconds || 0)}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="glass-panel bg-gradient-to-br from-violet-500/10 to-transparent" data-testid="stat-skip-rate">
          <CardContent className="p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-violet-500/10 border border-violet-500/20">
              <SkipForward className="w-4 h-4 text-violet-400" />
            </div>
            <div>
              <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Phase Skip Rate</p>
              <p className="text-2xl font-mono font-bold mt-0.5 text-violet-400" data-testid="value-skip-rate">{summary?.phaseSkipRate || 0}%</p>
              <p className="text-[10px] font-mono text-white/35 mt-0.5">~{summary?.avgSkippedPhases || 0} phases skipped avg</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="glass-panel overflow-hidden" data-testid="panel-route-profiles">
          <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center gap-2">
            <Activity className="w-4 h-4 text-white/50" />
            <span className="text-sm font-mono text-white/75">Cost by Route Profile</span>
          </div>
          <CardContent className="p-0">
            {(!summary?.routeProfiles || summary.routeProfiles.length === 0) ? (
              <div className="flex flex-col items-center py-8 gap-2">
                <p className="text-sm text-white/50 font-mono" data-testid="text-no-route-data">No route data available.</p>
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {summary.routeProfiles.map((rp) => {
                  const totalTokens = rp.totalPromptTokens + rp.totalCompletionTokens;
                  return (
                    <div key={rp.routeProfile} className="flex items-center justify-between px-4 py-3 hover:bg-white/[0.03] transition-colors" data-testid={`row-route-${rp.routeProfile}`}>
                      <div className="flex items-center gap-3">
                        <Badge variant="outline" className="text-xs font-mono text-cyan-400/80 border-cyan-500/25 h-5 px-2">
                          {rp.routeProfile || "default"}
                        </Badge>
                        <span className="text-xs font-mono text-white/50">{rp.sessionCount} sessions</span>
                      </div>
                      <div className="flex items-center gap-4 text-xs font-mono">
                        <span className="text-white/40">{formatTokens(totalTokens)} tok</span>
                        <span className="text-green-400/80 font-bold">{formatCost(rp.avgCost)} avg</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="glass-panel overflow-hidden" data-testid="panel-model-usage">
          <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center gap-2">
            <Cpu className="w-4 h-4 text-white/50" />
            <span className="text-sm font-mono text-white/75">Model Usage Breakdown</span>
          </div>
          <CardContent className="p-0">
            {models.length === 0 ? (
              <div className="flex flex-col items-center py-8 gap-2">
                <p className="text-sm text-white/50 font-mono" data-testid="text-no-model-data">No model data available.</p>
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {models.map((m) => {
                  const pct = totalModelTokens > 0 ? (m.totalTokens / totalModelTokens) * 100 : 0;
                  return (
                    <div key={m.model} className="px-4 py-3 hover:bg-white/[0.03] transition-colors" data-testid={`row-model-${m.model}`}>
                      <div className="flex items-center justify-between mb-1.5">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono text-white/80 font-bold">{m.displayName}</span>
                          <Badge variant="outline" className="text-[10px] font-mono text-white/40 border-white/10 h-4 px-1.5">
                            {m.provider}
                          </Badge>
                        </div>
                        <span className="text-xs font-mono text-green-400/80 font-bold">{formatCost(m.estimatedCost)}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex-1 h-1.5 bg-white/5 rounded-full overflow-hidden">
                          <div className="h-full bg-cyan-400/50 rounded-full transition-all" style={{ width: `${Math.max(pct, 1)}%` }} />
                        </div>
                        <span className="text-[10px] font-mono text-white/40 w-16 text-right">{formatTokens(m.totalTokens)} tok</span>
                        <span className="text-[10px] font-mono text-white/30 w-10 text-right">{m.callCount} calls</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {summary && summary.avgSavingsPerSession > 0 && (
        <Card className="glass-panel bg-gradient-to-r from-emerald-500/5 via-transparent to-transparent overflow-hidden" data-testid="panel-governance-savings">
          <CardContent className="p-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 bg-emerald-500/10 border border-emerald-500/20">
              <SkipForward className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <p className="text-sm font-mono text-white/75">Route Governance Savings</p>
              <p className="text-xs font-mono text-white/45 mt-0.5">
                Skipping an average of <span className="text-emerald-400 font-bold">{summary.avgSkippedPhases}</span> phases per session
                saves approximately <span className="text-emerald-400 font-bold">{formatCost(summary.avgSavingsPerSession)}</span> per run
                ({summary.phaseSkipRate}% skip rate)
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="glass-panel overflow-hidden" data-testid="panel-trends">
        <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-white/50" />
          <span className="text-sm font-mono text-white/75">30-Day Cost & Latency Trend</span>
        </div>
        <CardContent className="p-4">
          <TrendChart data={trends} />
        </CardContent>
      </Card>

      <Card className="glass-panel overflow-hidden" data-testid="table-session-costs">
        <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center gap-2">
          <DollarSign className="w-4 h-4 text-white/50" />
          <span className="text-sm font-mono text-white/75">Per-Session Cost Breakdown</span>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[700px]">
            <div className="grid grid-cols-7 px-4 py-2 bg-black/30 border-b border-white/5">
              <span className="text-xs font-mono text-white/55 uppercase">Session</span>
              <span className="text-xs font-mono text-white/55 uppercase">Status</span>
              <span className="text-xs font-mono text-white/55 uppercase">Route</span>
              <span className="text-xs font-mono text-white/55 uppercase">Tokens</span>
              <span className="text-xs font-mono text-white/55 uppercase text-right">Cost</span>
              <span className="text-xs font-mono text-white/55 uppercase text-right">Latency</span>
              <span className="text-xs font-mono text-white/55 uppercase text-right">Date</span>
            </div>

            {sessions.length === 0 ? (
              <div className="flex flex-col items-center py-10 gap-2">
                <DollarSign className="w-6 h-6 text-white/8" />
                <p className="text-sm text-white/50 font-mono" data-testid="text-no-sessions">No session data available.</p>
              </div>
            ) : sessions.map((s, i) => (
              <div key={s.id}>
                <div
                  className={`grid grid-cols-7 px-4 py-2.5 border-b border-white/5 text-xs font-mono transition-colors cursor-pointer ${
                    expandedSession === s.id ? "bg-cyan-500/[0.06]" : i % 2 === 0 ? "bg-transparent" : "bg-white/[0.015]"
                  } hover:bg-white/[0.04]`}
                  onClick={() => setExpandedSession(expandedSession === s.id ? null : s.id)}
                  data-testid={`row-session-${s.id}`}
                >
                  <span className="text-white/70 font-bold flex items-center gap-1">
                    {expandedSession === s.id ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                    #{s.id}
                  </span>
                  <span>
                    <Badge variant="outline" className={`h-4 px-1.5 text-[10px] font-mono ${statusColors[s.status] || "text-white/50 border-white/15"}`}>
                      {s.status}
                    </Badge>
                  </span>
                  <span className="text-white/50">{s.routeProfile || "—"}</span>
                  <span className="text-white/50">{formatTokens(s.totalPromptTokens + s.totalCompletionTokens)}</span>
                  <span className="text-green-400/80 text-right font-bold">{formatCost(s.totalCost)}</span>
                  <span className="text-amber-400/70 text-right">{s.durationSeconds > 0 ? formatDuration(s.durationSeconds) : "—"}</span>
                  <span className="text-white/40 text-right">{format(new Date(s.createdAt), "MMM d HH:mm")}</span>
                </div>

                {expandedSession === s.id && s.phases && s.phases.length > 0 && (
                  <div className="bg-black/30 border-b border-white/5" data-testid={`detail-session-${s.id}`}>
                    <div className="grid grid-cols-6 px-6 py-1.5 bg-black/20 border-b border-white/5">
                      <span className="text-[10px] font-mono text-white/40 uppercase">Phase</span>
                      <span className="text-[10px] font-mono text-white/40 uppercase">Model</span>
                      <span className="text-[10px] font-mono text-white/40 uppercase">Input Tokens</span>
                      <span className="text-[10px] font-mono text-white/40 uppercase">Output Tokens</span>
                      <span className="text-[10px] font-mono text-white/40 uppercase text-right">Cost</span>
                      <span className="text-[10px] font-mono text-white/40 uppercase text-right">Retries</span>
                    </div>
                    {s.phases.map((p: PhaseDetail, pi: number) => (
                      <div key={pi} className={`grid grid-cols-6 px-6 py-1.5 text-[11px] font-mono ${pi % 2 === 0 ? "bg-transparent" : "bg-white/[0.01]"}`} data-testid={`row-phase-${s.id}-${pi}`}>
                        <span className="text-white/60">{p.phaseId}</span>
                        <span className="text-white/40">{p.model || "—"}</span>
                        <span className="text-white/50">{(p.promptTokens || 0).toLocaleString()}</span>
                        <span className="text-white/50">{(p.completionTokens || 0).toLocaleString()}</span>
                        <span className="text-green-400/60 text-right">{formatCost(p.estimatedCost || 0)}</span>
                        <span className={`text-right ${(p.retries || 0) > 0 ? "text-amber-400/70" : "text-white/30"}`}>{p.retries || 0}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </Card>

      <Card className="border-0 bg-transparent" data-testid="card-outcome-metrics">
        <OutcomeMetricsPanel />
      </Card>
    </div>
  );
}

function OutcomeMetricsPanel() {
  const { data, isLoading, isError } = useQuery<{
    total: number;
    spotOn: number;
    partiallyRight: number;
    missedTheMark: number;
    tooEarly: number;
    accuracyRate: number;
    recentFeedback: {
      id: number;
      sessionId: number;
      rating: string;
      note: string | null;
      createdAt: string;
    }[];
  }>({
    queryKey: ["/api/admin/outcome-stats"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/outcome-stats");
      if (!res.ok) throw new Error("Failed to fetch outcome stats");
      return res.json();
    },
  });

  if (isLoading) {
    return (
      <CardContent className="py-6">
        <div className="flex items-center gap-2 text-xs font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
          <Loader2 className="w-3 h-3 animate-spin" /> Loading outcome metrics...
        </div>
      </CardContent>
    );
  }

  if (isError || !data || data.total === 0) {
    return (
      <CardContent className="py-6">
        <div className="flex items-center gap-2 mb-4">
          <Target className="w-4 h-4" style={{ color: "rgba(0,229,255,0.6)" }} />
          <h3 className="text-sm font-mono font-semibold" style={{ color: "rgba(0,229,255,0.8)" }}>
            Outcome Feedback
          </h3>
        </div>
        <p className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.3)" }}>
          No outcome feedback data available yet.
        </p>
      </CardContent>
    );
  }

  const ratable = data.spotOn + data.partiallyRight + data.missedTheMark;
  const accuracyColor = data.accuracyRate >= 75 ? "#22c55e" : data.accuracyRate >= 50 ? "#f59e0b" : "#ef4444";

  const ratingLabels: Record<string, { label: string; emoji: string; color: string }> = {
    spot_on: { label: "Spot On", emoji: "✅", color: "#22c55e" },
    partially_right: { label: "Partially Right", emoji: "◔", color: "#f59e0b" },
    missed_the_mark: { label: "Missed", emoji: "❌", color: "#ef4444" },
    too_early: { label: "Too Early", emoji: "⏳", color: "rgba(0,229,255,0.7)" },
  };

  return (
    <CardContent className="py-6">
      <div className="flex items-center gap-2 mb-4">
        <Target className="w-4 h-4" style={{ color: "rgba(0,229,255,0.6)" }} />
        <h3 className="text-sm font-mono font-semibold" style={{ color: "rgba(0,229,255,0.8)" }}>
          Outcome Feedback
        </h3>
        <Badge variant="outline" className="ml-auto text-[10px] font-mono" style={{
          borderColor: "rgba(0,229,255,0.2)",
          color: "rgba(0,229,255,0.6)",
        }}>
          {data.total} total
        </Badge>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-4">
        <div className="flex flex-col items-center justify-center p-3 rounded-lg" style={{
          background: `${accuracyColor}08`,
          border: `1px solid ${accuracyColor}25`,
        }} data-testid="admin-outcome-accuracy">
          <span className="text-lg font-mono font-bold" style={{ color: accuracyColor }}>{data.accuracyRate}%</span>
          <span className="text-[9px] font-mono uppercase" style={{ color: `${accuracyColor}90` }}>Accuracy</span>
        </div>
        {[
          { key: "spotOn", label: "Spot On", count: data.spotOn, color: "#22c55e" },
          { key: "partial", label: "Partial", count: data.partiallyRight, color: "#f59e0b" },
          { key: "missed", label: "Missed", count: data.missedTheMark, color: "#ef4444" },
          { key: "pending", label: "Pending", count: data.tooEarly, color: "rgba(0,229,255,0.7)" },
        ].map(({ key, label, count, color }) => (
          <div key={key} className="flex flex-col items-center p-3 rounded-lg" style={{
            background: `${color}06`,
            border: `1px solid ${color}15`,
          }} data-testid={`admin-outcome-${key}`}>
            <span className="text-sm font-mono font-bold" style={{ color }}>{count}</span>
            <span className="text-[9px] font-mono uppercase" style={{ color: `${color}80` }}>{label}</span>
          </div>
        ))}
      </div>

      {ratable > 0 && (
        <div className="mb-4 rounded-lg overflow-hidden" style={{ background: "rgba(255,255,255,0.02)" }}>
          <div className="flex h-2">
            {data.spotOn > 0 && (
              <div style={{ width: `${(data.spotOn / ratable) * 100}%`, background: "#22c55e" }} />
            )}
            {data.partiallyRight > 0 && (
              <div style={{ width: `${(data.partiallyRight / ratable) * 100}%`, background: "#f59e0b" }} />
            )}
            {data.missedTheMark > 0 && (
              <div style={{ width: `${(data.missedTheMark / ratable) * 100}%`, background: "#ef4444" }} />
            )}
          </div>
        </div>
      )}

      {data.recentFeedback && data.recentFeedback.length > 0 && (
        <div>
          <h4 className="text-[10px] font-mono uppercase tracking-widest mb-2" style={{ color: "rgba(255,255,255,0.3)" }}>
            Recent Feedback
          </h4>
          <div className="space-y-1">
            {data.recentFeedback.map((fb) => {
              const r = ratingLabels[fb.rating] || { label: fb.rating, emoji: "?", color: "rgba(255,255,255,0.5)" };
              return (
                <div key={fb.id} className="flex items-center gap-2 px-3 py-1.5 rounded-lg" style={{
                  background: "rgba(255,255,255,0.02)",
                  border: "1px solid rgba(255,255,255,0.04)",
                }} data-testid={`admin-feedback-${fb.id}`}>
                  <span className="text-xs">{r.emoji}</span>
                  <span className="text-[11px] font-mono" style={{ color: r.color }}>{r.label}</span>
                  <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.3)" }}>
                    Session #{fb.sessionId}
                  </span>
                  {fb.note && (
                    <span className="text-[10px] font-mono truncate max-w-[200px]" style={{ color: "rgba(255,255,255,0.25)" }}>
                      — {fb.note}
                    </span>
                  )}
                  <span className="ml-auto text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.2)" }}>
                    {format(new Date(fb.createdAt), "MMM d")}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </CardContent>
  );
}
