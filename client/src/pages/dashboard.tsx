import { useProtocols } from "@/hooks/use-protocols";
import { useSessions } from "@/hooks/use-sessions";
import { useLogs } from "@/hooks/use-logs";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Activity, ShieldAlert, CheckCircle2, List, Clock, Loader2, Ban, Trash2 } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { formatDistanceToNow } from "date-fns";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";

interface IpBan {
  id: number;
  ip: string;
  offenseCount: number;
  isPermanent: boolean;
  bannedAt: string;
  updatedAt: string;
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
  const unbanMutation = useMutation({
    mutationFn: async (ip: string) => {
      const res = await adminFetch(`/api/admin/bans/${encodeURIComponent(ip)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to unban");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/bans"] }),
  });

  if (isLoadingProtocols || isLoadingSessions || isLoadingLogs) {
    return (
      <div className="flex items-center justify-center h-full min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const activeSessions = sessions?.filter(s => s.status === "in_progress") || [];
  const lockedSessions = sessions?.filter(s => s.status === "hardlocked") || [];
  const completedSessions = sessions?.filter(s => s.status === "completed") || [];

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-white to-white/60 bg-clip-text text-transparent">System Overview</h1>
        <p className="text-muted-foreground mt-2">Monitor protocol enforcement and active execution sessions.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link href="/protocols">
          <Card className="glass-panel border-l-4 border-l-primary/50 cursor-pointer hover:border-primary/80 hover:bg-primary/5 transition-all">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">Total Protocols</CardTitle>
              <List className="w-4 h-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{protocols?.length || 0}</div>
              <p className="text-xs text-muted-foreground mt-1 font-mono">DEFINED_SCHEMAS</p>
            </CardContent>
          </Card>
        </Link>
        
        <Link href="/audit-logs?status=in_progress">
          <Card className="glass-panel border-l-4 border-l-blue-500/50 cursor-pointer hover:border-blue-500/80 hover:bg-blue-500/5 transition-all">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">Active Sessions</CardTitle>
              <Activity className="w-4 h-4 text-blue-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{activeSessions.length}</div>
              <p className="text-xs text-muted-foreground mt-1 font-mono">STATUS: IN_PROGRESS</p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/audit-logs?status=hardlocked">
          <Card className="glass-panel border-l-4 border-l-destructive/50 cursor-pointer hover:border-destructive/80 hover:bg-destructive/5 transition-all">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">Hardlocked</CardTitle>
              <ShieldAlert className="w-4 h-4 text-destructive" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{lockedSessions.length}</div>
              <p className="text-xs text-muted-foreground mt-1 font-mono">REQUIRES_ATTENTION</p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/audit-logs?status=completed">
          <Card className="glass-panel border-l-4 border-l-green-500/50 cursor-pointer hover:border-green-500/80 hover:bg-green-500/5 transition-all">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">Completed</CardTitle>
              <CheckCircle2 className="w-4 h-4 text-green-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{completedSessions.length}</div>
              <p className="text-xs text-muted-foreground mt-1 font-mono">SUCCESS_RATE</p>
            </CardContent>
          </Card>
        </Link>
      </div>

      {/* Banned IPs */}
      <Card className="glass-panel border-l-4 border-l-red-500/50" data-testid="table-banned-ips">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Ban className="w-5 h-5 text-red-400/70" />
            Banned IPs
          </CardTitle>
          <CardDescription>IP addresses with abuse offenses or permanent bans.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoadingBans ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
              <Loader2 className="w-4 h-4 animate-spin" />Loading...
            </div>
          ) : !bans || bans.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-24 text-center border border-dashed rounded-lg bg-black/20">
              <p className="text-sm text-muted-foreground">No banned IPs</p>
            </div>
          ) : (
            <div className="space-y-2">
              {bans.map(ban => (
                <div key={ban.id} className="flex items-center justify-between p-3 rounded-lg bg-black/20 border border-border/50 hover:border-red-500/20 transition-colors">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm text-white/70">{ban.ip}</span>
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
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <Card className="glass-panel flex flex-col">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-primary" />
              Active Sessions
            </CardTitle>
            <CardDescription>Sessions currently executing a protocol.</CardDescription>
          </CardHeader>
          <CardContent className="flex-1">
            {activeSessions.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 text-center border border-dashed rounded-lg bg-black/20">
                <p className="text-sm text-muted-foreground">No active sessions</p>
                <Link href="/sessions">
                  <Button variant="link" className="mt-2 text-primary">Start New Session</Button>
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                {activeSessions.slice(0, 5).map((session) => {
                  const protocol = protocols?.find(p => p.id === session.protocolId);
                  return (
                    <div key={session.id} className="flex items-center justify-between p-3 rounded-lg bg-black/20 border border-border/50 hover:border-primary/30 transition-colors">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm text-primary">SES-{session.id.toString().padStart(4, '0')}</span>
                          <StatusBadge status={session.status} />
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          {protocol?.name || 'Unknown Protocol'} • Phase {session.currentPhaseIndex}
                        </div>
                      </div>
                      <Link href={`/sessions/${session.id}`}>
                        <Button size="sm" variant="secondary" className="hover-elevate">View</Button>
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="glass-panel flex flex-col">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-accent" />
              Recent Audit Logs
            </CardTitle>
            <CardDescription>Latest actions recorded by the enforcement engine.</CardDescription>
          </CardHeader>
          <CardContent className="flex-1">
            <div className="space-y-4">
              {logs?.slice(0, 5).map((log) => (
                <div key={log.id} className="flex flex-col p-3 rounded-lg bg-black/20 border border-border/50 border-l-2 border-l-accent">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold capitalize">{log.action}</span>
                    <span className="text-xs text-muted-foreground font-mono">
                      {formatDistanceToNow(new Date(log.createdAt), { addSuffix: true })}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 font-mono truncate">
                    Session: {log.sessionId} {log.phaseExecutionId && `• Exec: ${log.phaseExecutionId}`}
                  </div>
                </div>
              ))}
              {(!logs || logs.length === 0) && (
                <div className="flex flex-col items-center justify-center h-40 text-center border border-dashed rounded-lg bg-black/20">
                  <p className="text-sm text-muted-foreground">No logs recorded yet</p>
                </div>
              )}
            </div>
            <div className="mt-4 text-center">
              <Link href="/audit-logs">
                <Button variant="ghost" size="sm" className="text-muted-foreground">View All Logs</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
