import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth";
import {
  Loader2, BarChart3, ChevronRight,
  TrendingUp, TrendingDown, Minus, Zap, Clock, Activity, Layers
} from "lucide-react";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { CATEGORY_RING_COLORS } from "@/components/resonance/wheelConfig";

interface TierBreakdownEntry {
  tier: string;
  total: number;
  completed: number;
  failed: number;
}

interface HistorySession {
  id: number;
  topic: string;
  prompt: string;
  date: string;
  status?: string;
  completedCount?: number | null;
  routePhaseCount?: number | null;
  insightCount?: number | null;
  duration?: number | null;
  tierBreakdown?: TierBreakdownEntry[] | null;
}

type AnalyticsTab = "overview" | "tiers" | "insights";

const TIER_DESCRIPTIONS: Record<string, string> = {
  READING: "Raw input cataloguing, signal decomposition, sentiment vector mapping",
  ANALYSIS: "Recursive validation, hierarchy construction, output formation",
  STRUCTURE: "Bundle construction, marketing voice, SEO, suppression risk, variants",
  REVIEW: "Constraint boundaries, cross-platform mapping, integrity compilation",
  QUALITY: "Final integrity audit, decision binding, boundary localization, delivery",
  PSYCH: "Deep signal extraction, causal chain, pattern alignment, synthesis",
};

const TIER_COLOR_MAP: Record<string, string> = {
  READING: "#00e5ff",
  ANALYSIS: "#36d7b7",
  STRUCTURE: "#f59e0b",
  REVIEW: "#4dd0e1",
  QUALITY: "#e11d48",
  PSYCH: "#a855f7",
};

function ProgressBar({ value, color, height = 4 }: { value: number; color: string; height?: number }) {
  return (
    <div
      className="w-full rounded-full overflow-hidden"
      style={{ height, background: "rgba(255,255,255,0.06)" }}
    >
      <div
        className="h-full rounded-full transition-all duration-700"
        style={{
          width: `${Math.min(100, Math.max(0, value))}%`,
          background: color,
          boxShadow: `0 0 8px ${color}55`,
        }}
      />
    </div>
  );
}

function StatCard({
  label, value, sub, color = "#00e5ff", testId
}: {
  label: string; value: string | number; sub?: string; color?: string; testId: string
}) {
  return (
    <div
      className="rounded-xl p-4"
      style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.10)" }}
      data-testid={testId}
    >
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] mb-1.5" style={{ color: "rgba(255,255,255,0.35)" }}>
        {label}
      </div>
      <div className="font-orbitron text-2xl font-bold" style={{ color }}>
        {value}
      </div>
      {sub && (
        <div className="font-mono text-[10px] mt-1" style={{ color: "rgba(255,255,255,0.3)" }}>
          {sub}
        </div>
      )}
    </div>
  );
}

function computeConvergence(session: HistorySession): number | null {
  if (session.completedCount != null && session.routePhaseCount != null && session.routePhaseCount > 0) {
    return Math.round((session.completedCount / session.routePhaseCount) * 100);
  }
  if (session.status === "completed") return 100;
  return null;
}

function computeSynthesisQuality(session: HistorySession): number | null {
  const convergence = computeConvergence(session);
  if (convergence == null) return null;
  if (session.status === "completed") return Math.min(100, convergence);
  if (session.status === "hardlocked") return Math.round(convergence * 0.6);
  return Math.round(convergence * 0.8);
}

function DeltaIndicator({ delta, label }: { delta: number | null; label: string }) {
  if (delta == null) {
    return (
      <span className="flex items-center gap-1 font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.25)" }}>
        <Minus className="w-3 h-3" />
        no prior session
      </span>
    );
  }
  const isPositive = delta > 0;
  const isZero = delta === 0;
  const color = isZero ? "rgba(255,255,255,0.35)" : isPositive ? "#4ade80" : "rgba(239,68,68,0.8)";
  const Icon = isZero ? Minus : isPositive ? TrendingUp : TrendingDown;
  return (
    <span
      className="flex items-center gap-1 font-mono text-[10px]"
      style={{ color }}
      data-testid={`delta-${label}`}
    >
      <Icon className="w-3 h-3" />
      {isZero ? "same as last" : `${isPositive ? "+" : ""}${delta}% vs last session`}
    </span>
  );
}

function OverviewTab({ session, prevSession }: { session: HistorySession; prevSession: HistorySession | null }) {
  const convergence = computeConvergence(session);
  const synthesisQuality = computeSynthesisQuality(session);
  const prevConvergence = prevSession ? computeConvergence(prevSession) : null;
  const prevSynthesisQuality = prevSession ? computeSynthesisQuality(prevSession) : null;
  const convergenceDelta = convergence != null && prevConvergence != null ? convergence - prevConvergence : null;
  const synthDelta = synthesisQuality != null && prevSynthesisQuality != null ? synthesisQuality - prevSynthesisQuality : null;
  const status = session.status ?? "completed";

  return (
    <div className="space-y-5" data-testid="tab-panel-overview">
      <div className="grid grid-cols-2 gap-3">
        <div
          className="rounded-xl p-4"
          style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.10)" }}
          data-testid="stat-convergence"
        >
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] mb-1.5" style={{ color: "rgba(255,255,255,0.35)" }}>
            Convergence
          </div>
          <div className="font-orbitron text-2xl font-bold" style={{ color: "#00e5ff" }}>
            {convergence != null ? `${convergence}%` : "--"}
          </div>
          <div className="mt-1.5">
            <DeltaIndicator delta={convergenceDelta} label="convergence" />
          </div>
        </div>
        <div
          className="rounded-xl p-4"
          style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.10)" }}
          data-testid="stat-synthesis-quality"
        >
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] mb-1.5" style={{ color: "rgba(255,255,255,0.35)" }}>
            Synthesis Quality
          </div>
          <div className="font-orbitron text-2xl font-bold" style={{ color: "#36d7b7" }}>
            {synthesisQuality != null ? `${synthesisQuality}%` : "--"}
          </div>
          <div className="mt-1.5">
            <DeltaIndicator delta={synthDelta} label="synthesis" />
          </div>
        </div>
      </div>

      <div
        className="rounded-xl p-4"
        style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.10)" }}
        data-testid="panel-session-overview"
      >
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] mb-3" style={{ color: "rgba(0,229,255,0.5)" }}>
          Session Summary
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.55)" }}>Status</span>
            <span
              className="font-mono text-[11px] font-bold uppercase tracking-[0.1em]"
              style={{
                color: status === "completed"
                  ? "#00e5ff"
                  : status === "hardlocked" || status === "failed" || status === "error"
                    ? "rgba(239,68,68,0.85)"
                    : "rgba(251,191,36,0.85)"
              }}
            >
              {status === "completed" ? "Completed"
                : status === "hardlocked" ? "Interrupted"
                : status === "failed" ? "Failed"
                : status === "error" ? "Error"
                : status}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.55)" }}>Session ID</span>
            <span className="font-mono text-[11px]" style={{ color: "rgba(0,229,255,0.7)" }}>
              #{session.id.toString().padStart(6, "0")}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.55)" }}>Date</span>
            <span className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.55)" }}>
              {new Date(session.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
            </span>
          </div>
          {session.completedCount != null && session.routePhaseCount != null && (
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.55)" }}>Phases Completed</span>
              <span className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.55)" }}>
                {session.completedCount} / {session.routePhaseCount}
              </span>
            </div>
          )}
          {session.insightCount != null && (
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.55)" }}>Insights Generated</span>
              <span className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.55)" }}>
                {session.insightCount}
              </span>
            </div>
          )}
          {session.duration != null && (
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.55)" }}>Duration</span>
              <span className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.55)" }}>
                {session.duration < 60
                  ? `${session.duration}s`
                  : `${Math.floor(session.duration / 60)}m ${session.duration % 60}s`}
              </span>
            </div>
          )}
        </div>
      </div>

      {convergence != null && (
        <div
          className="rounded-xl p-4"
          style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.10)" }}
          data-testid="panel-convergence-gauge"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="font-mono text-[10px] uppercase tracking-[0.18em]" style={{ color: "rgba(0,229,255,0.5)" }}>
              Convergence Gauge
            </span>
            <span className="font-orbitron text-sm font-bold" style={{ color: "#00e5ff" }}>
              {convergence}%
            </span>
          </div>
          <ProgressBar value={convergence} color="#00e5ff" height={6} />
          <div className="flex justify-between mt-1.5">
            <span className="font-mono text-[9px]" style={{ color: "rgba(255,255,255,0.25)" }}>0%</span>
            <span className="font-mono text-[9px]" style={{ color: "rgba(255,255,255,0.25)" }}>100%</span>
          </div>
        </div>
      )}
    </div>
  );
}

function TiersTab({ session }: { session: HistorySession }) {
  const tierBreakdown = session.tierBreakdown;
  const hasTierData = tierBreakdown != null && tierBreakdown.length > 0;

  if (!hasTierData) {
    const convergence = session.completedCount != null && session.routePhaseCount != null && session.routePhaseCount > 0
      ? Math.round((session.completedCount / session.routePhaseCount) * 100)
      : null;
    return (
      <div className="space-y-3" data-testid="tab-panel-tiers">
        {["READING", "ANALYSIS", "STRUCTURE", "REVIEW", "QUALITY", "PSYCH"].map((cat, i) => {
          const color = CATEGORY_RING_COLORS[i % CATEGORY_RING_COLORS.length].color;
          return (
            <div
              key={cat}
              className="rounded-xl p-4"
              style={{ background: "rgba(0,229,255,0.015)", border: "1px solid rgba(0,229,255,0.08)" }}
              data-testid={`tier-row-${cat.toLowerCase()}`}
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}88` }} />
                  <span className="font-orbitron text-[11px] font-bold tracking-[0.14em] uppercase" style={{ color }}>
                    {cat}
                  </span>
                </div>
                <span className="font-mono text-sm font-bold" style={{ color: "rgba(255,255,255,0.25)" }}>
                  {convergence != null ? `${convergence}%` : "--"}
                </span>
              </div>
              {convergence != null && <ProgressBar value={convergence} color={color} />}
              <p className="font-mono text-[10px] mt-2 leading-relaxed" style={{ color: "rgba(229,233,240,0.35)" }}>
                {TIER_DESCRIPTIONS[cat] ?? ""}
              </p>
            </div>
          );
        })}
        <div
          className="rounded-xl p-3"
          style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}
          data-testid="tier-note"
        >
          <p className="font-mono text-[10px]" style={{ color: "rgba(229,233,240,0.35)" }}>
            Detailed per-tier phase data is available for recent sessions.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="tab-panel-tiers">
      {tierBreakdown.map((tier) => {
        const color = TIER_COLOR_MAP[tier.tier] ?? "#00e5ff";
        const pct = tier.total > 0 ? Math.round((tier.completed / tier.total) * 100) : 0;
        return (
          <div
            key={tier.tier}
            className="rounded-xl p-4"
            style={{ background: "rgba(0,229,255,0.015)", border: "1px solid rgba(0,229,255,0.08)" }}
            data-testid={`tier-row-${tier.tier.toLowerCase()}`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}88` }} />
                <span className="font-orbitron text-[11px] font-bold tracking-[0.14em] uppercase" style={{ color }}>
                  {tier.tier}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.3)" }}>
                  {tier.completed}/{tier.total} phases
                </span>
                <span className="font-mono text-sm font-bold" style={{ color }}>
                  {pct}%
                </span>
              </div>
            </div>
            <ProgressBar value={pct} color={color} />
            {tier.failed > 0 && (
              <div className="mt-1.5 flex items-center gap-1.5">
                <span className="font-mono text-[9px]" style={{ color: "rgba(239,68,68,0.65)" }}>
                  {tier.failed} phase{tier.failed !== 1 ? "s" : ""} failed
                </span>
              </div>
            )}
            <p className="font-mono text-[10px] mt-2 leading-relaxed" style={{ color: "rgba(229,233,240,0.35)" }}>
              {TIER_DESCRIPTIONS[tier.tier] ?? ""}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function InsightsTab({ session }: { session: HistorySession }) {
  const convergence = computeConvergence(session);
  const totalPhases = session.routePhaseCount ?? null;
  const completedPhases = session.completedCount ?? null;
  const insightCount = session.insightCount ?? null;
  const duration = session.duration ?? null;

  const insightDensity = insightCount != null && completedPhases != null && completedPhases > 0
    ? (insightCount / completedPhases).toFixed(1)
    : null;

  const avgProcessTime = duration != null && completedPhases != null && completedPhases > 0
    ? `${(duration / completedPhases).toFixed(1)}s`
    : null;

  const efficiency = convergence != null ? `${convergence}%` : null;

  const metrics = [
    { label: "Insight Density", value: insightDensity ?? "--", unit: "per phase", color: "#00e5ff", icon: TrendingUp, testId: "stat-insight-density" },
    { label: "Avg Process Time", value: avgProcessTime ?? "--", unit: "per phase", color: "#36d7b7", icon: Clock, testId: "stat-avg-process-time" },
    { label: "System Efficiency", value: efficiency ?? "--", unit: "convergence rate", color: "#f59e0b", icon: Zap, testId: "stat-system-efficiency" },
    { label: "Phases Completed", value: completedPhases != null ? `${completedPhases}` : "--", unit: totalPhases != null ? `of ${totalPhases} total` : "phases", color: "#a855f7", icon: Activity, testId: "stat-signal-threads" },
  ];

  return (
    <div className="space-y-4" data-testid="tab-panel-insights">
      <div className="grid grid-cols-2 gap-3">
        {metrics.map(m => {
          const Icon = m.icon;
          return (
            <div
              key={m.label}
              className="rounded-xl p-4"
              style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}
              data-testid={m.testId}
            >
              <div className="flex items-center gap-1.5 mb-2">
                <Icon className="w-3 h-3" style={{ color: m.color }} />
                <span className="font-mono text-[9px] uppercase tracking-[0.18em]" style={{ color: "rgba(255,255,255,0.35)" }}>
                  {m.label}
                </span>
              </div>
              <div className="font-orbitron text-xl font-bold" style={{ color: m.color }}>
                {m.value}
              </div>
              <div className="font-mono text-[9px] mt-0.5" style={{ color: "rgba(255,255,255,0.25)" }}>
                {m.unit}
              </div>
            </div>
          );
        })}
      </div>

      {insightCount != null && (
        <div
          className="rounded-xl p-4"
          style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.10)" }}
          data-testid="panel-insight-summary"
        >
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] mb-2" style={{ color: "rgba(0,229,255,0.5)" }}>
            Insight Output Summary
          </div>
          <p className="font-mono text-xs leading-relaxed" style={{ color: "rgba(229,233,240,0.55)" }}>
            This session generated <span style={{ color: "#00e5ff", fontWeight: "bold" }}>{insightCount}</span> insight{insightCount !== 1 ? "s" : ""} across{" "}
            {completedPhases != null ? (
              <span style={{ color: "#36d7b7", fontWeight: "bold" }}>{completedPhases}</span>
            ) : "the"} completed phase{completedPhases !== 1 ? "s" : ""}.
            {insightDensity && (
              <> Average density: <span style={{ color: "#f59e0b", fontWeight: "bold" }}>{insightDensity}</span> insights per phase.</>
            )}
          </p>
        </div>
      )}

      {insightCount == null && (
        <div
          className="rounded-xl p-4"
          style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}
          data-testid="panel-no-insight-data"
        >
          <p className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.35)" }}>
            Detailed insight metrics are available for sessions completed with full protocol execution.
          </p>
        </div>
      )}
    </div>
  );
}

export default function SessionAnalyticsPage() {
  const [, setLocation] = useLocation();
  const { isAuthenticated } = useAuth();
  const [activeTab, setActiveTab] = useState<AnalyticsTab>("overview");
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);

  const { data, isLoading } = useQuery<{ sessions: HistorySession[] }>({
    queryKey: ["/api/public/session-history"],
    staleTime: 30000,
  });

  const sessions = data?.sessions ?? [];
  const mostRecent = sessions[0] ?? null;
  const selectedSession = selectedSessionId
    ? sessions.find(s => s.id === selectedSessionId)
    : mostRecent;
  const selectedIndex = selectedSession ? sessions.indexOf(selectedSession) : -1;
  const prevSession = selectedIndex >= 0 && selectedIndex + 1 < sessions.length
    ? sessions[selectedIndex + 1]
    : null;

  const TABS: { key: AnalyticsTab; label: string; icon: typeof BarChart3 }[] = [
    { key: "overview", label: "OVERVIEW", icon: BarChart3 },
    { key: "tiers", label: "TIER BREAKDOWN", icon: Layers },
    { key: "insights", label: "INSIGHTS", icon: TrendingUp },
  ];

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ background: "#060910", color: "rgba(229,233,240,0.85)" }}
    >
      <div className="flex-1 max-w-3xl mx-auto w-full px-4 py-8 pb-24">
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-2">
            <div
              className="w-8 h-8 rounded-md flex items-center justify-center"
              style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)" }}
            >
              <BarChart3 className="w-4 h-4" style={{ color: "#00e5ff" }} />
            </div>
            <h1
              className="font-orbitron text-xl font-bold tracking-[0.14em] uppercase"
              style={{ color: "#00e5ff" }}
              data-testid="heading-session-analytics"
            >
              SESSION ANALYTICS
            </h1>
          </div>
          <p className="font-mono text-[11px] tracking-[0.12em] uppercase" style={{ color: "rgba(0,229,255,0.4)" }}>
            Per-session metrics · Convergence analysis
          </p>
        </div>

        {!isAuthenticated && (
          <div
            className="rounded-xl p-6 text-center"
            style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.12)" }}
            data-testid="banner-login-required-analytics"
          >
            <p className="font-mono text-sm" style={{ color: "rgba(229,233,240,0.55)" }}>
              Sign in to view session analytics.
            </p>
            <button
              onClick={() => setLocation("/login")}
              data-testid="button-login-analytics"
              className="mt-4 px-5 py-2 rounded font-mono text-[11px] tracking-[0.1em] uppercase"
              style={{ background: "rgba(0,229,255,0.08)", color: "#00e5ff", border: "1px solid rgba(0,229,255,0.25)" }}
            >
              Sign In
            </button>
          </div>
        )}

        {isAuthenticated && isLoading && (
          <div className="flex items-center justify-center py-16 gap-3" data-testid="loading-analytics">
            <Loader2 className="w-5 h-5 animate-spin" style={{ color: "rgba(0,229,255,0.6)" }} />
            <span className="font-mono text-sm" style={{ color: "rgba(229,233,240,0.45)" }}>Loading analytics…</span>
          </div>
        )}

        {isAuthenticated && !isLoading && sessions.length === 0 && (
          <div
            className="rounded-xl p-8 text-center"
            style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}
            data-testid="empty-analytics"
          >
            <BarChart3 className="w-8 h-8 mx-auto mb-3" style={{ color: "rgba(0,229,255,0.25)" }} />
            <p className="font-orbitron text-sm tracking-wider uppercase mb-1" style={{ color: "rgba(0,229,255,0.5)" }}>
              No Data Yet
            </p>
            <p className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.35)" }}>
              Complete an analysis session to see analytics.
            </p>
            <button
              onClick={() => setLocation("/?mode=analyze")}
              data-testid="button-start-analysis"
              className="mt-5 px-5 py-2 rounded font-mono text-[11px] tracking-[0.1em] uppercase"
              style={{ background: "rgba(0,229,255,0.08)", color: "#00e5ff", border: "1px solid rgba(0,229,255,0.22)" }}
            >
              Start Analyzing
            </button>
          </div>
        )}

        {isAuthenticated && !isLoading && selectedSession && (
          <>
            {sessions.length > 1 && (
              <div className="mb-5">
                <label
                  className="block font-mono text-[10px] uppercase tracking-[0.18em] mb-2"
                  style={{ color: "rgba(0,229,255,0.4)" }}
                >
                  Select Session
                </label>
                <select
                  data-testid="select-session"
                  value={selectedSession.id}
                  onChange={e => setSelectedSessionId(parseInt(e.target.value, 10))}
                  className="w-full rounded-lg px-3 py-2 font-mono text-xs"
                  style={{
                    background: "rgba(0,229,255,0.04)",
                    border: "1px solid rgba(0,229,255,0.18)",
                    color: "rgba(229,233,240,0.75)",
                    outline: "none",
                  }}
                >
                  {sessions.map(s => (
                    <option key={s.id} value={s.id}>
                      #{s.id.toString().padStart(6, "0")} — {new Date(s.date).toLocaleDateString()} — {(s.topic || "No topic").slice(0, 60)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div
              className="rounded-xl p-3 mb-5"
              style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.10)" }}
              data-testid="panel-selected-session-info"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className="font-mono text-[10px] px-2 py-0.5 rounded"
                  style={{ background: "rgba(0,229,255,0.06)", color: "rgba(0,229,255,0.6)", border: "1px solid rgba(0,229,255,0.12)" }}
                >
                  #{selectedSession.id.toString().padStart(6, "0")}
                </span>
                {selectedIndex === 0 && (
                  <span
                    className="font-mono text-[10px] px-2 py-0.5 rounded"
                    style={{ background: "rgba(74,222,128,0.06)", color: "rgba(74,222,128,0.7)", border: "1px solid rgba(74,222,128,0.18)" }}
                  >
                    MOST RECENT
                  </span>
                )}
                <span className="font-mono text-[11px] flex-1 min-w-0 truncate" style={{ color: "rgba(229,233,240,0.55)" }}>
                  {selectedSession.topic || "No topic recorded"}
                </span>
              </div>
            </div>

            <div className="flex gap-1 mb-5 p-1 rounded-lg" style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.08)" }}>
              {TABS.map(tab => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    data-testid={`tab-${tab.key}`}
                    onClick={() => setActiveTab(tab.key)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-md font-mono text-[10px] tracking-[0.1em] transition-all duration-200"
                    style={isActive ? {
                      background: "rgba(0,229,255,0.10)",
                      color: "#00e5ff",
                      border: "1px solid rgba(0,229,255,0.25)",
                    } : {
                      color: "rgba(255,255,255,0.35)",
                      border: "1px solid transparent",
                    }}
                  >
                    <Icon className="w-3 h-3 shrink-0" />
                    <span className="hidden sm:inline">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {activeTab === "overview" && <OverviewTab session={selectedSession} prevSession={prevSession} />}
            {activeTab === "tiers" && <TiersTab session={selectedSession} />}
            {activeTab === "insights" && <InsightsTab session={selectedSession} />}

            <div className="mt-6 flex items-center justify-end">
              <button
                data-testid="button-view-session-detail"
                onClick={() => setLocation(`/session/${selectedSession.id}/view`)}
                className="flex items-center gap-2 px-4 py-2 rounded-lg font-mono text-[11px] tracking-[0.1em] uppercase transition-all"
                style={{ background: "rgba(0,229,255,0.06)", color: "rgba(0,229,255,0.7)", border: "1px solid rgba(0,229,255,0.18)" }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.color = "#00e5ff"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.color = "rgba(0,229,255,0.7)"; }}
              >
                View Full Session
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        )}
      </div>

      <PatentNoticeFooter />
    </div>
  );
}
