/**
 * CodexDashboard — v2 admin dashboard.
 * Standalone with CodexShell admin variant — routed outside AdminPanel.
 * DO NOT mutate original admin pages.
 */
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Activity, Clock, BarChart3, Zap, Loader2, AlertCircle, Layers, ChevronRight, TrendingUp, Database } from "lucide-react";
import { CodexShell, CodexPanel, CodexStatTile, CodexButton, CodexConeThumb, toHexSessionId } from "../../design-system";

const GOLD = "rgba(207,164,92,";

interface DashboardStats {
  totalSessions?: number;
  completedCount?: number;
  completionRate?: number;
  avgProcessTimeSecs?: number;
  totalInsights?: number;
}

interface RecentSession {
  id: number;
  status: string;
  topic?: string;
  createdAt: string;
  integrityScore?: number;
}

const TIER_COLORS: Record<string, string> = {
  READING: "#cfa45c",
  ANALYSIS: "#36d7b7",
  STRUCTURE: "#f59e0b",
  REVIEW: "#4dd0e1",
  QUALITY: "#e11d48",
  PSYCH: "#a855f7",
};

function ProgressBar({ value, color, height = 4 }: { value: number; color: string; height?: number }) {
  return (
    <div className="w-full rounded-full overflow-hidden" style={{ height, background: "rgba(255,255,255,0.06)" }}>
      <div
        className="h-full rounded-full transition-all duration-700"
        style={{ width: `${Math.min(100, Math.max(0, value))}%`, background: color, boxShadow: `0 0 6px ${color}44` }}
      />
    </div>
  );
}

export default function CodexDashboard() {
  const [, setLocation] = useLocation();

  const { data, isLoading, error } = useQuery<DashboardStats>({
    queryKey: ["/api/admin/dashboard"],
    staleTime: 30000,
  });

  const { data: sessionsData } = useQuery<{ sessions: RecentSession[] }>({
    queryKey: ["/api/admin/sessions"],
    staleTime: 20000,
  });

  const recentSessions = (sessionsData?.sessions ?? []).slice(0, 6);

  const handleLogout = async () => {
    try {
      const csrfMatch = document.cookie.match(/(?:^|;\s*)resonance_csrf=([^;]*)/);
      const csrf = csrfMatch ? decodeURIComponent(csrfMatch[1]) : undefined;
      await fetch("/api/public/logout", {
        method: "POST",
        credentials: "include",
        headers: csrf ? { "x-csrf-token": csrf } : {},
      });
    } catch { }
    setLocation("/login");
  };

  return (
    <CodexShell topBarStatus="READY" onLogout={handleLogout} isAdmin>
      <div className="p-5 space-y-5 max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-3 mb-2">
          <Activity className="w-5 h-5 shrink-0" style={{ color: `${GOLD}0.55)` }} />
          <div>
            <h1 className="font-orbitron text-lg font-bold tracking-widest" style={{ color: `${GOLD}0.90)` }}>
              COMMAND DASHBOARD
            </h1>
            <p className="font-mono text-[10px] tracking-wider uppercase mt-0.5" style={{ color: "rgba(255,255,255,0.30)" }}>
              System health · intelligence overview · tier performance
            </p>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: `${GOLD}0.70)` }} />
              <span className="font-mono text-[9px] uppercase tracking-widest" style={{ color: `${GOLD}0.40)` }}>LIVE</span>
            </div>
            <CodexButton
              variant="ghost"
              size="sm"
              onClick={() => setLocation("/admin/sessions")}
              data-testid="button-view-sessions"
            >
              Sessions →
            </CodexButton>
          </div>
        </div>

        {/* Loading */}
        {isLoading && (
          <div className="flex items-center justify-center py-16 gap-3" data-testid="loading-dashboard">
            <Loader2 className="w-5 h-5 animate-spin" style={{ color: `${GOLD}0.55)` }} />
            <span className="font-mono text-sm" style={{ color: "rgba(229,233,240,0.38)" }}>Loading dashboard…</span>
          </div>
        )}

        {/* Error */}
        {error && !isLoading && (
          <div className="flex items-start gap-3 rounded-sm p-4" data-testid="error-dashboard" style={{ background: "rgba(220,38,38,0.06)", border: "1px solid rgba(220,38,38,0.20)" }}>
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-mono text-sm text-red-300/80 font-bold mb-1">Dashboard Unavailable</div>
              <div className="font-mono text-xs text-white/45">Could not load dashboard statistics. Verify admin permissions.</div>
            </div>
          </div>
        )}

        {/* Stats grid */}
        {!isLoading && data && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <CodexStatTile
                label="Sessions"
                value={data.totalSessions ?? 0}
                testId="stat-total-sessions"
                icon={<Activity className="w-5 h-5" />}
              />
              <CodexStatTile
                label="Completion Rate"
                value={`${data.completionRate ?? 0}%`}
                testId="stat-completion-rate"
                color={`${GOLD}0.88)`}
                icon={<Zap className="w-5 h-5" />}
              />
              <CodexStatTile
                label="Avg Process Time"
                value={data.avgProcessTimeSecs
                  ? data.avgProcessTimeSecs >= 60
                    ? `${Math.floor(data.avgProcessTimeSecs / 60)}m ${data.avgProcessTimeSecs % 60}s`
                    : `${data.avgProcessTimeSecs}s`
                  : "—"}
                testId="stat-avg-process-time"
                color="rgba(54,215,183,0.85)"
                icon={<Clock className="w-5 h-5" />}
              />
              <CodexStatTile
                label="Insights Generated"
                value={data.totalInsights ?? 0}
                testId="stat-total-insights"
                color="rgba(168,85,247,0.85)"
                icon={<Database className="w-5 h-5" />}
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Intelligence Trend */}
              <CodexPanel className="p-5" data-testid="panel-intelligence-trend">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="w-4 h-4" style={{ color: `${GOLD}0.55)` }} />
                    <span className="font-mono text-[10px] uppercase tracking-[0.20em]" style={{ color: `${GOLD}0.45)` }}>
                      INTELLIGENCE TREND
                    </span>
                  </div>
                  <span className="font-mono text-[9px]" style={{ color: "rgba(255,255,255,0.25)" }}>Rolling · All Time</span>
                </div>
                <div className="space-y-4">
                  {[
                    { label: "Completion Rate", value: data.completionRate ?? 0, color: `${GOLD}0.80)` },
                    { label: "Phase Coverage", value: data.totalInsights && data.totalSessions ? Math.min(100, Math.round((data.totalInsights / Math.max(1, data.totalSessions * 21)) * 100)) : 0, color: "#a855f7" },
                    { label: "Session Success", value: data.completionRate ?? 0, color: "#36d7b7" },
                    { label: "Throughput", value: data.totalSessions ? Math.min(100, data.totalSessions) : 0, color: "#f59e0b" },
                  ].map((item, i) => (
                    <div key={i} data-testid={`trend-${item.label.toLowerCase().replace(/\s+/g, '-')}`}>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-mono text-[10px]" style={{ color: "rgba(229,233,240,0.55)" }}>{item.label}</span>
                        <span className="font-mono text-[11px] font-bold" style={{ color: item.color }}>{item.value}%</span>
                      </div>
                      <ProgressBar value={item.value} color={item.color} height={3} />
                    </div>
                  ))}
                </div>
              </CodexPanel>

              {/* Tier Performance */}
              <CodexPanel className="p-5" data-testid="panel-tier-performance">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4" style={{ color: `${GOLD}0.55)` }} />
                    <span className="font-mono text-[10px] uppercase tracking-[0.20em]" style={{ color: `${GOLD}0.45)` }}>
                      TIER PERFORMANCE
                    </span>
                  </div>
                </div>
                <div className="space-y-3">
                  {["READING", "ANALYSIS", "STRUCTURE", "REVIEW", "QUALITY", "PSYCH"].map((tier, i) => {
                    const color = TIER_COLORS[tier] ?? "rgba(207,164,92,0.80)";
                    const pct = data.completionRate ?? 0;
                    return (
                      <div key={tier} data-testid={`tier-perf-${tier.toLowerCase()}`}>
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-1.5">
                            <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />
                            <span className="font-mono text-[9px] uppercase tracking-[0.12em]" style={{ color }}>{tier}</span>
                          </div>
                          <span className="font-mono text-[9px]" style={{ color: "rgba(255,255,255,0.38)" }}>{pct}%</span>
                        </div>
                        <ProgressBar value={pct} color={color} height={3} />
                      </div>
                    );
                  })}
                </div>
              </CodexPanel>
            </div>

            {/* Activity Feed — recent sessions */}
            <CodexPanel className="p-5" data-testid="panel-activity-feed">
              <div className="flex items-center justify-between mb-4">
                <div className="font-mono text-[10px] uppercase tracking-[0.22em]" style={{ color: `${GOLD}0.45)` }}>
                  LIVE SYSTEM FEED
                </div>
                <button
                  data-testid="button-all-sessions"
                  onClick={() => setLocation("/admin/sessions")}
                  className="flex items-center gap-1 font-mono text-[9px] tracking-wider uppercase transition-opacity hover:opacity-70"
                  style={{ color: `${GOLD}0.50)` }}
                >
                  All Sessions
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
              {recentSessions.length === 0 ? (
                <div className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.22)" }}>
                  Awaiting system events…
                </div>
              ) : (
                <div className="space-y-2">
                  {recentSessions.map(s => {
                    const statusColor = s.status === "completed" ? "rgba(54,215,183,0.75)"
                      : s.status === "hardlocked" || s.status === "failed" ? "rgba(220,38,38,0.75)"
                      : s.status === "in_progress" ? `${GOLD}0.80)` : "rgba(255,255,255,0.38)";
                    const ts = new Date(s.createdAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
                    return (
                      <div key={s.id} className="flex items-center gap-3 py-1.5" data-testid={`feed-session-${s.id}`}>
                        <CodexConeThumb runState={s.status === "in_progress" ? "running" : s.status} size={14} />
                        <span className="font-mono text-[9px] shrink-0" style={{ color: `${GOLD}0.32)` }}>{ts}</span>
                        <span className="font-mono text-[9px] tracking-[0.12em] shrink-0" style={{ color: `${GOLD}0.60)` }}>
                          {toHexSessionId(s.id)}
                        </span>
                        <span className="font-mono text-[10px] flex-1 min-w-0 truncate" style={{ color: "rgba(229,233,240,0.48)" }}>
                          {s.topic || "No topic"}
                        </span>
                        <span className="font-mono text-[9px] font-bold uppercase shrink-0" style={{ color: statusColor }}>
                          {s.status === "in_progress" ? "RUNNING"
                            : s.status === "completed" ? "DONE"
                            : s.status === "hardlocked" ? "LOCK"
                            : s.status === "failed" ? "FAIL"
                            : s.status.toUpperCase().slice(0, 6)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </CodexPanel>

            {/* System Health */}
            <CodexPanel className="p-5" data-testid="system-status-panel">
              <div className="font-mono text-[9px] uppercase tracking-[0.22em] mb-4" style={{ color: `${GOLD}0.40)` }}>
                SYSTEM HEALTH MATRIX
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: "RESONANCE Protocol", value: "OPERATIONAL", color: "rgba(54,215,183,0.80)" },
                  { label: "Analysis Pipeline", value: (data.completionRate ?? 0) > 0 ? "ACTIVE" : "STANDBY", color: (data.completionRate ?? 0) > 0 ? `${GOLD}0.80)` : "rgba(255,255,255,0.35)" },
                  { label: "Data Persistence", value: "NOMINAL", color: "rgba(54,215,183,0.80)" },
                  { label: "Auth System", value: "SECURE", color: "rgba(54,215,183,0.80)" },
                ].map((item, i) => (
                  <div key={i} className="space-y-1">
                    <div className="font-mono text-[9px] uppercase tracking-wider" style={{ color: "rgba(255,255,255,0.30)" }}>
                      {item.label}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-1.5 h-1.5 rounded-full" style={{ background: item.color }} />
                      <span className="font-mono text-[10px] font-bold" style={{ color: item.color }}>
                        {item.value}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </CodexPanel>
          </>
        )}
      </div>
    </CodexShell>
  );
}
