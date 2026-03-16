import { WolfPageHeader } from "@/components/wolf-page-header";
import { useProtocols } from "@/hooks/use-protocols";
import { useSessions } from "@/hooks/use-sessions";
import { useLogs } from "@/hooks/use-logs";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Activity, ShieldAlert, CheckCircle2, List, Loader2, Ban, Trash2, ChevronDown, ChevronUp, HeartPulse, Terminal, Clock, GitMerge, AlertTriangle, FileText, Shield, Inbox } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { formatDistanceToNow } from "date-fns";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { useState, useMemo } from "react";
import { Skeleton } from "@/components/ui/skeleton";

interface IpBan {
  id: number;
  ip: string;
  offenseCount: number;
  isPermanent: boolean;
  bannedAt: string;
  updatedAt: string;
}

function MiniSparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const w = 60;
  const h = 20;
  const points = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - (v / max) * (h - 2);
    return `${x},${y}`;
  }).join(" ");
  return (
    <svg width={w} height={h} className="ml-auto opacity-60">
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ACTION_SEVERITY: Record<string, "info" | "warn" | "error" | "success"> = {
  phase_passed: "success",
  session_completed: "success",
  admin_login: "info",
  session_started: "info",
  session_input: "info",
  telemetry_event: "info",
  admin_invite_created: "info",
  admin_invite_deleted: "info",
  admin_pricing_updated: "info",
  phase_failed: "warn",
  retry_scheduled: "warn",
  hardlock_triggered: "error",
  prompt_inspector_breach: "error",
  abuse_strike: "error",
  ip_banned: "error",
};

function getSeverity(action: string): "info" | "warn" | "error" | "success" {
  return ACTION_SEVERITY[action] ?? "info";
}

const SEVERITY_COLORS = {
  success: { dot: "#22c55e", bg: "rgba(34,197,94,0.06)", border: "rgba(34,197,94,0.15)" },
  info: { dot: "rgba(0,229,255,0.70)", bg: "rgba(0,229,255,0.04)", border: "rgba(0,229,255,0.10)" },
  warn: { dot: "#eab308", bg: "rgba(234,179,8,0.06)", border: "rgba(234,179,8,0.15)" },
  error: { dot: "#ef4444", bg: "rgba(239,68,68,0.06)", border: "rgba(239,68,68,0.15)" },
};

export default function Dashboard() {
  const { data: protocols, isLoading: isLoadingProtocols } = useProtocols();
  const { data: sessions, isLoading: isLoadingSessions } = useSessions();
  const { data: logs, isLoading: isLoadingLogs } = useLogs();
  const queryClient = useQueryClient();
  const { data: bans, isLoading: isLoadingBans } = useQuery<IpBan[]>({
    queryKey: ["/api/admin/bans"],
    refetchInterval: 30000,
  });
  const { data: patternSummary } = useQuery<{ candidates: number; recurring: number; canonGrade: number; driftWarnings: number }>({
    queryKey: ["/api/admin/cross-run-patterns/summary"],
    queryFn: () => adminFetch("/api/admin/cross-run-patterns/summary").then(r => r.json()),
    staleTime: 60000,
  });
  const { data: pendingApiRequests } = useQuery<{ id: number; orgName: string; contactEmail: string; status: string; createdAt: string }[]>({
    queryKey: ["/api/admin/api-requests", "pending"],
    queryFn: () => adminFetch("/api/admin/api-requests?status=pending").then(r => r.json()),
    staleTime: 30000,
  });
  const { data: pendingAccessRequests } = useQuery<{ id: number; email: string; status: string; createdAt: string }[]>({
    queryKey: ["/api/admin/access-requests", "pending"],
    queryFn: () => adminFetch("/api/admin/access-requests?status=pending").then(r => r.json()),
    staleTime: 30000,
  });
  const unbanMutation = useMutation({
    mutationFn: async (ip: string) => {
      const res = await adminFetch(`/api/admin/bans/${encodeURIComponent(ip)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to unban");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/bans"] }),
  });

  const [bansExpanded, setBansExpanded] = useState(false);
  const [sessionsExpanded, setSessionsExpanded] = useState(true);
  const [logsExpanded, setLogsExpanded] = useState(true);

  const activeSessions = useMemo(() => sessions?.filter(s => s.status === "in_progress") || [], [sessions]);
  const lockedSessions = useMemo(() => sessions?.filter(s => s.status === "hardlocked") || [], [sessions]);
  const completedSessions = useMemo(() => sessions?.filter(s => s.status === "completed") || [], [sessions]);

  const lastHardlock = useMemo(() => {
    if (!lockedSessions.length) return null;
    const sorted = [...lockedSessions].sort((a, b) =>
      new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
    );
    return sorted[0];
  }, [lockedSessions]);

  const sessionSparkline = useMemo(() => {
    if (!sessions?.length) return [];
    const sorted = [...sessions].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const buckets: number[] = [];
    const bucketSize = Math.max(1, Math.floor(sorted.length / 8));
    for (let i = 0; i < sorted.length; i += bucketSize) {
      buckets.push(sorted.slice(i, i + bucketSize).length);
    }
    return buckets.slice(-8);
  }, [sessions]);

  if (isLoadingProtocols || isLoadingSessions || isLoadingLogs) {
    return (
      <div className="space-y-8 p-2" data-testid="skeleton-dashboard">
        <div className="flex items-center gap-3">
          <Skeleton className="h-10 w-10 rounded-lg" />
          <div className="space-y-2">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-3 w-72" />
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-border/30 p-4 space-y-3">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-8 w-16" />
              <Skeleton className="h-2 w-full" />
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-border/30 p-4 space-y-3">
          <Skeleton className="h-4 w-32" />
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="h-2 w-2 rounded-full" />
              <Skeleton className="h-3 w-full" />
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-border/30 p-4 space-y-3">
          <Skeleton className="h-4 w-40" />
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  const totalSessions = sessions?.length ?? 0;
  const successRate = totalSessions > 0 ? Math.round((completedSessions.length / totalSessions) * 100) : 0;
  const hasBans = bans && bans.length > 0;

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <WolfPageHeader title="System Overview" subtitle="Monitor protocol enforcement and active execution sessions" icon={Activity} />

      {(() => {
        const apiCount = pendingApiRequests?.length ?? 0;
        const accessCount = pendingAccessRequests?.length ?? 0;
        const totalPending = apiCount + accessCount;
        const hasHardlocks = lockedSessions.length > 0;
        if (totalPending === 0 && !hasHardlocks && !hasBans) return null;
        return (
          <div className="rounded-xl overflow-hidden" data-testid="panel-needs-attention"
            style={{
              background: "linear-gradient(135deg, rgba(239,68,68,0.03) 0%, rgba(234,179,8,0.03) 50%, rgba(6,10,15,0.8) 100%)",
              border: "1px solid rgba(239,68,68,0.15)",
            }}>
            <div className="px-4 py-3 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(239,68,68,0.10)" }}>
              <AlertTriangle className="w-4 h-4" style={{ color: "rgba(239,68,68,0.65)" }} />
              <span className="font-mono text-[10px] tracking-[0.14em] uppercase font-bold" style={{ color: "rgba(239,68,68,0.70)" }}>
                NEEDS ATTENTION
              </span>
              <span className="ml-auto text-[10px] font-mono px-1.5 py-0.5 rounded"
                style={{ background: "rgba(239,68,68,0.10)", color: "rgba(239,68,68,0.65)" }}>
                {totalPending + (hasHardlocks ? 1 : 0) + (hasBans ? 1 : 0)} item{(totalPending + (hasHardlocks ? 1 : 0) + (hasBans ? 1 : 0)) !== 1 ? "s" : ""}
              </span>
            </div>
            <div className="p-3 space-y-2">
              {apiCount > 0 && (
                <Link href="/requests#api">
                  <div className="flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-all hover:bg-white/[0.03]"
                    data-testid="attention-api-requests"
                    style={{ background: "rgba(234,179,8,0.04)", border: "1px solid rgba(234,179,8,0.12)" }}>
                    <FileText className="w-4 h-4 shrink-0" style={{ color: "rgba(234,179,8,0.65)" }} />
                    <div className="flex-1 min-w-0">
                      <span className="text-xs font-medium text-white/70">{apiCount} pending API request{apiCount !== 1 ? "s" : ""}</span>
                      <p className="text-[10px] font-mono text-white/30 mt-0.5">Review and approve or reject</p>
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 -rotate-90 text-white/20" />
                  </div>
                </Link>
              )}
              {accessCount > 0 && (
                <Link href="/requests#access">
                  <div className="flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-all hover:bg-white/[0.03]"
                    data-testid="attention-access-requests"
                    style={{ background: "rgba(139,92,246,0.04)", border: "1px solid rgba(139,92,246,0.12)" }}>
                    <Shield className="w-4 h-4 shrink-0" style={{ color: "rgba(139,92,246,0.65)" }} />
                    <div className="flex-1 min-w-0">
                      <span className="text-xs font-medium text-white/70">{accessCount} pending access request{accessCount !== 1 ? "s" : ""}</span>
                      <p className="text-[10px] font-mono text-white/30 mt-0.5">Grant or deny platform access</p>
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 -rotate-90 text-white/20" />
                  </div>
                </Link>
              )}
              {hasHardlocks && (
                <Link href={lastHardlock ? `/audit-logs?session=${lastHardlock.id}` : "/audit-logs?status=hardlocked"}>
                  <div className="flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-all hover:bg-white/[0.03]"
                    data-testid="attention-hardlocks"
                    style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.12)" }}>
                    <ShieldAlert className="w-4 h-4 shrink-0" style={{ color: "rgba(239,68,68,0.60)" }} />
                    <div className="flex-1 min-w-0">
                      <span className="text-xs font-medium text-white/70">{lockedSessions.length} hardlocked session{lockedSessions.length !== 1 ? "s" : ""}</span>
                      <p className="text-[10px] font-mono text-white/30 mt-0.5">
                        {lastHardlock ? `Last: ${formatDistanceToNow(new Date(lastHardlock.updatedAt || lastHardlock.createdAt), { addSuffix: true })}` : "Review failed sessions"}
                      </p>
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 -rotate-90 text-white/20" />
                  </div>
                </Link>
              )}
              {hasBans && (
                <div className="flex items-center gap-3 p-3 rounded-lg"
                  data-testid="attention-bans"
                  style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.10)" }}>
                  <Ban className="w-4 h-4 shrink-0" style={{ color: "rgba(239,68,68,0.50)" }} />
                  <div className="flex-1 min-w-0">
                    <span className="text-xs font-medium text-white/60">{bans!.length} banned IP{bans!.length !== 1 ? "s" : ""}</span>
                    <p className="text-[10px] font-mono text-white/25 mt-0.5">Active IP bans in effect</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      <div className="rounded-xl p-3 flex flex-wrap items-center gap-x-6 gap-y-2"
        data-testid="panel-system-health"
        style={{
          background: "linear-gradient(90deg, rgba(0,229,255,0.04) 0%, rgba(6,10,15,0.8) 50%, rgba(0,229,255,0.04) 100%)",
          border: "1px solid rgba(0,229,255,0.12)",
        }}>
        <div className="flex items-center gap-2">
          <HeartPulse className="w-4 h-4" style={{ color: "rgba(0,229,255,0.65)" }} />
          <span className="font-mono text-[10px] tracking-[0.14em] uppercase" style={{ color: "rgba(0,229,255,0.55)" }}>
            SYSTEM HEALTH
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-1.5 h-1.5 rounded-full" style={{
            background: "#22c55e",
            boxShadow: "0 0 6px rgba(34,197,94,0.5)",
          }} />
          <span className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.50)" }}>
            {activeSessions.length > 0 ? `${activeSessions.length} ACTIVE` : "IDLE"}
          </span>
        </div>
        <span className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.35)" }}>
          {successRate}% SUCCESS RATE
        </span>
        {lastHardlock && (
          <span className="font-mono text-[10px]" style={{ color: "rgba(239,68,68,0.55)" }}>
            LAST HARDLOCK: {formatDistanceToNow(new Date(lastHardlock.updatedAt || lastHardlock.createdAt), { addSuffix: true })}
          </span>
        )}
        <span className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.25)" }}>
          {totalSessions} TOTAL SESSIONS
        </span>
      </div>

      {patternSummary && (
        <Link href="/intelligence#cross-run">
          <div className="rounded-xl p-3 flex flex-wrap items-center gap-x-6 gap-y-2 cursor-pointer hover:border-violet-500/30 transition-all"
            data-testid="panel-cross-run-summary"
            style={{
              background: "linear-gradient(90deg, rgba(139,92,246,0.04) 0%, rgba(6,10,15,0.8) 50%, rgba(139,92,246,0.04) 100%)",
              border: "1px solid rgba(139,92,246,0.12)",
            }}>
            <div className="flex items-center gap-2">
              <GitMerge className="w-4 h-4" style={{ color: "rgba(139,92,246,0.65)" }} />
              <span className="font-mono text-[10px] tracking-[0.14em] uppercase" style={{ color: "rgba(139,92,246,0.55)" }}>
                CROSS-RUN REGISTRY
              </span>
            </div>
            <span className="font-mono text-[10px]" style={{ color: "rgba(96,165,250,0.55)" }}>
              {patternSummary.candidates} CANDIDATE{patternSummary.candidates !== 1 ? "S" : ""}
            </span>
            <span className="font-mono text-[10px]" style={{ color: "rgba(251,191,36,0.55)" }}>
              {patternSummary.recurring} RECURRING
            </span>
            <span className="font-mono text-[10px]" style={{ color: "rgba(52,211,153,0.55)" }}>
              {patternSummary.canonGrade} CANON
            </span>
            {patternSummary.driftWarnings > 0 && (
              <span className="font-mono text-[10px]" style={{ color: "rgba(225,29,72,0.55)" }}>
                {patternSummary.driftWarnings} DRIFT
              </span>
            )}
          </div>
        </Link>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="grid-stat-cards">
        <Link href="/intelligence#protocols">
          <div className="glass-panel rounded-xl p-4 cursor-pointer hover:border-primary/40 transition-all group"
            data-testid="card-stat-protocols"
            style={{ background: "linear-gradient(135deg, rgba(0,229,255,0.04) 0%, rgba(6,10,15,0.6) 100%)", borderLeft: "3px solid rgba(0,229,255,0.40)" }}>
            <div className="flex items-center justify-between mb-3">
              <span className="font-mono text-[10px] tracking-wider uppercase" style={{ color: "rgba(0,229,255,0.50)" }}>PROTOCOLS</span>
              <List className="w-4 h-4" style={{ color: "rgba(0,229,255,0.45)" }} />
            </div>
            <div className="text-2xl font-bold font-orbitron" style={{ color: "rgba(0,229,255,0.90)" }}>{protocols?.length || 0}</div>
            <div className="text-[10px] font-mono mt-1" style={{ color: "rgba(255,255,255,0.30)" }}>DEFINED SCHEMAS</div>
          </div>
        </Link>

        <Link href="/sessions">
          <div className="glass-panel rounded-xl p-4 cursor-pointer hover:border-blue-500/30 transition-all group"
            data-testid="card-stat-active"
            style={{ background: "linear-gradient(135deg, rgba(59,130,246,0.04) 0%, rgba(6,10,15,0.6) 100%)", borderLeft: "3px solid rgba(59,130,246,0.40)" }}>
            <div className="flex items-center justify-between mb-3">
              <span className="font-mono text-[10px] tracking-wider uppercase" style={{ color: "rgba(59,130,246,0.55)" }}>ACTIVE</span>
              <Activity className="w-4 h-4" style={{ color: "rgba(59,130,246,0.50)" }} />
            </div>
            <div className="flex items-center gap-3">
              <div className="text-2xl font-bold font-orbitron" style={{ color: "rgba(59,130,246,0.90)" }}>{activeSessions.length}</div>
              <MiniSparkline values={sessionSparkline} color="rgba(59,130,246,0.6)" />
            </div>
            <div className="text-[10px] font-mono mt-1" style={{ color: "rgba(255,255,255,0.30)" }}>IN PROGRESS</div>
          </div>
        </Link>

        <Link href="/audit-logs?status=hardlocked">
          <div className="glass-panel rounded-xl p-4 cursor-pointer hover:border-red-500/30 transition-all group"
            data-testid="card-stat-hardlocked"
            style={{ background: "linear-gradient(135deg, rgba(239,68,68,0.04) 0%, rgba(6,10,15,0.6) 100%)", borderLeft: "3px solid rgba(239,68,68,0.35)" }}>
            <div className="flex items-center justify-between mb-3">
              <span className="font-mono text-[10px] tracking-wider uppercase" style={{ color: "rgba(239,68,68,0.55)" }}>HARDLOCKED</span>
              <ShieldAlert className="w-4 h-4" style={{ color: "rgba(239,68,68,0.50)" }} />
            </div>
            <div className="text-2xl font-bold font-orbitron" style={{ color: "rgba(239,68,68,0.85)" }}>{lockedSessions.length}</div>
            <div className="text-[10px] font-mono mt-1" style={{ color: "rgba(255,255,255,0.30)" }}>REQUIRES ATTENTION</div>
          </div>
        </Link>

        <Link href="/audit-logs?status=completed">
          <div className="glass-panel rounded-xl p-4 cursor-pointer hover:border-green-500/30 transition-all group"
            data-testid="card-stat-completed"
            style={{ background: "linear-gradient(135deg, rgba(34,197,94,0.04) 0%, rgba(6,10,15,0.6) 100%)", borderLeft: "3px solid rgba(34,197,94,0.35)" }}>
            <div className="flex items-center justify-between mb-3">
              <span className="font-mono text-[10px] tracking-wider uppercase" style={{ color: "rgba(34,197,94,0.55)" }}>COMPLETED</span>
              <CheckCircle2 className="w-4 h-4" style={{ color: "rgba(34,197,94,0.50)" }} />
            </div>
            <div className="text-2xl font-bold font-orbitron" style={{ color: "rgba(34,197,94,0.85)" }}>{completedSessions.length}</div>
            <div className="text-[10px] font-mono mt-1" style={{ color: "rgba(255,255,255,0.30)" }}>{successRate}% SUCCESS</div>
          </div>
        </Link>
      </div>

      {(hasBans || !isLoadingBans) && (
        <div className="glass-panel rounded-xl overflow-hidden" data-testid="table-banned-ips"
          style={{ borderLeft: hasBans ? "3px solid rgba(239,68,68,0.35)" : undefined }}>
          <button
            onClick={() => setBansExpanded(e => !e)}
            className="w-full flex items-center justify-between p-4 text-left transition-colors"
            data-testid="button-toggle-bans"
            style={{ background: hasBans ? "rgba(239,68,68,0.03)" : "transparent" }}>
            <div className="flex items-center gap-2">
              <Ban className="w-4 h-4" style={{ color: hasBans ? "rgba(239,68,68,0.60)" : "rgba(255,255,255,0.20)" }} />
              <span className="text-sm font-medium" style={{ color: hasBans ? "rgba(255,255,255,0.70)" : "rgba(255,255,255,0.35)" }}>
                Banned IPs
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{
                background: hasBans ? "rgba(239,68,68,0.10)" : "rgba(255,255,255,0.05)",
                color: hasBans ? "rgba(239,68,68,0.70)" : "rgba(255,255,255,0.30)",
              }}>
                {bans?.length ?? 0}
              </span>
            </div>
            {bansExpanded ? <ChevronUp className="w-4 h-4 text-white/30" /> : <ChevronDown className="w-4 h-4 text-white/30" />}
          </button>
          {bansExpanded && (
            <div className="px-4 pb-4">
              {isLoadingBans ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
                  <Loader2 className="w-4 h-4 animate-spin" />Loading...
                </div>
              ) : !hasBans ? (
                <div className="flex flex-col items-center justify-center h-16 text-center">
                  <p className="text-xs text-muted-foreground font-mono">No banned IPs</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {bans!.map(ban => (
                    <div key={ban.id} className="flex items-center justify-between p-3 rounded-lg border border-white/5 hover:border-red-500/20 transition-colors"
                      style={{ background: "rgba(0,0,0,0.20)" }}>
                      <div>
                        <div className="flex items-center gap-2">
                          <Link href={`/audit-logs?ip=${encodeURIComponent(ban.ip)}`} className="font-mono text-sm text-white/70 hover:text-red-400/80 transition-colors" data-testid={`link-ban-ip-${ban.ip}`}>{ban.ip}</Link>
                          {ban.isPermanent && (
                            <span className="text-[9px] font-mono font-bold bg-red-950/40 border border-destructive/30 text-destructive px-1.5 py-0.5 rounded">PERMANENT</span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground mt-1 font-mono">
                          {ban.offenseCount} offense{ban.offenseCount !== 1 ? "s" : ""} · {formatDistanceToNow(new Date(ban.bannedAt), { addSuffix: true })}
                        </div>
                      </div>
                      <Button
                        data-testid={`button-unban-${ban.ip}`}
                        size="sm"
                        variant="outline"
                        disabled={unbanMutation.isPending}
                        onClick={() => unbanMutation.mutate(ban.ip)}
                        className="text-xs border-white/10 text-white/40 hover:text-white/70 hover:border-red-400/30"
                      >
                        <Trash2 className="w-3 h-3 mr-1" />Unban
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-xl overflow-hidden" data-testid="panel-active-sessions">
          <button
            onClick={() => setSessionsExpanded(e => !e)}
            className="w-full p-4 flex items-center gap-2 text-left transition-colors hover:bg-white/[0.01]"
            data-testid="button-toggle-sessions"
            style={{ borderBottom: "1px solid rgba(0,229,255,0.08)" }}>
            <Terminal className="w-4 h-4" style={{ color: "rgba(59,130,246,0.65)" }} />
            <span className="text-sm font-medium text-white/70">Active Sessions</span>
            {activeSessions.length > 0 && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded ml-auto"
                style={{ background: "rgba(59,130,246,0.10)", color: "rgba(59,130,246,0.70)" }}>
                {activeSessions.length} RUNNING
              </span>
            )}
            {sessionsExpanded ? <ChevronUp className="w-4 h-4 text-white/30" /> : <ChevronDown className="w-4 h-4 text-white/30" />}
          </button>
          {sessionsExpanded && <div className="p-4">
            {activeSessions.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-32 text-center">
                <div className="text-xs font-mono text-white/25 mb-2">No active sessions</div>
                <Link href="/sessions">
                  <Button variant="link" className="text-xs" style={{ color: "rgba(0,229,255,0.60)" }}>View All Sessions</Button>
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {activeSessions.slice(0, 5).map((session) => {
                  const protocol = protocols?.find(p => p.id === session.protocolId);
                  const phaseProgress = session.currentPhaseIndex ?? 0;
                  const def = protocol?.definition as Record<string, unknown> | undefined;
                  const totalPhases = (Array.isArray(def?.phases) ? def.phases.length : 21);
                  const progressPct = Math.round((phaseProgress / totalPhases) * 100);
                  return (
                    <Link key={session.id} href={`/audit-logs?session=${session.id}`}>
                      <div className="p-3 rounded-lg border border-white/5 hover:border-blue-500/20 transition-all cursor-pointer"
                        data-testid={`card-active-session-${session.id}`}
                        style={{ background: "rgba(0,0,0,0.20)" }}>
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs" style={{ color: "rgba(0,229,255,0.75)" }}>
                              SES-{session.id.toString().padStart(4, '0')}
                            </span>
                            <StatusBadge status={session.status} />
                          </div>
                          <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.30)" }}>
                            Phase {phaseProgress}/{totalPhases}
                          </span>
                        </div>
                        <div className="text-[10px] text-white/35 font-mono mb-2">
                          {protocol?.name || 'Protocol'} · {formatDistanceToNow(new Date(session.createdAt), { addSuffix: true })}
                        </div>
                        <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
                          <div className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${progressPct}%`,
                              background: "linear-gradient(90deg, rgba(59,130,246,0.60) 0%, rgba(0,229,255,0.60) 100%)",
                              boxShadow: "0 0 6px rgba(59,130,246,0.30)",
                            }} />
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>}
        </div>

        <div className="glass-panel rounded-xl overflow-hidden" data-testid="panel-recent-audit">
          <button
            onClick={() => setLogsExpanded(e => !e)}
            className="w-full p-4 flex items-center gap-2 text-left transition-colors hover:bg-white/[0.01]"
            data-testid="button-toggle-logs"
            style={{ borderBottom: "1px solid rgba(0,229,255,0.08)" }}>
            <Clock className="w-4 h-4" style={{ color: "rgba(0,229,255,0.55)" }} />
            <span className="text-sm font-medium text-white/70">Recent Audit Logs</span>
            <span className="ml-auto" />
            {logsExpanded ? <ChevronUp className="w-4 h-4 text-white/30" /> : <ChevronDown className="w-4 h-4 text-white/30" />}
          </button>
          {logsExpanded && <div className="p-4">
            <div className="space-y-2">
              {logs?.slice(0, 7).map((log) => {
                const severity = getSeverity(log.action);
                const colors = SEVERITY_COLORS[severity];
                const logHref = log.sessionId ? `/audit-logs?session=${log.sessionId}` : "/audit-logs";
                return (
                  <Link key={log.id} href={logHref} className="block no-underline">
                    <div
                      className="flex items-start gap-3 p-2.5 rounded-lg transition-all cursor-pointer hover:brightness-125 hover:scale-[1.01]"
                      data-testid={`card-audit-log-${log.id}`}
                      style={{ background: colors.bg, border: `1px solid ${colors.border}` }}>
                      <div className="mt-1.5 w-2 h-2 rounded-full shrink-0" style={{ background: colors.dot }} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium capitalize truncate" style={{ color: "rgba(255,255,255,0.65)" }}>
                            {log.action.replace(/_/g, " ")}
                          </span>
                          <span className="text-[9px] text-white/25 font-mono shrink-0">
                            {formatDistanceToNow(new Date(log.createdAt), { addSuffix: true })}
                          </span>
                        </div>
                        <div className="text-[10px] text-white/30 font-mono truncate mt-0.5">
                          {log.sessionId ? `SES-${log.sessionId.toString().padStart(4, "0")}` : "SYSTEM"}
                          {log.phaseExecutionId ? ` · EXEC-${log.phaseExecutionId}` : ""}
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              })}
              {(!logs || logs.length === 0) && (
                <div className="flex flex-col items-center justify-center h-32 text-center">
                  <p className="text-xs text-muted-foreground font-mono">No logs recorded yet</p>
                </div>
              )}
            </div>
            <div className="mt-3 text-center">
              <Link href="/audit-logs">
                <Button variant="ghost" size="sm" className="text-[10px] font-mono" style={{ color: "rgba(0,229,255,0.50)" }}>
                  VIEW ALL LOGS
                </Button>
              </Link>
            </div>
          </div>}
        </div>
      </div>
    </div>
  );
}
