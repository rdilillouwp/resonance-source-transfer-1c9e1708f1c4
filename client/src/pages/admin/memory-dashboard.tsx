import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Brain, Users, Activity, TrendingUp, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

interface MemoryStats {
  totalEntries: number;
  totalProfiles: number;
  avgImpactScore: number;
  topUsers: { inviteCodeId: number; entryCount: number }[];
}

interface UserMemoryView {
  inviteCodeId: number;
  code: string;
  label: string | null;
  profile: any;
  entries: { id: number; category: string; content: any; sourceSessionId: number | null; impactScore: number; active: boolean; createdAt: string }[];
}

export default function MemoryDashboard() {
  const [viewingUser, setViewingUser] = useState<number | null>(null);

  const statsQuery = useQuery<MemoryStats>({
    queryKey: ["/api/admin/memory/stats"],
  });

  const userQuery = useQuery<UserMemoryView>({
    queryKey: ["/api/admin/memory/user", viewingUser],
    queryFn: async () => {
      const res = await fetch(`/api/admin/memory/user/${viewingUser}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch user memory");
      return res.json();
    },
    enabled: viewingUser !== null,
  });

  const stats = statsQuery.data;

  return (
    <div className="space-y-6" data-testid="admin-memory-dashboard">
      <div className="flex items-center gap-3 mb-4">
        <Brain className="w-5 h-5 text-purple-400" />
        <h2 className="text-lg font-bold text-white/90">Memory Analytics</h2>
      </div>

      {statsQuery.isLoading ? (
        <div className="text-sm text-muted-foreground/60">Loading memory stats...</div>
      ) : stats ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: "Total Entries", value: stats.totalEntries, icon: Activity, color: "text-purple-400" },
              { label: "Memory Profiles", value: stats.totalProfiles, icon: Users, color: "text-cyan-400" },
              { label: "Avg Impact Score", value: `${(stats.avgImpactScore * 100).toFixed(1)}%`, icon: TrendingUp, color: "text-green-400" },
              { label: "Active Users", value: stats.topUsers.length, icon: Brain, color: "text-amber-400" },
            ].map(({ label, value, icon: Icon, color }) => (
              <div key={label} className="rounded-lg p-4 bg-white/[0.02] border border-white/[0.06]" data-testid={`stat-card-${label.toLowerCase().replace(/\s/g, "-")}`}>
                <div className="flex items-center gap-2 mb-2">
                  <Icon className={`w-4 h-4 ${color}`} />
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground/60">{label}</span>
                </div>
                <div className={`text-2xl font-bold ${color}`}>{value}</div>
              </div>
            ))}
          </div>

          {stats.topUsers.length > 0 && (
            <div className="rounded-lg border border-white/[0.06] overflow-hidden">
              <div className="px-4 py-3 bg-white/[0.02] border-b border-white/[0.06]">
                <span className="text-xs uppercase tracking-wider text-muted-foreground font-bold">Top Users by Memory Entries</span>
              </div>
              <div className="divide-y divide-white/[0.04]">
                {stats.topUsers.map((user) => (
                  <div key={user.inviteCodeId} className="flex items-center justify-between px-4 py-3 hover:bg-white/[0.02] transition-colors" data-testid={`top-user-${user.inviteCodeId}`}>
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-purple-500/10 flex items-center justify-center">
                        <Brain className="w-4 h-4 text-purple-400" />
                      </div>
                      <div>
                        <div className="text-sm font-mono text-foreground/70">Invite Code #{user.inviteCodeId}</div>
                        <div className="text-[10px] text-muted-foreground/60">{user.entryCount} entries</div>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setViewingUser(user.inviteCodeId)}
                      className="text-xs text-purple-400 hover:text-purple-300"
                      data-testid={`button-view-user-${user.inviteCodeId}`}
                    >
                      <Search className="w-3 h-3 mr-1" /> View
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="text-sm text-muted-foreground/60">No memory data available.</div>
      )}

      {viewingUser !== null && (
        <div className="rounded-lg border border-purple-500/20 bg-purple-500/[0.02] p-4 space-y-4" data-testid="admin-user-memory-view">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-purple-400" />
              <span className="text-sm font-bold text-purple-300">
                User Memory: {userQuery.data?.code || `#${viewingUser}`}
                {userQuery.data?.label && <span className="text-muted-foreground/60 ml-2">({userQuery.data.label})</span>}
              </span>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setViewingUser(null)} className="text-xs text-muted-foreground/60" data-testid="button-close-user-view">
              Close
            </Button>
          </div>

          {userQuery.isLoading ? (
            <div className="text-sm text-muted-foreground/60">Loading user memory...</div>
          ) : userQuery.data ? (
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {userQuery.data.entries.length === 0 ? (
                <div className="text-sm text-muted-foreground/60 text-center py-4">No memory entries for this user.</div>
              ) : (
                userQuery.data.entries.map((entry) => (
                  <div key={entry.id} className="flex items-start gap-3 rounded px-3 py-2 bg-white/[0.015] border border-white/[0.04]" data-testid={`admin-entry-${entry.id}`}>
                    <span className="text-[10px] uppercase tracking-wider shrink-0 mt-0.5 px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-400">
                      {entry.category.replace(/_/g, " ")}
                    </span>
                    <span className="flex-1 font-mono text-xs text-muted-foreground">
                      {typeof entry.content === "object"
                        ? JSON.stringify(entry.content).slice(0, 100)
                        : String(entry.content).slice(0, 100)}
                    </span>
                    <div className="text-right shrink-0">
                      <div className="text-[10px] text-purple-400/60">{(entry.impactScore * 100).toFixed(0)}%</div>
                      {entry.sourceSessionId && (
                        <div className="text-[10px] text-muted-foreground/40">S#{entry.sourceSessionId}</div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
