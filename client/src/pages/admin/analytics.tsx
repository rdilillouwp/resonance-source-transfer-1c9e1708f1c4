import { WolfPageHeader } from "@/components/wolf-page-header";
import { useQuery } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Loader2, TrendingUp, Shield, AlertTriangle, Users, Calendar, BarChart3, ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useState, useMemo } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { DetailPanel, DetailSection, DetailField } from "@/components/detail-panel";
import { EnrichedIpPanel } from "@/components/enriched-ip-panel";
import { SectionHelper } from "@/components/section-helper";
import { formatDistanceToNow } from "date-fns";
import { Link } from "wouter";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend, Cell,
} from "recharts";

interface TimeSeriesEntry {
  date: string;
  total: number;
  completed: number;
  hardlocked: number;
  failed: number;
}

interface ModelPerformanceEntry {
  provider: string;
  total: number;
  completed: number;
  hardlocked: number;
  successRate: number;
  avgRetries: number;
  avgExecutionTimeSec: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

interface RiskBucket {
  range: string;
  label: string;
  count: number;
}

interface TopUser {
  ip: string;
  sessionCount: number;
  hardlocks: number;
  totalRetries: number;
  riskFlag: boolean;
  accessCode: string | null;
  accessLabel: string | null;
  city: string | null;
  country: string | null;
  countryCode: string | null;
  isVpn: boolean;
}

interface AnalyticsData {
  summary: {
    totalSessions: number;
    totalCompleted: number;
    totalHardlocked: number;
    uniqueIpCount: number;
    successRate: number;
    dateRange: { from: string; to: string };
  };
  timeSeries: TimeSeriesEntry[];
  modelPerformance: ModelPerformanceEntry[];
  riskDistribution: RiskBucket[];
  topUsers: TopUser[];
}

type DatePreset = "7d" | "30d" | "90d" | "all";

const CYAN = "rgba(45,212,216,";
const CHART_COLORS = {
  completed: "rgba(45,212,216,1)",
  hardlocked: "#ef4444",
  failed: "#6b7280",
  total: "#0097a7",
};

const RISK_BUCKET_COLORS = [
  "#ef4444", "#e11d48", "#f59e0b", "#eab308",
  "#84cc16", "#22c55e", "#14b8a6", "#06b6d4",
  "#3b82f6", "rgba(45,212,216,1)",
];

function CustomTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ name: string; value: number; color: string }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg px-3 py-2 text-xs font-mono shadow-xl" style={{ background: "#1a1a2e", border: `1px solid ${CYAN}0.2)` }}>
      <div className="text-muted-foreground mb-1">{label}</div>
      {payload.map((p, i) => (
        <div key={i} className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full" style={{ background: p.color }} />
          <span style={{ color: p.color }}>{p.name}: {p.value}</span>
        </div>
      ))}
    </div>
  );
}

type BucketMode = "day" | "week";

export default function AdminAnalytics({ embedded }: { embedded?: boolean } = {}) {
  const [preset, setPreset] = useState<DatePreset>("90d");
  const [bucketMode, setBucketMode] = useState<BucketMode>("day");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [showAllUsers, setShowAllUsers] = useState(false);
  const TOP_USER_LIMIT = 5;
  const [chartsOpen, setChartsOpen] = useState(true);
  const [usersOpen, setUsersOpen] = useState(true);
  const [selectedUserIp, setSelectedUserIp] = useState<string | null>(null);
  const [selectedUserName, setSelectedUserName] = useState<string | undefined>(undefined);

  const dateRange = useMemo(() => {
    if (customFrom && customTo) {
      return { from: new Date(customFrom).toISOString(), to: new Date(customTo + "T23:59:59").toISOString() };
    }
    const to = new Date();
    const from = new Date();
    if (preset === "7d") from.setDate(from.getDate() - 7);
    else if (preset === "30d") from.setDate(from.getDate() - 30);
    else if (preset === "90d") from.setDate(from.getDate() - 90);
    else from.setFullYear(from.getFullYear() - 5);
    return { from: from.toISOString(), to: to.toISOString() };
  }, [preset, customFrom, customTo]);

  const { data, isLoading, error } = useQuery<AnalyticsData>({
    queryKey: ["/api/admin/analytics", dateRange.from, dateRange.to, bucketMode],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/analytics?from=${encodeURIComponent(dateRange.from)}&to=${encodeURIComponent(dateRange.to)}&bucket=${bucketMode}`);
      if (!res.ok) throw new Error("Failed to load analytics");
      return res.json();
    },
    staleTime: 60_000,
  });

  const presetButtons: { key: DatePreset; label: string }[] = [
    { key: "7d", label: "7D" },
    { key: "30d", label: "30D" },
    { key: "90d", label: "90D" },
    { key: "all", label: "ALL" },
  ];

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          {!embedded && <WolfPageHeader title="Analytics" subtitle="How your runs are performing: trends, models, and quality" icon={BarChart3} />}
          <SectionHelper text="Track run volume, completion rates, model performance, and user activity over time" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg" style={{ background: "rgba(255,255,255,0.03)", border: `1px solid ${CYAN}0.1)` }}>
            {presetButtons.map(({ key, label }) => (
              <button
                key={key}
                onClick={() => { setPreset(key); setCustomFrom(""); setCustomTo(""); }}
                data-testid={`button-preset-${key}`}
                className="px-3 py-1.5 rounded-md text-xs font-mono font-bold tracking-wider transition-all duration-200"
                style={{
                  background: preset === key && !customFrom ? `${CYAN}0.15)` : "transparent",
                  color: preset === key && !customFrom ? "rgba(45,212,216,1)" : "rgba(255,255,255,0.3)",
                  border: preset === key && !customFrom ? `1px solid ${CYAN}0.25)` : "1px solid transparent",
                }}
              >
                <Calendar className="w-3 h-3 inline mr-1" />
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg" style={{ background: "rgba(255,255,255,0.03)", border: `1px solid ${CYAN}0.1)` }}>
            {(["day", "week"] as BucketMode[]).map((m) => (
              <button
                key={m}
                onClick={() => setBucketMode(m)}
                data-testid={`button-bucket-${m}`}
                className="px-3 py-1.5 rounded-md text-xs font-mono font-bold tracking-wider transition-all duration-200"
                style={{
                  background: bucketMode === m ? `${CYAN}0.15)` : "transparent",
                  color: bucketMode === m ? "rgba(45,212,216,1)" : "rgba(255,255,255,0.3)",
                  border: bucketMode === m ? `1px solid ${CYAN}0.25)` : "1px solid transparent",
                }}
              >
                {m === "day" ? "Daily" : "Weekly"}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 lg:ml-auto">
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              data-testid="input-date-from"
              className="px-2 py-1 rounded text-xs font-mono bg-transparent border"
              style={{ color: "rgba(45,212,216,1)", borderColor: `${CYAN}0.15)` }}
            />
            <span className="text-muted-foreground text-xs">to</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              data-testid="input-date-to"
              className="px-2 py-1 rounded text-xs font-mono bg-transparent border"
              style={{ color: "rgba(45,212,216,1)", borderColor: `${CYAN}0.15)` }}
            />
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-6" data-testid="skeleton-analytics">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="rounded-xl border border-border/30 p-4 space-y-3">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-2 w-24" />
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-border/30 p-4 space-y-3">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-[280px] w-full rounded-lg" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-border/30 p-4 space-y-3">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-[220px] w-full rounded-lg" />
            </div>
            <div className="rounded-xl border border-border/30 p-4 space-y-3">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-[220px] w-full rounded-lg" />
            </div>
          </div>
        </div>
      ) : error ? (
        <Card className="border-red-900/30">
          <CardContent className="p-6 text-center text-sm text-red-400" data-testid="error-analytics">
            Failed to load analytics. Ensure you are authenticated as admin.
          </CardContent>
        </Card>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard icon={TrendingUp} label="Total Runs" value={data.summary.totalSessions} color="violet" />
            <StatCard icon={Shield} label="Completed" value={data.summary.totalCompleted} sub={`${data.summary.successRate}% completion rate`} color="green" />
            <StatCard icon={AlertTriangle} label="Blocked" value={data.summary.totalHardlocked} color="red" />
            <StatCard icon={Users} label="Unique Users" value={data.summary.uniqueIpCount} color="blue" />
          </div>

          <Collapsible open={chartsOpen} onOpenChange={setChartsOpen}>
            <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2 mb-2">
              <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest">Charts &amp; Trends ({data.timeSeries.length} data points)</span>
              {chartsOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
            </CollapsibleTrigger>
            <CollapsibleContent>
          <Card className="overflow-hidden" data-testid="chart-time-series">
            <CardContent className="p-4">
              <div className="flex items-center gap-2 mb-4">
                <TrendingUp className="w-4 h-4" style={{ color: `${CYAN}0.5)` }} />
                <span className="text-xs font-mono uppercase tracking-wider" style={{ color: `${CYAN}0.5)` }}>
                  Runs Over Time
                </span>
              </div>
              {data.timeSeries.length === 0 ? (
                <div className="flex items-center justify-center py-12 text-muted-foreground text-sm font-mono">No data for this period</div>
              ) : (
                <ResponsiveContainer width="100%" height={280}>
                  <AreaChart data={data.timeSeries} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gradCompleted" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={CHART_COLORS.completed} stopOpacity={0.3} />
                        <stop offset="95%" stopColor={CHART_COLORS.completed} stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gradHardlocked" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={CHART_COLORS.hardlocked} stopOpacity={0.3} />
                        <stop offset="95%" stopColor={CHART_COLORS.hardlocked} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                    <XAxis dataKey="date" tick={{ fill: "rgba(255,255,255,0.25)", fontSize: 10, fontFamily: "monospace" }} tickFormatter={(v: string) => v.slice(5)} />
                    <YAxis tick={{ fill: "rgba(255,255,255,0.25)", fontSize: 10, fontFamily: "monospace" }} allowDecimals={false} />
                    <Tooltip content={<CustomTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 10, fontFamily: "monospace", color: "rgba(255,255,255,0.3)" }} />
                    <Area type="monotone" dataKey="completed" name="Completed" stroke={CHART_COLORS.completed} fill="url(#gradCompleted)" strokeWidth={2} />
                    <Area type="monotone" dataKey="hardlocked" name="Blocked" stroke={CHART_COLORS.hardlocked} fill="url(#gradHardlocked)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="overflow-hidden" data-testid="chart-model-performance">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-4">
                  <BarChart3 className="w-4 h-4" style={{ color: `${CYAN}0.5)` }} />
                  <span className="text-xs font-mono uppercase tracking-wider" style={{ color: `${CYAN}0.5)` }}>
                    Model Performance
                  </span>
                </div>
                {data.modelPerformance.length === 0 ? (
                  <div className="flex items-center justify-center py-12 text-muted-foreground text-sm font-mono">No model data</div>
                ) : (
                  <>
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={data.modelPerformance} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                        <XAxis dataKey="provider" tick={{ fill: "rgba(255,255,255,0.3)", fontSize: 10, fontFamily: "monospace" }} />
                        <YAxis tick={{ fill: "rgba(255,255,255,0.25)", fontSize: 10, fontFamily: "monospace" }} allowDecimals={false} />
                        <Tooltip content={<CustomTooltip />} />
                        <Legend wrapperStyle={{ fontSize: 10, fontFamily: "monospace", color: "rgba(255,255,255,0.3)" }} />
                        <Bar dataKey="completed" name="Completed" fill={CHART_COLORS.completed} radius={[4, 4, 0, 0]} />
                        <Bar dataKey="hardlocked" name="Blocked" fill={CHART_COLORS.hardlocked} radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                    <div className="mt-3 space-y-2">
                      {data.modelPerformance.map(m => (
                        <div key={m.provider} className="flex items-center justify-between px-2 py-1.5 rounded-lg"
                          style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.04)" }}
                          data-testid={`model-stat-${m.provider}`}>
                          <span className="text-xs font-mono font-bold text-foreground">{m.provider}</span>
                          <div className="flex items-center gap-4 text-xs font-mono text-muted-foreground">
                            <span>Success: <strong className="text-green-400/80">{m.successRate}%</strong></span>
                            <span>Avg Retries: <strong className="text-amber-400/80">{m.avgRetries}</strong></span>
                            <span>Avg Time: <strong className="text-blue-400/80">{m.avgExecutionTimeSec > 0 ? `${m.avgExecutionTimeSec}s` : "-"}</strong></span>
                            <span>Tokens: <strong className="text-foreground">{m.totalTokens.toLocaleString()}</strong></span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card className="overflow-hidden" data-testid="chart-risk-distribution">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-4">
                  <Shield className="w-4 h-4" style={{ color: `${CYAN}0.5)` }} />
                  <span className="text-xs font-mono uppercase tracking-wider" style={{ color: `${CYAN}0.5)` }}>
                    Quality Scores
                  </span>
                </div>
                {data.riskDistribution.every(b => b.count === 0) ? (
                  <div className="flex items-center justify-center py-12 text-muted-foreground text-sm font-mono">No data</div>
                ) : (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={data.riskDistribution} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                      <XAxis dataKey="label" tick={{ fill: "rgba(255,255,255,0.25)", fontSize: 9, fontFamily: "monospace" }} />
                      <YAxis tick={{ fill: "rgba(255,255,255,0.25)", fontSize: 10, fontFamily: "monospace" }} allowDecimals={false} />
                      <Tooltip content={<CustomTooltip />} />
                      <Bar dataKey="count" name="Sessions" radius={[4, 4, 0, 0]}>
                        {data.riskDistribution.map((_, i) => (
                          <Cell key={i} fill={RISK_BUCKET_COLORS[i]} fillOpacity={0.7} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>
            </CollapsibleContent>
          </Collapsible>

          <Collapsible open={usersOpen} onOpenChange={setUsersOpen}>
            <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2 mb-2">
              <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest">Top Users ({data.topUsers.length} entries)</span>
              {usersOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
            </CollapsibleTrigger>
            <CollapsibleContent>
          <Card className="overflow-hidden" data-testid="table-top-users">
            <CardContent className="p-0">
              <div className="px-4 py-3 border-b flex items-center gap-2">
                <Users className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm text-foreground">Top Users</span>
                <span className="text-xs font-mono text-muted-foreground ml-auto">{data.topUsers.length} entries</span>
              </div>
              <div className="overflow-x-auto">
                <div className="min-w-[600px]">
                  <div className="grid grid-cols-6 px-4 py-2 bg-card border-b">
                    <span className="text-xs font-mono text-muted-foreground uppercase">Identity</span>
                    <span className="text-xs font-mono text-muted-foreground uppercase">IP Address</span>
                    <span className="text-xs font-mono text-muted-foreground uppercase text-right">Runs</span>
                    <span className="text-xs font-mono text-muted-foreground uppercase text-right">Blocked</span>
                    <span className="text-xs font-mono text-muted-foreground uppercase text-right">Retries</span>
                    <span className="text-xs font-mono text-muted-foreground uppercase text-right">Status</span>
                  </div>
                  {data.topUsers.length === 0 ? (
                    <div className="flex items-center justify-center py-10 text-muted-foreground text-sm font-mono">No user data</div>
                  ) : (
                    (showAllUsers ? data.topUsers : data.topUsers.slice(0, TOP_USER_LIMIT)).map((user, i) => (
                      <div
                        key={user.ip}
                        className={`grid grid-cols-6 px-4 py-2.5 border-b text-xs font-mono transition-colors cursor-pointer ${
                          i % 2 === 0 ? "bg-transparent" : "bg-white/[0.015]"
                        } hover:bg-white/[0.04]`}
                        data-testid={`row-top-user-${i}`}
                        onClick={() => { setSelectedUserIp(user.ip); setSelectedUserName(user.accessLabel || user.accessCode || undefined); }}
                      >
                        <span className="text-foreground truncate">
                          {user.accessCode ? (
                            <span className="text-cyan-400/80">{user.accessLabel || user.accessCode}</span>
                          ) : (
                            <span className="text-muted-foreground italic">No code</span>
                          )}
                          {user.city && (
                            <span className="text-xs text-muted-foreground ml-1.5">{user.city}, {user.countryCode || user.country}</span>
                          )}
                        </span>
                        <span className="text-muted-foreground truncate font-mono text-xs">
                          {user.ip}
                          {user.isVpn && <span className="text-amber-400/60 ml-1 text-xs">VPN</span>}
                        </span>
                        <span className="text-muted-foreground text-right">{user.sessionCount}</span>
                        <span className={`text-right ${user.hardlocks > 0 ? "text-red-400/80" : "text-muted-foreground"}`}>
                          {user.hardlocks > 0 ? (
                            <Link
                              href={`/usage?ip=${encodeURIComponent(user.ip)}`}
                              className="hover:underline hover:text-red-300 transition-colors"
                              data-testid={`link-hardlocks-${user.ip}`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {user.hardlocks}
                            </Link>
                          ) : user.hardlocks}
                        </span>
                        <span className={`text-right ${user.totalRetries > 5 ? "text-amber-400/80" : "text-muted-foreground"}`}>{user.totalRetries}</span>
                        <span className="text-right">
                          {user.riskFlag ? (
                            <Badge variant="outline" className="h-4 px-1.5 text-xs font-mono text-red-400 border-red-500/25 bg-red-500/10">
                              HIGH
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="h-4 px-1.5 text-xs font-mono text-green-400/60 border-green-500/15 bg-green-500/5">
                              LOW
                            </Badge>
                          )}
                        </span>
                      </div>
                    ))
                  )}
                  {data.topUsers.length > TOP_USER_LIMIT && !showAllUsers && (
                    <div className="flex justify-center py-3 border-t border-border">
                      <button className="text-xs font-mono text-muted-foreground hover:text-foreground transition-colors" onClick={() => setShowAllUsers(true)} data-testid="button-show-all-users">
                        Show all {data.topUsers.length} users
                      </button>
                    </div>
                  )}
                  {showAllUsers && data.topUsers.length > TOP_USER_LIMIT && (
                    <div className="flex justify-center py-3 border-t border-border">
                      <button className="text-xs font-mono text-muted-foreground hover:text-foreground transition-colors" onClick={() => setShowAllUsers(false)} data-testid="button-collapse-users">
                        Show fewer
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
            </CollapsibleContent>
          </Collapsible>
        </>
      ) : null}

      <EnrichedIpPanel
        ip={selectedUserIp}
        onClose={() => setSelectedUserIp(null)}
        displayName={selectedUserName}
      />
    </div>
  );
}

function StatCard({ icon: Icon, label, value, sub, color }: {
  icon: typeof TrendingUp; label: string; value: number; sub?: string;
  color: "violet" | "green" | "red" | "blue";
}) {
  const colorMap = {
    violet: { iconBg: "bg-violet-500/10", iconBorder: "border-violet-500/20", iconColor: "text-violet-400", valueColor: "text-foreground" },
    green: { iconBg: "bg-green-500/10", iconBorder: "border-green-500/20", iconColor: "text-green-400", valueColor: "text-green-400" },
    red: { iconBg: "bg-red-500/10", iconBorder: "border-red-500/20", iconColor: "text-red-400", valueColor: "text-red-400" },
    blue: { iconBg: "bg-blue-500/10", iconBorder: "border-blue-500/20", iconColor: "text-blue-400", valueColor: "text-foreground" },
  };
  const c = colorMap[color];
  return (
    <Card className="bg-card" data-testid={`stat-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <CardContent className="p-4 flex items-start gap-3">
        <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${c.iconBg} border ${c.iconBorder}`}>
          <Icon className={`w-4 h-4 ${c.iconColor}`} />
        </div>
        <div>
          <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">{label}</p>
          <p className={`text-2xl font-mono font-bold mt-0.5 ${c.valueColor}`}>{value.toLocaleString()}</p>
          {sub && <p className="text-xs font-mono text-muted-foreground mt-1">{sub}</p>}
        </div>
      </CardContent>
    </Card>
  );
}
