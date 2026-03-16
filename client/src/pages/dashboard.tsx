import { WolfPageHeader } from "@/components/wolf-page-header";
import { useProtocols } from "@/hooks/use-protocols";
import { useSessions } from "@/hooks/use-sessions";
import { useLogs } from "@/hooks/use-logs";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Activity, ShieldAlert, CheckCircle2, List, Loader2, Ban, Trash2, ChevronDown, ChevronUp, HeartPulse, Terminal, Clock, GitMerge, AlertTriangle, FileText, Shield, Inbox, TrendingUp, Brain, CreditCard, Search, MessageCircle, Settings, BookOpen, Key, BarChart3 } from "lucide-react";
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

const QUICK_ACCESS_CARDS = [
  {
    title: "Analytics",
    description: "See how sessions are performing over time — success rates, trends, and which AI models work best.",
    icon: TrendingUp,
    url: "/analytics",
    color: "rgba(139,92,246,",
  },
  {
    title: "Intelligence Hub",
    description: "Understand what the AI is learning on its own, how users react, and whether evidence is reliable.",
    icon: Brain,
    url: "/intelligence",
    color: "rgba(0,229,255,",
  },
  {
    title: "Sessions",
    description: "View all active and past sessions. See progress, status, and drill into individual runs.",
    icon: Terminal,
    url: "/sessions",
    color: "rgba(59,130,246,",
  },
  {
    title: "Audit Logs",
    description: "Full activity history — every session event, security alert, and admin action is recorded here.",
    icon: Shield,
    url: "/audit-logs",
    color: "rgba(234,179,8,",
  },
  {
    title: "People & Access",
    description: "Review access requests, manage invites, and handle API key requests from organizations.",
    icon: Inbox,
    url: "/requests",
    color: "rgba(34,197,94,",
  },
  {
    title: "Billing",
    description: "Manage organizations, API keys, pricing tiers, and usage-based billing.",
    icon: CreditCard,
    url: "/billing",
    color: "rgba(251,146,60,",
  },
];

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
      <WolfPageHeader title="Command Center" subtitle="Everything you need to know about your system at a glance" icon={Activity} />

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
              <div className="flex flex-col">
                <span className="font-mono text-[10px] tracking-[0.14em] uppercase font-bold" style={{ color: "rgba(239,68,68,0.70)" }}>
                  ACTION ITEMS
                </span>
                <span className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>
                  Things that need your attention right now
                </span>
              </div>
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
                      <span className="text-xs font-medium text-white/70">{apiCount} organization{apiCount !== 1 ? "s" : ""} waiting for API access</span>
                      <p className="text-[10px] font-mono text-white/30 mt-0.5">Review and approve or reject their requests</p>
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
                      <span className="text-xs font-medium text-white/70">{accessCount} person{accessCount !== 1 ? "s" : ""} requesting platform access</span>
                      <p className="text-[10px] font-mono text-white/30 mt-0.5">Grant or deny their access to the system</p>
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
                      <span className="text-xs font-medium text-white/70">{lockedSessions.length} stopped session{lockedSessions.length !== 1 ? "s" : ""}</span>
                      <p className="text-[10px] font-mono text-white/30 mt-0.5">
                        {lastHardlock
                          ? `These sessions were halted because something went wrong. Last one: ${formatDistanceToNow(new Date(lastHardlock.updatedAt || lastHardlock.createdAt), { addSuffix: true })}`
                          : "Sessions that were stopped because something went wrong"}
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
                    <span className="text-xs font-medium text-white/60">{bans!.length} blocked IP address{bans!.length !== 1 ? "es" : ""}</span>
                    <p className="text-[10px] font-mono text-white/25 mt-0.5">These IPs are banned from using the system due to violations</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      <div className="rounded-xl p-4"
        data-testid="panel-system-health"
        style={{
          background: "linear-gradient(90deg, rgba(0,229,255,0.04) 0%, rgba(6,10,15,0.8) 50%, rgba(0,229,255,0.04) 100%)",
          border: "1px solid rgba(0,229,255,0.12)",
        }}>
        <div className="flex items-center gap-2 mb-3">
          <HeartPulse className="w-4 h-4" style={{ color: "rgba(0,229,255,0.65)" }} />
          <span className="font-mono text-[10px] tracking-[0.14em] uppercase" style={{ color: "rgba(0,229,255,0.55)" }}>
            SYSTEM HEALTH
          </span>
          <span className="text-[10px] font-mono ml-2" style={{ color: "rgba(229,233,240,0.30)" }}>
            How things are running right now
          </span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-lg p-3" style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.08)" }}>
            <div className="flex items-center gap-1.5 mb-1">
              <div className="w-1.5 h-1.5 rounded-full" style={{
                background: activeSessions.length > 0 ? "#22c55e" : "rgba(0,229,255,0.40)",
                boxShadow: activeSessions.length > 0 ? "0 0 6px rgba(34,197,94,0.5)" : "none",
              }} />
              <span className="font-mono text-[10px] font-bold" style={{ color: "rgba(229,233,240,0.70)" }}>
                {activeSessions.length > 0 ? `${activeSessions.length} Active` : "Idle"}
              </span>
            </div>
            <span className="text-[9px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>
              {activeSessions.length > 0 ? "Sessions running now" : "No sessions running"}
            </span>
          </div>
          <div className="rounded-lg p-3" style={{ background: "rgba(34,197,94,0.03)", border: "1px solid rgba(34,197,94,0.08)" }}>
            <span className="font-mono text-[10px] font-bold" style={{ color: "rgba(34,197,94,0.70)" }}>
              {successRate}% Success
            </span>
            <div className="text-[9px] font-mono mt-1" style={{ color: "rgba(229,233,240,0.35)" }}>
              {completedSessions.length} of {totalSessions} sessions completed
            </div>
          </div>
          <div className="rounded-lg p-3" style={{ background: lockedSessions.length > 0 ? "rgba(239,68,68,0.03)" : "rgba(0,229,255,0.02)", border: `1px solid ${lockedSessions.length > 0 ? "rgba(239,68,68,0.08)" : "rgba(0,229,255,0.06)"}` }}>
            <span className="font-mono text-[10px] font-bold" style={{ color: lockedSessions.length > 0 ? "rgba(239,68,68,0.70)" : "rgba(229,233,240,0.50)" }}>
              {lockedSessions.length} Stopped
            </span>
            <div className="text-[9px] font-mono mt-1" style={{ color: "rgba(229,233,240,0.35)" }}>
              {lockedSessions.length > 0 ? "Sessions halted due to errors" : "No sessions have been stopped"}
            </div>
          </div>
          <div className="rounded-lg p-3" style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.06)" }}>
            <span className="font-mono text-[10px] font-bold" style={{ color: "rgba(229,233,240,0.50)" }}>
              {totalSessions} Total
            </span>
            <div className="text-[9px] font-mono mt-1" style={{ color: "rgba(229,233,240,0.35)" }}>
              All sessions ever created
            </div>
          </div>
        </div>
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
              <div>
                <span className="font-mono text-[10px] tracking-[0.14em] uppercase" style={{ color: "rgba(139,92,246,0.55)" }}>
                  RECURRING PATTERNS
                </span>
                <span className="text-[10px] font-mono ml-2" style={{ color: "rgba(229,233,240,0.30)" }}>
                  Behaviors that keep appearing across sessions
                </span>
              </div>
            </div>
            <div className="flex items-center gap-4 ml-auto">
              <span className="font-mono text-[10px]" style={{ color: "rgba(96,165,250,0.55)" }}>
                {patternSummary.candidates} new
              </span>
              <span className="font-mono text-[10px]" style={{ color: "rgba(251,191,36,0.55)" }}>
                {patternSummary.recurring} recurring
              </span>
              <span className="font-mono text-[10px]" style={{ color: "rgba(52,211,153,0.55)" }}>
                {patternSummary.canonGrade} confirmed
              </span>
              {patternSummary.driftWarnings > 0 && (
                <span className="font-mono text-[10px]" style={{ color: "rgba(225,29,72,0.55)" }}>
                  {patternSummary.driftWarnings} drifting
                </span>
              )}
            </div>
          </div>
        </Link>
      )}

      <div>
        <div className="flex items-center gap-2 mb-3">
          <BarChart3 className="w-4 h-4" style={{ color: "rgba(0,229,255,0.45)" }} />
          <span className="font-mono text-[10px] tracking-[0.14em] uppercase" style={{ color: "rgba(0,229,255,0.45)" }}>
            QUICK ACCESS
          </span>
          <span className="text-[10px] font-mono ml-2" style={{ color: "rgba(229,233,240,0.30)" }}>
            Jump to any area of the admin panel
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3" data-testid="grid-quick-access">
          {QUICK_ACCESS_CARDS.map((card) => (
            <Link key={card.url} href={card.url}>
              <div className="glass-panel rounded-xl p-4 cursor-pointer hover:border-white/20 transition-all group h-full"
                data-testid={`card-quick-${card.title.toLowerCase().replace(/\s+/g, "-")}`}
                style={{
                  background: `linear-gradient(135deg, ${card.color}0.04) 0%, rgba(6,10,15,0.6) 100%)`,
                  borderLeft: `3px solid ${card.color}0.35)`,
                }}>
                <div className="flex items-center gap-2 mb-2">
                  <card.icon className="w-4 h-4" style={{ color: `${card.color}0.65)` }} />
                  <span className="text-sm font-medium" style={{ color: "rgba(229,233,240,0.80)" }}>{card.title}</span>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: "rgba(229,233,240,0.40)" }}>
                  {card.description}
                </p>
              </div>
            </Link>
          ))}
        </div>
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
              <div>
                <span className="text-sm font-medium" style={{ color: hasBans ? "rgba(255,255,255,0.70)" : "rgba(255,255,255,0.35)" }}>
                  Blocked IP Addresses
                </span>
                <span className="text-[10px] font-mono ml-2" style={{ color: "rgba(229,233,240,0.30)" }}>
                  IPs banned from using the system
                </span>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded ml-2" style={{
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
                  <p className="text-xs text-muted-foreground font-mono">No blocked IPs — all clear</p>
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
                          {ban.offenseCount} violation{ban.offenseCount !== 1 ? "s" : ""} · banned {formatDistanceToNow(new Date(ban.bannedAt), { addSuffix: true })}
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
                        <Trash2 className="w-3 h-3 mr-1" />Remove Ban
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
            <div>
              <span className="text-sm font-medium text-white/70">Active Sessions</span>
              <span className="text-[10px] font-mono ml-2" style={{ color: "rgba(229,233,240,0.30)" }}>Sessions running right now</span>
            </div>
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
                            Step {phaseProgress}/{totalPhases}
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
            <div>
              <span className="text-sm font-medium text-white/70">Recent Activity</span>
              <span className="text-[10px] font-mono ml-2" style={{ color: "rgba(229,233,240,0.30)" }}>Latest events across the system</span>
            </div>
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
                          {log.sessionId ? `Session ${log.sessionId.toString().padStart(4, "0")}` : "SYSTEM"}
                          {log.phaseExecutionId ? ` · Step ${log.phaseExecutionId}` : ""}
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              })}
              {(!logs || logs.length === 0) && (
                <div className="flex flex-col items-center justify-center h-32 text-center">
                  <p className="text-xs text-muted-foreground font-mono">No activity recorded yet</p>
                </div>
              )}
            </div>
            <div className="mt-3 text-center">
              <Link href="/audit-logs">
                <Button variant="ghost" size="sm" className="text-[10px] font-mono" style={{ color: "rgba(0,229,255,0.50)" }}>
                  VIEW ALL ACTIVITY
                </Button>
              </Link>
            </div>
          </div>}
        </div>
      </div>
    </div>
  );
}
