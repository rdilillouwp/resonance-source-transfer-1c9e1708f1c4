import { WolfPageHeader } from "@/components/wolf-page-header";
import { useProtocols } from "@/hooks/use-protocols";
import { useSessions } from "@/hooks/use-sessions";
import { useLogs } from "@/hooks/use-logs";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Activity, ShieldAlert, CheckCircle2, List, Loader2, Ban, Trash2, ChevronDown, ChevronUp, HeartPulse, Terminal, Clock, GitMerge, AlertTriangle, FileText, Shield, Inbox, TrendingUp, Brain, CreditCard, Search, MessageCircle, Settings, BookOpen, Key, BarChart3 } from "lucide-react";
import { SectionHelper } from "@/components/section-helper";
import { StatusBadge } from "@/components/status-badge";
import { formatDistanceToNow } from "date-fns";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { useState, useMemo } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { DetailPanel, DetailSection, DetailField } from "@/components/detail-panel";
import { EnrichedIpPanel } from "@/components/enriched-ip-panel";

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

const ACTION_LABELS: Record<string, string> = {
  phase_passed: "Phase completed successfully",
  session_completed: "Run finished",
  admin_login: "Admin signed in",
  session_started: "New run started",
  session_input: "User submitted input",
  telemetry_event: "System event recorded",
  admin_invite_created: "New invite created",
  admin_invite_deleted: "Invite removed",
  admin_pricing_updated: "Pricing updated",
  phase_failed: "Phase didn't pass",
  retry_scheduled: "Retrying a phase",
  hardlock_triggered: "Run was blocked",
  prompt_inspector_breach: "Input blocked",
  abuse_strike: "Abuse detected",
  ip_banned: "IP address banned",
};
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
  info: { dot: "rgba(207,164,92,0.70)", bg: "rgba(207,164,92,0.04)", border: "rgba(207,164,92,0.10)" },
  warn: { dot: "#eab308", bg: "rgba(234,179,8,0.06)", border: "rgba(234,179,8,0.15)" },
  error: { dot: "#ef4444", bg: "rgba(239,68,68,0.06)", border: "rgba(239,68,68,0.15)" },
};


function ProtocolPulse({ activeSessions, totalSessions }: { activeSessions: number; totalSessions: number }) {
  const r = 52;
  const circ = 2 * Math.PI * r;
  const loadPct = totalSessions > 0 ? Math.min(1, activeSessions / Math.max(totalSessions, 1)) : 0;
  const offset = circ * (1 - loadPct);
  return (
    <div className="relative flex items-center justify-center" style={{ width: 140, height: 140 }}>
      <svg width={140} height={140} viewBox="0 0 140 140" className="absolute inset-0">
        <circle cx="70" cy="70" r={r} fill="none" stroke="rgba(207,164,92,0.06)" strokeWidth="4" />
        <circle cx="70" cy="70" r={r} fill="none" stroke="rgba(207,164,92,0.35)" strokeWidth="4"
          strokeDasharray={circ} strokeDashoffset={offset}
          strokeLinecap="round" transform="rotate(-90 70 70)"
          className="transition-all duration-1000" />
        <circle cx="70" cy="70" r={r + 8} fill="none" stroke="rgba(207,164,92,0.04)" strokeWidth="1" strokeDasharray="4 8" />
        <circle cx="70" cy="70" r={r - 12} fill="none" stroke="rgba(207,164,92,0.08)" strokeWidth="1" />
      </svg>
      <div className="relative text-center select-none">
        <div className="font-orbitron text-2xl font-bold leading-none"
          style={{ color: activeSessions > 0 ? "rgba(207,164,92,0.95)" : "rgba(255,255,255,0.25)" }}>
          {activeSessions}
        </div>
        <div className="text-[10px] font-mono uppercase tracking-[0.22em] mt-1"
          style={{ color: "rgba(207,164,92,0.40)" }}>
          {activeSessions === 1 ? "ACTIVE" : "ACTIVE"}
        </div>
      </div>
      {activeSessions > 0 && (
        <div className="absolute inset-0 rounded-full animate-pulse" style={{
          boxShadow: "0 0 30px rgba(207,164,92,0.08), inset 0 0 20px rgba(207,164,92,0.03)",
          pointerEvents: "none",
        }} />
      )}
    </div>
  );
}

function RuntimeTicker({ sessions }: { sessions: { id: number; status: string; createdAt: string | Date; currentPhaseIndex?: number; outputStatus?: string | null }[] }) {
  const recentEvents = useMemo(() => {
    if (!sessions?.length) return [];
    const sorted = [...sessions]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 6);
    return sorted.map(s => {
      const outputSt = s.outputStatus;
      const label = s.status === "in_progress" ? "RUNNING" : s.status === "completed" && outputSt === "withheld" ? "WITHHELD" : s.status === "completed" && outputSt === "missing" ? "INCOMPLETE" : s.status === "completed" && outputSt === "partial" ? "PARTIAL" : s.status === "completed" ? "DONE" : s.status === "hardlocked" ? "BLOCKED" : s.status.toUpperCase();
      const color = s.status === "in_progress" ? "rgba(59,130,246,0.70)" : s.status === "completed" && (outputSt === "withheld" || outputSt === "missing" || outputSt === "partial") ? "rgba(251,191,36,0.70)" : s.status === "completed" ? "rgba(34,197,94,0.60)" : s.status === "hardlocked" ? "rgba(239,68,68,0.60)" : "rgba(255,255,255,0.30)";
      return { id: s.id, label, color, time: formatDistanceToNow(new Date(s.createdAt), { addSuffix: true }), phase: s.currentPhaseIndex ?? 0 };
    });
  }, [sessions]);

  if (recentEvents.length === 0) return null;

  return (
    <div className="flex items-center gap-3 overflow-x-auto pb-1 scrollbar-hide">
      {recentEvents.map((e) => (
        <Link key={e.id} href={`/sessions/${e.id}`}>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg shrink-0 cursor-pointer transition-all hover:scale-105"
            style={{ background: "rgba(0,0,0,0.30)", border: "1px solid rgba(207,164,92,0.08)" }}>
            <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: e.color }} />
            <span className="text-[10px] font-mono tracking-wide" style={{ color: e.color }}>{e.label}</span>
            <span className="text-[10px] font-mono text-white/25">#{e.id}</span>
          </div>
        </Link>
      ))}
    </div>
  );
}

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
    queryKey: ["/api/admin/api-access-requests", "pending"],
    queryFn: () => adminFetch("/api/admin/api-access-requests?status=pending").then(r => r.json()),
    staleTime: 30000,
  });
  const { data: pendingAccessRequests } = useQuery<{ id: number; email: string; status: string; createdAt: string }[]>({
    queryKey: ["/api/admin/access-requests", "pending"],
    queryFn: () => adminFetch("/api/admin/access-requests?status=pending").then(r => r.json()),
    staleTime: 30000,
  });
  const { data: inviteCodes } = useQuery<{ id: number; code: string; label: string | null }[]>({
    queryKey: ["/api/admin/invites"],
    queryFn: () => adminFetch("/api/admin/invites").then(r => r.json()),
    staleTime: 60000,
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
  const [selectedBanIp, setSelectedBanIp] = useState<string | null>(null);
  const [selectedActiveSessionId, setSelectedActiveSessionId] = useState<number | null>(null);

  const activeSessions = useMemo(() => sessions?.filter(s => s.status === "in_progress") || [], [sessions]);
  const blockedSessions = useMemo(() => sessions?.filter(s => s.status === "hardlocked") || [], [sessions]);
  const completedSessions = useMemo(() => sessions?.filter(s => s.status === "completed" || s.status === "completed_with_errors") || [], [sessions]);

  const sessionSparkline = useMemo(() => {
    if (!sessions?.length) return [];
    const sorted = [...sessions].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const last = sorted.slice(-10);
    return last.map((_, i) => {
      const subset = sorted.slice(0, sorted.length - last.length + i + 1);
      return subset.filter(s => s.status === "in_progress").length;
    });
  }, [sessions]);
  const inviteCodeMap = useMemo(() => {
    const map = new Map<number, { code: string; label: string | null }>();
    inviteCodes?.forEach(ic => map.set(ic.id, { code: ic.code, label: ic.label }));
    return map;
  }, [inviteCodes]);

  const getLogIdentity = (log: { sessionId: number | null }) => {
    if (!log.sessionId) return null;
    const session = sessions?.find(s => s.id === log.sessionId);
    if (!session) return null;
    const invite = session.inviteCodeId ? inviteCodeMap.get(session.inviteCodeId) : null;
    const identity = invite ? (invite.label || invite.code) : null;
    return { ip: session.clientIp, identity };
  };

  const lastBlocked = useMemo(() => {
    if (!blockedSessions.length) return null;
    const sorted = [...blockedSessions].sort((a, b) =>
      new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
    );
    return sorted[0];
  }, [blockedSessions]);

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
  const completionRate = totalSessions > 0 ? Math.round((completedSessions.length / totalSessions) * 100) : 0;
  const hasBans = bans && bans.length > 0;

  const issueCount = (pendingApiRequests?.length ?? 0) + (pendingAccessRequests?.length ?? 0) + (blockedSessions.length > 0 ? 1 : 0) + (hasBans ? 1 : 0);
  const systemStatus: "green" | "yellow" | "red" =
    blockedSessions.length > 0 || (hasBans && bans!.length >= 3) ? "red" :
    issueCount > 0 ? "yellow" : "green";
  const statusMessage = systemStatus === "green"
    ? "Everything's running smoothly"
    : systemStatus === "yellow"
    ? `${issueCount} thing${issueCount !== 1 ? "s" : ""} need${issueCount === 1 ? "s" : ""} attention`
    : `${issueCount} issue${issueCount !== 1 ? "s" : ""}, action needed`;
  const statusColor = systemStatus === "green" ? "#22c55e" : systemStatus === "yellow" ? "#eab308" : "#ef4444";

  const avgProcessTimeMins = useMemo(() => {
    if (!sessions?.length) return null;
    const completed = sessions.filter(s => s.status === "completed" && s.updatedAt && s.createdAt);
    if (!completed.length) return null;
    const totalMs = completed.reduce((sum, s) => {
      return sum + (new Date(s.updatedAt || s.createdAt).getTime() - new Date(s.createdAt).getTime());
    }, 0);
    return Math.round((totalMs / completed.length) / 60000 * 10) / 10;
  }, [sessions]);

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-orbitron text-lg tracking-[0.18em] uppercase" style={{ color: "rgba(207,164,92,0.92)" }}>
            DASHBOARD
          </h1>
          <p className="text-xs font-mono mt-0.5 tracking-widest" style={{ color: "rgba(229,233,240,0.35)" }}>
            EXECUTION OVERVIEW · REAL-TIME STATUS
          </p>
        </div>
        <div className="flex items-center gap-1" style={{ background: "rgba(207,164,92,0.05)", border: "1px solid rgba(207,164,92,0.12)", borderRadius: "4px", padding: "2px" }}>
          {(["Live", "Last 7 Days", "All Time"] as const).map((label) => (
            <span key={label} className="px-3 py-1 text-[10px] font-mono tracking-widest uppercase cursor-pointer transition-all"
              style={{ color: "rgba(207,164,92,0.50)", borderRadius: "2px" }}>
              {label}
            </span>
          ))}
        </div>
      </div>

      <div className="rounded-xl overflow-hidden" data-testid="panel-command-center"
        style={{
          background: "linear-gradient(135deg, rgba(207,164,92,0.03) 0%, rgba(6,10,15,0.95) 40%, rgba(207,164,92,0.02) 100%)",
          border: "1px solid rgba(207,164,92,0.10)",
        }}>
        <div className="p-6 flex flex-col md:flex-row items-center gap-6">
          <ProtocolPulse activeSessions={activeSessions.length} totalSessions={totalSessions} />
          <div className="flex-1 min-w-0 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{
                background: statusColor,
                boxShadow: `0 0 10px ${statusColor}80`,
              }} />
              <span className="text-sm font-medium text-white/80">{statusMessage}</span>
            </div>
            <div className="flex items-center gap-4 text-xs font-mono text-white/40">
              {activeSessions.length > 0 && <span>{activeSessions.length} running now</span>}
              <span>{completionRate}% completion rate ({completedSessions.length} of {totalSessions})</span>
              <span data-testid="text-system-total-sessions">{totalSessions.toLocaleString()} total system runs</span>
            </div>
            <RuntimeTicker sessions={sessions || []} />
          </div>
        </div>
      </div>

      <div className="rounded-xl p-4 flex items-center gap-4"
        data-testid="panel-system-health"
        style={{
          background: `linear-gradient(90deg, ${statusColor}08 0%, rgba(6,10,15,0.8) 50%, ${statusColor}08 100%)`,
          border: `1px solid ${statusColor}30`,
        }}>
        <div className="w-3 h-3 rounded-full shrink-0" style={{
          background: statusColor,
          boxShadow: `0 0 10px ${statusColor}80`,
        }} />
        <div className="flex-1">
          <span className="text-sm font-medium text-white/80">{statusMessage}</span>
          <div className="flex items-center gap-4 mt-1 text-xs font-mono text-white/40">
            {activeSessions.length > 0 && <span>{activeSessions.length} running now</span>}
            <span>{completionRate}% completion rate ({completedSessions.length} of {totalSessions})</span>
            {lastBlocked && (
              <span style={{ color: "rgba(239,68,68,0.60)" }}>
                Last blocked: {formatDistanceToNow(new Date(lastBlocked.updatedAt || lastBlocked.createdAt), { addSuffix: true })}
              </span>
            )}
          </div>
        </div>
      </div>

      {(() => {
        const apiCount = pendingApiRequests?.length ?? 0;
        const accessCount = pendingAccessRequests?.length ?? 0;
        const totalPending = apiCount + accessCount;
        const hasBlocked = blockedSessions.length > 0;
        if (totalPending === 0 && !hasBlocked && !hasBans) return null;
        return (
          <div className="rounded-xl overflow-hidden" data-testid="panel-needs-attention"
            style={{
              background: "linear-gradient(135deg, rgba(239,68,68,0.03) 0%, rgba(234,179,8,0.03) 50%, rgba(6,10,15,0.8) 100%)",
              border: "1px solid rgba(239,68,68,0.15)",
            }}>
            <div className="px-4 py-3 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(239,68,68,0.10)" }}>
              <AlertTriangle className="w-4 h-4" style={{ color: "rgba(239,68,68,0.65)" }} />
              <div className="flex flex-col">
                <span className="font-mono text-xs tracking-[0.14em] uppercase font-bold" style={{ color: "rgba(239,68,68,0.70)" }}>
                  ACTION ITEMS
                </span>
                <span className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>
                  Things that need your attention right now
                </span>
              </div>
              <span className="ml-auto text-xs font-mono px-2 py-0.5 rounded"
                style={{ background: "rgba(239,68,68,0.10)", color: "rgba(239,68,68,0.65)" }}>
                {totalPending + (hasBlocked ? 1 : 0) + (hasBans ? 1 : 0)} item{(totalPending + (hasBlocked ? 1 : 0) + (hasBans ? 1 : 0)) !== 1 ? "s" : ""}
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
                      <span className="text-sm font-medium text-white/70">{apiCount} organization{apiCount !== 1 ? "s" : ""} waiting for API access</span>
                      <p className="text-xs font-mono text-white/35 mt-0.5">Review and approve or reject their requests</p>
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
                      <span className="text-sm font-medium text-white/70">{accessCount} person{accessCount !== 1 ? "s" : ""} requesting platform access</span>
                      <p className="text-xs font-mono text-white/35 mt-0.5">Grant or deny their access to the system</p>
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 -rotate-90 text-white/20" />
                  </div>
                </Link>
              )}
              {hasBlocked && (
                <Link href={lastBlocked ? `/sessions/${lastBlocked.id}` : "/sessions#activity"}>
                  <div className="flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-all hover:bg-white/[0.03]"
                    data-testid="attention-blocked"
                    style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.12)" }}>
                    <ShieldAlert className="w-4 h-4 shrink-0" style={{ color: "rgba(239,68,68,0.60)" }} />
                    <div className="flex-1 min-w-0">
                      <span className="text-sm font-medium text-white/70">{blockedSessions.length} blocked run{blockedSessions.length !== 1 ? "s" : ""}</span>
                      <p className="text-xs font-mono text-white/35 mt-0.5">
                        {lastBlocked ? `Last blocked ${formatDistanceToNow(new Date(lastBlocked.updatedAt || lastBlocked.createdAt), { addSuffix: true })}` : "Review blocked runs"}
                      </p>
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 -rotate-90 text-white/20" />
                  </div>
                </Link>
              )}
              {hasBans && (
                <Link href="/settings#protection">
                  <div className="flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-all hover:bg-white/[0.03]"
                    data-testid="attention-bans"
                    style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.10)" }}>
                    <Ban className="w-4 h-4 shrink-0" style={{ color: "rgba(239,68,68,0.50)" }} />
                    <div className="flex-1 min-w-0">
                      <span className="text-sm font-medium text-white/60">{bans!.length} banned IP{bans!.length !== 1 ? "s" : ""}</span>
                      <p className="text-xs font-mono text-white/30 mt-0.5">These IPs are banned from using the system due to violations</p>
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 -rotate-90 text-white/20" />
                  </div>
                </Link>
              )}
            </div>
          </div>
        );
      })()}

      {patternSummary && (
        <Link href="/insights#patterns">
          <div className="rounded-xl p-3 flex flex-wrap items-center gap-x-6 gap-y-2 cursor-pointer hover:border-violet-500/30 transition-all"
            data-testid="panel-cross-run-summary"
            style={{
              background: "linear-gradient(90deg, rgba(139,92,246,0.04) 0%, rgba(6,10,15,0.8) 50%, rgba(139,92,246,0.04) 100%)",
              border: "1px solid rgba(139,92,246,0.12)",
            }}>
            <div className="flex items-center gap-2">
              <GitMerge className="w-4 h-4" style={{ color: "rgba(139,92,246,0.65)" }} />
              <span className="text-xs font-medium" style={{ color: "rgba(139,92,246,0.65)" }}>
                Patterns Across Users
              </span>
            </div>
            <span className="text-xs font-mono" style={{ color: "rgba(96,165,250,0.60)" }}>
              {patternSummary.candidates} potential
            </span>
            <span className="text-xs font-mono" style={{ color: "rgba(251,191,36,0.60)" }}>
              {patternSummary.recurring} recurring
            </span>
            <span className="text-xs font-mono" style={{ color: "rgba(52,211,153,0.60)" }}>
              {patternSummary.canonGrade} verified
            </span>
            {patternSummary.driftWarnings > 0 && (
              <span className="text-xs font-mono" style={{ color: "rgba(225,29,72,0.60)" }}>
                {patternSummary.driftWarnings} flagged
              </span>
            )}
          </div>
        </Link>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="grid-stat-cards">
        <Link href="/sessions">
          <div className="rounded-sm p-4 cursor-pointer transition-all group"
            data-testid="card-stat-sessions"
            style={{ background: "linear-gradient(135deg, rgba(207,164,92,0.06) 0%, rgba(6,10,15,0.80) 100%)", border: "1px solid rgba(207,164,92,0.18)", borderLeft: "3px solid rgba(207,164,92,0.50)" }}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-mono tracking-widest uppercase" style={{ color: "rgba(207,164,92,0.55)" }}>Sessions</span>
              <Activity className="w-3.5 h-3.5" style={{ color: "rgba(207,164,92,0.40)" }} />
            </div>
            <div className="font-orbitron text-2xl font-bold" style={{ color: "rgba(207,164,92,0.92)" }}>{totalSessions.toLocaleString()}</div>
            <div className="text-[10px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.35)" }}>
              {activeSessions.length > 0 ? `${activeSessions.length} running now` : "Total protocol runs"}
            </div>
          </div>
        </Link>

        <Link href="/sessions#activity">
          <div className="rounded-sm p-4 cursor-pointer transition-all group"
            data-testid="card-stat-completion-rate"
            style={{ background: "linear-gradient(135deg, rgba(34,197,94,0.05) 0%, rgba(6,10,15,0.80) 100%)", border: "1px solid rgba(34,197,94,0.15)", borderLeft: "3px solid rgba(34,197,94,0.40)" }}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-mono tracking-widest uppercase" style={{ color: "rgba(34,197,94,0.55)" }}>Completion Rate</span>
              <CheckCircle2 className="w-3.5 h-3.5" style={{ color: "rgba(34,197,94,0.45)" }} />
            </div>
            <div className="font-orbitron text-2xl font-bold" style={{ color: "rgba(34,197,94,0.88)" }}>{completionRate}%</div>
            <div className="text-[10px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.35)" }}>
              {completedSessions.length} of {totalSessions} sessions complete
            </div>
          </div>
        </Link>

        <div className="rounded-sm p-4"
          data-testid="card-stat-avg-process-time"
          style={{ background: "linear-gradient(135deg, rgba(59,130,246,0.05) 0%, rgba(6,10,15,0.80) 100%)", border: "1px solid rgba(59,130,246,0.14)", borderLeft: "3px solid rgba(59,130,246,0.38)" }}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-mono tracking-widest uppercase" style={{ color: "rgba(59,130,246,0.55)" }}>Avg. Process Time</span>
            <Clock className="w-3.5 h-3.5" style={{ color: "rgba(59,130,246,0.40)" }} />
          </div>
          <div className="font-orbitron text-2xl font-bold" style={{ color: "rgba(59,130,246,0.88)" }}>
            {avgProcessTimeMins !== null ? `${avgProcessTimeMins}m` : "—"}
          </div>
          <div className="text-[10px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.35)" }}>
            Per completed session
          </div>
        </div>

        <Link href="/insights">
          <div className="rounded-sm p-4 cursor-pointer transition-all group"
            data-testid="card-stat-insights-generated"
            style={{ background: "linear-gradient(135deg, rgba(139,92,246,0.05) 0%, rgba(6,10,15,0.80) 100%)", border: "1px solid rgba(139,92,246,0.14)", borderLeft: "3px solid rgba(139,92,246,0.38)" }}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-mono tracking-widest uppercase" style={{ color: "rgba(139,92,246,0.55)" }}>Insights Generated</span>
              <BarChart3 className="w-3.5 h-3.5" style={{ color: "rgba(139,92,246,0.40)" }} />
            </div>
            <div className="flex items-center gap-3">
              <div className="font-orbitron text-2xl font-bold" style={{ color: "rgba(139,92,246,0.88)" }}>{completedSessions.length}</div>
              <MiniSparkline values={sessionSparkline} color="rgba(139,92,246,0.6)" />
            </div>
            <div className="text-[10px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.35)" }}>
              {patternSummary?.canonGrade ?? 0} verified patterns
            </div>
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
              <div>
                <span className="text-sm font-medium" style={{ color: hasBans ? "rgba(255,255,255,0.70)" : "rgba(255,255,255,0.35)" }}>
                  Blocked IP Addresses
                </span>
                <span className="text-xs font-mono ml-2" style={{ color: "rgba(229,233,240,0.35)" }}>
                  IPs banned from using the system
                </span>
              </div>
              <span className="text-xs font-mono px-1.5 py-0.5 rounded ml-2" style={{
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
              <SectionHelper text="IP addresses that have been blocked from accessing the platform" />
              {isLoadingBans ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
                  <Loader2 className="w-4 h-4 animate-spin" />Loading...
                </div>
              ) : !hasBans ? (
                <div className="flex flex-col items-center justify-center h-16 text-center">
                  <p className="text-xs text-muted-foreground font-mono">No blocked IPs, all clear</p>
                </div>
              ) : (
                <div className="space-y-2 mt-2">
                  {bans!.map(ban => (
                    <div key={ban.id}
                      className="flex items-center justify-between p-3 rounded-lg border border-white/5 hover:border-red-500/20 transition-colors cursor-pointer"
                      style={{ background: "rgba(0,0,0,0.20)" }}
                      onClick={() => setSelectedBanIp(ban.ip)}
                      data-testid={`row-ban-${ban.ip}`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm text-white/70" data-testid={`link-ban-ip-${ban.ip}`}>{ban.ip}</span>
                          {ban.isPermanent && (
                            <span className="text-xs font-mono font-bold bg-red-950/40 border border-destructive/30 text-destructive px-1.5 py-0.5 rounded">PERMANENT</span>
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
                        onClick={(e) => { e.stopPropagation(); unbanMutation.mutate(ban.ip); }}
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

      <EnrichedIpPanel
        ip={selectedBanIp}
        onClose={() => setSelectedBanIp(null)}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-xl overflow-hidden" data-testid="panel-active-sessions">
          <button
            onClick={() => setSessionsExpanded(e => !e)}
            className="w-full p-4 flex items-center gap-2 text-left transition-colors hover:bg-white/[0.01]"
            data-testid="button-toggle-sessions"
            style={{ borderBottom: "1px solid rgba(207,164,92,0.08)" }}>
            <Terminal className="w-4 h-4" style={{ color: "rgba(59,130,246,0.65)" }} />
            <div>
              <span className="text-sm font-medium text-white/70">Active Runs</span>
              <span className="text-xs font-mono ml-2" style={{ color: "rgba(229,233,240,0.35)" }}>Runs happening right now</span>
            </div>
            {activeSessions.length > 0 && (
              <span className="text-xs font-mono px-2 py-0.5 rounded ml-auto"
                style={{ background: "rgba(59,130,246,0.10)", color: "rgba(59,130,246,0.70)" }}>
                {activeSessions.length} running
              </span>
            )}
            {sessionsExpanded ? <ChevronUp className="w-4 h-4 text-white/30" /> : <ChevronDown className="w-4 h-4 text-white/30" />}
          </button>
          {sessionsExpanded && <div className="p-4">
            <SectionHelper text="Sessions that are currently running right now" />
            {activeSessions.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-32 text-center">
                <div className="text-xs font-mono text-white/25 mb-2">No active runs right now</div>
                <Link href="/sessions">
                  <Button variant="link" className="text-xs" style={{ color: "rgba(207,164,92,0.60)" }}>View All Sessions</Button>
                </Link>
              </div>
            ) : (
              <div className="space-y-3 mt-2">
                {activeSessions.slice(0, 5).map((session) => {
                  const protocol = protocols?.find(p => p.id === session.protocolId);
                  const phaseProgress = session.currentPhaseIndex ?? 0;
                  const def = protocol?.definition as Record<string, unknown> | undefined;
                  const totalPhases = (Array.isArray(def?.phases) ? def.phases.length : 21);
                  const progressPct = Math.round((phaseProgress / totalPhases) * 100);
                  return (
                    <div key={session.id}
                      className="p-3 rounded-lg border border-white/5 hover:border-blue-500/20 transition-all cursor-pointer"
                      data-testid={`card-active-session-${session.id}`}
                      style={{ background: "rgba(0,0,0,0.20)" }}
                      onClick={() => setSelectedActiveSessionId(session.id)}>
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs" style={{ color: "rgba(207,164,92,0.75)" }}>
                            Run #{session.id}
                          </span>
                          <StatusBadge status={session.status} />
                        </div>
                        <span className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>
                          Step {phaseProgress}/{totalPhases}
                        </span>
                      </div>
                      <div className="text-xs text-white/40 font-mono mb-2">
                        {protocol?.name || 'Run rule'} · started {formatDistanceToNow(new Date(session.createdAt), { addSuffix: true })}
                      </div>
                      <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
                        <div className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${progressPct}%`,
                            background: "linear-gradient(90deg, rgba(59,130,246,0.60) 0%, rgba(207,164,92,0.60) 100%)",
                            boxShadow: "0 0 6px rgba(59,130,246,0.30)",
                          }} />
                      </div>
                    </div>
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
            style={{ borderBottom: "1px solid rgba(207,164,92,0.08)" }}>
            <Clock className="w-4 h-4" style={{ color: "rgba(207,164,92,0.55)" }} />
            <div>
              <span className="text-sm font-medium text-white/70">Recent Activity</span>
              <span className="text-xs font-mono ml-2" style={{ color: "rgba(229,233,240,0.35)" }}>Latest events across the system</span>
            </div>
            <span className="ml-auto" />
            {logsExpanded ? <ChevronUp className="w-4 h-4 text-white/30" /> : <ChevronDown className="w-4 h-4 text-white/30" />}
          </button>
          {logsExpanded && <div className="p-4">
            <SectionHelper text="The latest events across your system" />
            <div className="space-y-2 mt-2">
              {logs?.slice(0, 7).map((log) => {
                const severity = getSeverity(log.action);
                const colors = SEVERITY_COLORS[severity];
                const logHref = log.sessionId ? `/sessions/${log.sessionId}` : "/sessions#activity";
                const label = ACTION_LABELS[log.action] || log.action.replace(/_/g, " ");
                const logIdentity = getLogIdentity(log);
                return (
                  <Link key={log.id} href={logHref} className="block no-underline">
                    <div
                      className="flex items-start gap-3 p-2.5 rounded-lg transition-all cursor-pointer hover:brightness-125 hover:scale-[1.01]"
                      data-testid={`card-audit-log-${log.id}`}
                      style={{ background: colors.bg, border: `1px solid ${colors.border}` }}>
                      <div className="mt-1.5 w-2 h-2 rounded-full shrink-0" style={{ background: colors.dot }} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium truncate" style={{ color: "rgba(255,255,255,0.70)" }}>
                            {label}
                          </span>
                          <span className="text-xs text-white/30 font-mono shrink-0">
                            {formatDistanceToNow(new Date(log.createdAt), { addSuffix: true })}
                          </span>
                        </div>
                        <div className="text-xs text-white/35 font-mono truncate mt-0.5 flex items-center gap-1.5">
                          {logIdentity?.identity && (
                            <span className="text-[rgba(207,164,92,0.85)]/60" data-testid={`log-identity-${log.id}`}>{logIdentity.identity}</span>
                          )}
                          {logIdentity?.identity && logIdentity?.ip && <span className="text-white/15">·</span>}
                          {logIdentity?.ip && <span data-testid={`log-ip-${log.id}`}>{logIdentity.ip}</span>}
                          {!logIdentity && (log.sessionId ? `Run #${log.sessionId}` : "System")}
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
              <Link href="/sessions#activity">
                <Button variant="ghost" size="sm" className="text-xs font-mono" style={{ color: "rgba(207,164,92,0.50)" }}>
                  VIEW ALL ACTIVITY
                </Button>
              </Link>
            </div>
          </div>}
        </div>
      </div>

      {(() => {
        const session = selectedActiveSessionId ? sessions?.find(s => s.id === selectedActiveSessionId) : null;
        const protocol = session ? protocols?.find(p => p.id === session.protocolId) : null;
        const phaseProgress = session?.currentPhaseIndex ?? 0;
        const def = protocol?.definition as Record<string, unknown> | undefined;
        const totalPhases = Array.isArray(def?.phases) ? def.phases.length : 21;
        const progressPct = totalPhases > 0 ? Math.round((phaseProgress / totalPhases) * 100) : 0;
        return (
          <DetailPanel
            open={!!session}
            onClose={() => setSelectedActiveSessionId(null)}
            title={session ? `Run #${session.id}` : ""}
            subtitle={session?.clientIp ? `From ${session.clientIp}` : "Active run details"}
          >
            {session && (
              <>
                <DetailSection title="Run Info">
                  <DetailField label="Run ID" value={session.id} />
                  <DetailField label="Status" value={session.status === "in_progress" ? "Running" : session.status} />
                  <DetailField label="Run Rule" value={protocol?.name || "Unknown"} />
                  <DetailField label="Provider" value={session.provider?.toUpperCase()} />
                  <DetailField label="Progress" value={`${phaseProgress}/${totalPhases} phases (${progressPct}%)`} />
                  <DetailField label="Started" value={formatDistanceToNow(new Date(session.createdAt), { addSuffix: true })} />
                </DetailSection>
                <DetailSection title="Origin">
                  <DetailField label="IP Address" value={session.clientIp} />
                </DetailSection>
                <div className="pt-2 space-y-2">
                  <Link href={`/sessions/${session.id}`}>
                    <button className="w-full text-left text-xs font-mono px-3 py-2 rounded border border-white/10 text-white/50 hover:text-white/80 hover:border-white/20 transition-colors" data-testid="button-open-active-run">
                      Open full run view
                    </button>
                  </Link>
                  <Link href={`/sessions/${session.id}`}>
                    <button className="w-full text-left text-xs font-mono px-3 py-2 rounded border border-white/10 text-white/50 hover:text-white/80 hover:border-white/20 transition-colors" data-testid="button-view-active-run-activity">
                      View activity log
                    </button>
                  </Link>
                </div>
              </>
            )}
          </DetailPanel>
        );
      })()}
    </div>
  );
}
