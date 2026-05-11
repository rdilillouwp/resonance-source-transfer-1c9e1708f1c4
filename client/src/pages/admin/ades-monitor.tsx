import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { ReceiptArchiveAlertBanner } from "@/components/receipt-archive-alert-banner";
import {
  AlertTriangle,
  ShieldOff,
  BarChart3,
  Clock,
  RefreshCw,
  Loader2,
  Tag,
  Download,
} from "lucide-react";
import { format, parseISO } from "date-fns";

// ─── Types ────────────────────────────────────────────────────────────────────

interface RepeatAlert {
  id: number;
  sessionId: number | null;
  inviteCodeId: number;
  withholdCount: number;
  windowMinutes: number;
  createdAt: string;
}

interface InviteCodeStat {
  inviteCodeId: number;
  code: string;
  label: string | null;
  withheldCount: number;
  alertCount: number;
}

interface CheckFailureStat {
  check: string;
  count: number;
}

interface AdesMonitorData {
  repeatAlerts: RepeatAlert[];
  inviteCodeStats: InviteCodeStat[];
  checkFailureCounts: CheckFailureStat[];
  totalWithheld: number;
  totalAlerts: number;
}

// ─── Check label descriptions ─────────────────────────────────────────────────

const CHECK_LABELS: Record<string, string> = {
  C1: "Single Decision",
  C2: "Dominant Constraint Operative",
  C3: "No Invented Options",
  C4: "Tradeoff Explicit",
  C5: "Multi-Layer Parity",
  C6: "No Vague Reversal",
  C7: "No Safety Language",
};

// ─── Component ────────────────────────────────────────────────────────────────

function exportToCsv(data: AdesMonitorData, days: number) {
  const escape = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return s.includes(",") || s.includes('"') || s.includes("\n") ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const sections: string[] = [];

  sections.push(`ADES Withhold Monitor Export — last ${days} day(s)`);
  sections.push(`Generated: ${new Date().toISOString()}`);
  sections.push(`Total Withheld,${data.totalWithheld}`);
  sections.push(`Total Alerts,${data.totalAlerts}`);
  sections.push("");

  sections.push("ADES Check Failure Breakdown");
  sections.push("Check,Description,Count");
  for (const item of data.checkFailureCounts) {
    sections.push([escape(item.check), escape(CHECK_LABELS[item.check] ?? item.check), escape(item.count)].join(","));
  }
  sections.push("");

  sections.push("Withheld Sessions by Invite Code");
  sections.push("Invite Code ID,Code,Label,Withheld,Alerts");
  for (const stat of data.inviteCodeStats) {
    sections.push([escape(stat.inviteCodeId), escape(stat.code), escape(stat.label), escape(stat.withheldCount), escape(stat.alertCount)].join(","));
  }
  sections.push("");

  sections.push("Repeat-Trigger Alert Log");
  sections.push("Alert ID,Invite Code ID,Session ID,Withhold Count,Window (min),Created At");
  for (const alert of data.repeatAlerts) {
    sections.push([
      escape(alert.id), escape(alert.inviteCodeId), escape(alert.sessionId),
      escape(alert.withholdCount), escape(alert.windowMinutes), escape(alert.createdAt),
    ].join(","));
  }

  const blob = new Blob([sections.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ades-monitor-${days}d-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function AdesMonitor() {
  const [days, setDays] = useState(7);

  const { data, isLoading, isError, refetch, isFetching } = useQuery<AdesMonitorData>({
    queryKey: ["/api/admin/ades-monitor", days],
    queryFn: () =>
      adminFetch(`/api/admin/ades-monitor?days=${days}`).then(r => {
        if (!r.ok) throw new Error("Failed to load ADES monitor data");
        return r.json();
      }),
  });

  const maxCheck = data?.checkFailureCounts.reduce((m, c) => Math.max(m, c.count), 0) ?? 1;

  return (
    <div className="space-y-6">
      <WolfPageHeader
        title="ADES Withhold Monitor"
        subtitle="Repeat-abuse patterns, per-invite-code withhold counts, and ADES check failure breakdown."
        icon={ShieldOff}
      />

      <ReceiptArchiveAlertBanner />

      {/* Day range selector */}
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">Window:</span>
        {[1, 7, 14, 30].map(d => (
          <Button
            key={d}
            size="sm"
            variant={days === d ? "default" : "outline"}
            onClick={() => setDays(d)}
            data-testid={`button-days-${d}`}
          >
            {d}d
          </Button>
        ))}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => refetch()}
          disabled={isFetching}
          data-testid="button-refresh"
          className="ml-auto"
        >
          {isFetching ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => data && exportToCsv(data, days)}
          disabled={!data}
          data-testid="button-export-csv"
          className="gap-1.5"
        >
          <Download className="w-4 h-4" />
          Export CSV
        </Button>
      </div>

      {isLoading && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      )}

      {isError && (
        <Card>
          <CardContent className="py-8 text-center text-destructive text-sm">
            Failed to load ADES monitor data.
          </CardContent>
        </Card>
      )}

      {data && (
        <>
          {/* Summary row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card data-testid="stat-total-withheld">
              <CardContent className="pt-5 pb-4">
                <div className="flex items-center gap-3">
                  <ShieldOff className="w-5 h-5 text-red-400 shrink-0" />
                  <div>
                    <p className="text-xs text-muted-foreground uppercase tracking-wide">Withheld Sessions</p>
                    <p className="text-2xl font-semibold">{data.totalWithheld}</p>
                    <p className="text-xs text-muted-foreground">last {days}d</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card data-testid="stat-total-alerts">
              <CardContent className="pt-5 pb-4">
                <div className="flex items-center gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                  <div>
                    <p className="text-xs text-muted-foreground uppercase tracking-wide">Repeat-Trigger Alerts</p>
                    <p className="text-2xl font-semibold">{data.totalAlerts}</p>
                    <p className="text-xs text-muted-foreground">last {days}d</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card data-testid="stat-flagged-codes">
              <CardContent className="pt-5 pb-4">
                <div className="flex items-center gap-3">
                  <Tag className="w-5 h-5 text-blue-400 shrink-0" />
                  <div>
                    <p className="text-xs text-muted-foreground uppercase tracking-wide">Flagged Invite Codes</p>
                    <p className="text-2xl font-semibold">
                      {data.inviteCodeStats.filter(s => s.alertCount > 0).length}
                    </p>
                    <p className="text-xs text-muted-foreground">with active alerts</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* ADES Check Failure Breakdown */}
          <Card data-testid="panel-check-failures">
            <CardContent className="pt-5">
              <div className="flex items-center gap-2 mb-4">
                <BarChart3 className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold">ADES Check Failure Breakdown</h3>
                <span className="text-xs text-muted-foreground ml-1">(last {days}d, failed sessions only)</span>
              </div>
              <div className="space-y-2">
                {data.checkFailureCounts.map(item => (
                  <div key={item.check} className="flex items-center gap-3" data-testid={`check-row-${item.check}`}>
                    <div className="w-10 shrink-0">
                      <Badge variant="outline" className="font-mono text-xs px-1.5">
                        {item.check}
                      </Badge>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="text-xs text-muted-foreground truncate">
                          {CHECK_LABELS[item.check] ?? item.check}
                        </span>
                        <span className="text-xs font-medium ml-2 shrink-0" data-testid={`check-count-${item.check}`}>
                          {item.count}
                        </span>
                      </div>
                      <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-red-500/70 rounded-full transition-all"
                          style={{ width: maxCheck > 0 ? `${(item.count / maxCheck) * 100}%` : "0%" }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
                {data.checkFailureCounts.every(c => c.count === 0) && (
                  <p className="text-sm text-muted-foreground text-center py-4">No check failures in this window.</p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Per-invite-code withheld counts */}
          <Card data-testid="panel-invite-code-stats">
            <CardContent className="pt-5">
              <div className="flex items-center gap-2 mb-4">
                <ShieldOff className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold">Withheld Sessions by Invite Code</h3>
                <span className="text-xs text-muted-foreground ml-1">(last {days}d)</span>
              </div>
              {data.inviteCodeStats.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">No withheld sessions in this window.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-testid="table-invite-code-stats">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground text-xs">
                        <th className="pb-2 text-left font-medium">Invite Code</th>
                        <th className="pb-2 text-left font-medium">Label</th>
                        <th className="pb-2 text-right font-medium">Withheld</th>
                        <th className="pb-2 text-right font-medium">Alerts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data.inviteCodeStats.map(stat => (
                        <tr
                          key={stat.inviteCodeId}
                          className="hover:bg-muted/30"
                          data-testid={`invite-code-row-${stat.inviteCodeId}`}
                        >
                          <td className="py-2 pr-4 font-mono text-xs">{stat.code}</td>
                          <td className="py-2 pr-4 text-muted-foreground text-xs">
                            {stat.label ?? <span className="italic opacity-50">—</span>}
                          </td>
                          <td className="py-2 text-right">
                            <Badge
                              variant={stat.withheldCount >= 3 ? "destructive" : "secondary"}
                              data-testid={`withheld-count-${stat.inviteCodeId}`}
                            >
                              {stat.withheldCount}
                            </Badge>
                          </td>
                          <td className="py-2 text-right pl-4">
                            {stat.alertCount > 0 ? (
                              <Badge variant="outline" className="border-amber-500/40 text-amber-400" data-testid={`alert-count-${stat.inviteCodeId}`}>
                                {stat.alertCount}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground text-xs">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Repeat-trigger alert log */}
          <Card data-testid="panel-repeat-alerts">
            <CardContent className="pt-5">
              <div className="flex items-center gap-2 mb-4">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-semibold">Repeat-Trigger Alert Log</h3>
                <span className="text-xs text-muted-foreground ml-1">(last {days}d, up to 200)</span>
              </div>
              {data.repeatAlerts.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">No repeat-trigger alerts in this window.</p>
              ) : (
                <div className="space-y-2">
                  {data.repeatAlerts.map(alert => (
                    <div
                      key={alert.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 px-3 py-2.5 rounded-md bg-amber-500/5 border border-amber-500/20 text-sm"
                      data-testid={`alert-row-${alert.id}`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <div className="min-w-0">
                          <span className="font-medium">Invite code #{alert.inviteCodeId}</span>
                          {" — "}
                          <span className="text-muted-foreground">
                            {alert.withholdCount} withheld in {alert.windowMinutes}min window
                          </span>
                          {alert.sessionId && (
                            <span className="text-muted-foreground text-xs ml-2">(session #{alert.sessionId})</span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 text-xs text-muted-foreground shrink-0">
                        <Clock className="w-3 h-3" />
                        <span>{format(parseISO(alert.createdAt), "MMM d, yyyy HH:mm")}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
