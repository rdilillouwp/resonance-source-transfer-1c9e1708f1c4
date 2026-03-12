import { WolfPageHeader } from "@/components/wolf-page-header";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Zap, DollarSign, Server, Wifi } from "lucide-react";
import { format } from "date-fns";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";

type SessionUsage = {
  sessionId: number;
  clientIp: string | null;
  status: string;
  routeProfile: string | null;
  provider: string | null;
  createdAt: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
};

type IpUsage = {
  clientIp: string | null;
  sessionCount: number;
  totalTokens: number;
  estimatedCostUsd: number;
};

type UsageSummary = {
  totalSessions: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  totalCostUsd: number;
};

type UsageData = {
  sessions: SessionUsage[];
  byIp: IpUsage[];
  summary: UsageSummary;
};

function fmt(n: number) {
  return n.toLocaleString();
}

function fmtCost(n: number) {
  return `$${n.toFixed(4)}`;
}

function statusColor(status: string) {
  if (status === "completed") return "text-green-400";
  if (status === "hardlocked") return "text-red-400";
  if (status === "failed") return "text-red-400/60";
  if (status === "in_progress") return "text-blue-400";
  return "text-muted-foreground";
}

type IpSortKey = "clientIp" | "sessionCount" | "totalTokens" | "estimatedCostUsd";
type SessionSortKey = "sessionId" | "createdAt" | "clientIp" | "routeProfile" | "status" | "promptTokens" | "completionTokens" | "totalTokens" | "estimatedCostUsd";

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
};

const sortHeaderClass = "text-[9px] font-mono text-muted-foreground/40 uppercase cursor-pointer select-none hover:text-muted-foreground/70 transition-colors whitespace-nowrap";

export default function AdminUsage() {
  const { data, isLoading, error } = useQuery<UsageData>({
    queryKey: ["/api/admin/usage"],
    staleTime: 30_000,
  });

  const { sortedData: sortedByIp, sortConfig: ipSort, toggleSort: toggleIpSort } = useSortableTable<IpUsage, IpSortKey>(
    data?.byIp, "estimatedCostUsd", "desc", ipComparators
  );

  const { sortedData: sortedSessions, sortConfig: sessionSort, toggleSort: toggleSessionSort } = useSortableTable<SessionUsage, SessionSortKey>(
    data?.sessions, "estimatedCostUsd", "desc", sessionComparators
  );

  const topSession = data?.sessions.length ? data.sessions.reduce((a, b) => a.estimatedCostUsd >= b.estimatedCostUsd ? a : b) : undefined;
  const topIp = data?.byIp.length ? data.byIp.reduce((a, b) => a.totalTokens >= b.totalTokens ? a : b) : undefined;

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <WolfPageHeader title="API Usage" subtitle="Token consumption and estimated cost by session and IP" icon={DollarSign} />

      {isLoading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-accent" />
        </div>
      ) : error ? (
        <Card className="glass-panel border-red-900/30">
          <CardContent className="p-6 text-center text-sm text-red-400">
            Failed to load usage data. Ensure you are authenticated as admin.
          </CardContent>
        </Card>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="glass-panel">
              <CardContent className="p-4 flex items-start gap-3">
                <Zap className="w-5 h-5 text-accent/70 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-mono text-muted-foreground/50 uppercase">Total Tokens</p>
                  <p className="text-xl font-mono font-bold mt-1">{fmt(data.summary.totalTokens)}</p>
                  <p className="text-[10px] font-mono text-muted-foreground/40 mt-1">
                    {fmt(data.summary.totalPromptTokens)} in · {fmt(data.summary.totalCompletionTokens)} out
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="glass-panel">
              <CardContent className="p-4 flex items-start gap-3">
                <DollarSign className="w-5 h-5 text-green-400/70 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-mono text-muted-foreground/50 uppercase">Est. Total Cost</p>
                  <p className="text-xl font-mono font-bold mt-1 text-green-400">${data.summary.totalCostUsd.toFixed(2)}</p>
                  <p className="text-[10px] font-mono text-muted-foreground/40 mt-1">
                    {fmt(data.summary.totalSessions)} sessions
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="glass-panel">
              <CardContent className="p-4 flex items-start gap-3">
                <Server className="w-5 h-5 text-primary/70 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-mono text-muted-foreground/50 uppercase">Most Expensive Session</p>
                  {topSession ? (
                    <>
                      <p className="text-xl font-mono font-bold mt-1">
                        SES-{String(topSession.sessionId).padStart(4, "0")}
                      </p>
                      <p className="text-[10px] font-mono text-primary/60 mt-1">{fmtCost(topSession.estimatedCostUsd)}</p>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground mt-1">—</p>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="glass-panel">
              <CardContent className="p-4 flex items-start gap-3">
                <Wifi className="w-5 h-5 text-yellow-400/70 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-mono text-muted-foreground/50 uppercase">Highest-Use IP</p>
                  {topIp ? (
                    <>
                      <p className="text-sm font-mono font-bold mt-1 truncate">{topIp.clientIp ?? "unknown"}</p>
                      <p className="text-[10px] font-mono text-muted-foreground/40 mt-1">{fmt(topIp.totalTokens)} tokens</p>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground mt-1">—</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="glass-panel overflow-hidden">
            <CardHeader className="px-4 py-3 border-b border-border/30 bg-black/20">
              <CardTitle className="text-sm font-mono">Usage by IP</CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <div className="min-w-[500px]">
                <div className="grid grid-cols-4 px-4 py-2 bg-black/30 border-b border-border/20">
                  <span className={sortHeaderClass} onClick={() => toggleIpSort("clientIp")} data-testid="sort-ip-clientIp">
                    Client IP{sortIndicator("clientIp", ipSort)}
                  </span>
                  <span className={`${sortHeaderClass} text-right`} onClick={() => toggleIpSort("sessionCount")} data-testid="sort-ip-sessionCount">
                    Sessions{sortIndicator("sessionCount", ipSort)}
                  </span>
                  <span className={`${sortHeaderClass} text-right`} onClick={() => toggleIpSort("totalTokens")} data-testid="sort-ip-totalTokens">
                    Total Tokens{sortIndicator("totalTokens", ipSort)}
                  </span>
                  <span className={`${sortHeaderClass} text-right`} onClick={() => toggleIpSort("estimatedCostUsd")} data-testid="sort-ip-estimatedCostUsd">
                    Est. Cost{sortIndicator("estimatedCostUsd", ipSort)}
                  </span>
                </div>
                {sortedByIp.length === 0 ? (
                  <div className="py-10 text-center text-sm text-muted-foreground">No data yet</div>
                ) : (
                  sortedByIp.map((row, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-4 px-4 py-2.5 border-b border-border/10 hover:bg-black/10 text-sm font-mono"
                      data-testid={`row-ip-usage-${i}`}
                    >
                      <span className="text-foreground/70">{row.clientIp ?? "unknown"}</span>
                      <span className="text-muted-foreground text-right">{row.sessionCount}</span>
                      <span className="text-muted-foreground text-right">{fmt(row.totalTokens)}</span>
                      <span className="text-green-400/80 text-right">{fmtCost(row.estimatedCostUsd)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </Card>

          <Card className="glass-panel overflow-hidden">
            <CardHeader className="px-4 py-3 border-b border-border/30 bg-black/20">
              <CardTitle className="text-sm font-mono">Usage by Session</CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <div className="min-w-[800px]">
                <div className="grid grid-cols-9 px-4 py-2 bg-black/30 border-b border-border/20">
                  <span className={sortHeaderClass} onClick={() => toggleSessionSort("sessionId")} data-testid="sort-session-sessionId">
                    Session{sortIndicator("sessionId", sessionSort)}
                  </span>
                  <span className={sortHeaderClass} onClick={() => toggleSessionSort("createdAt")} data-testid="sort-session-createdAt">
                    Date{sortIndicator("createdAt", sessionSort)}
                  </span>
                  <span className={sortHeaderClass} onClick={() => toggleSessionSort("clientIp")} data-testid="sort-session-clientIp">
                    IP{sortIndicator("clientIp", sessionSort)}
                  </span>
                  <span className={sortHeaderClass} onClick={() => toggleSessionSort("routeProfile")} data-testid="sort-session-routeProfile">
                    Profile{sortIndicator("routeProfile", sessionSort)}
                  </span>
                  <span className={sortHeaderClass} onClick={() => toggleSessionSort("status")} data-testid="sort-session-status">
                    Status{sortIndicator("status", sessionSort)}
                  </span>
                  <span className={`${sortHeaderClass} text-right`} onClick={() => toggleSessionSort("promptTokens")} data-testid="sort-session-promptTokens">
                    Prompt{sortIndicator("promptTokens", sessionSort)}
                  </span>
                  <span className={`${sortHeaderClass} text-right`} onClick={() => toggleSessionSort("completionTokens")} data-testid="sort-session-completionTokens">
                    Completion{sortIndicator("completionTokens", sessionSort)}
                  </span>
                  <span className={`${sortHeaderClass} text-right`} onClick={() => toggleSessionSort("totalTokens")} data-testid="sort-session-totalTokens">
                    Total{sortIndicator("totalTokens", sessionSort)}
                  </span>
                  <span className={`${sortHeaderClass} text-right`} onClick={() => toggleSessionSort("estimatedCostUsd")} data-testid="sort-session-estimatedCostUsd">
                    Est. Cost{sortIndicator("estimatedCostUsd", sessionSort)}
                  </span>
                </div>
                {sortedSessions.length === 0 ? (
                  <div className="py-10 text-center text-sm text-muted-foreground">No data yet</div>
                ) : (
                  sortedSessions.map(row => (
                    <div
                      key={row.sessionId}
                      className="grid grid-cols-9 px-4 py-2.5 border-b border-border/10 hover:bg-black/10 text-xs font-mono"
                      data-testid={`row-session-usage-${row.sessionId}`}
                    >
                      <span className="font-bold text-foreground/70">SES-{String(row.sessionId).padStart(4, "0")}</span>
                      <span className="text-muted-foreground/60">{format(new Date(row.createdAt), "MMM d HH:mm")}</span>
                      <span className="text-muted-foreground/50 truncate">{row.clientIp ?? "—"}</span>
                      <span className="text-muted-foreground/50 truncate">{row.routeProfile ?? "—"}</span>
                      <span className={statusColor(row.status)}>{row.status.replace("_", " ")}</span>
                      <span className="text-muted-foreground/60 text-right">{fmt(row.promptTokens)}</span>
                      <span className="text-muted-foreground/60 text-right">{fmt(row.completionTokens)}</span>
                      <span className="text-foreground/70 text-right">{fmt(row.totalTokens)}</span>
                      <span className="text-green-400/80 text-right">{fmtCost(row.estimatedCostUsd)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </Card>

          <p className="text-[11px] font-mono text-muted-foreground/30 text-center pb-4">
            Cost estimates based on configured pricing rates. Actual billed amounts may differ.
          </p>
        </>
      ) : null}
    </div>
  );
}
