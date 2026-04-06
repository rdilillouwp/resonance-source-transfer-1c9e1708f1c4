/**
 * CodexSessionAnalytics — v2 session analytics page.
 * Full functional parity with session-analytics.tsx, wrapped in CodexShell.
 * DO NOT mutate original session-analytics.tsx.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth";
import {
  Loader2, BarChart3, ChevronRight,
  TrendingUp, TrendingDown, Minus, Zap, Clock, Activity, Layers, Cpu,
} from "lucide-react";
import { CATEGORY_RING_COLORS } from "@/components/resonance/wheelConfig";
import { CodexShell, CodexPanel, CodexConeThumb, toHexSessionId } from "../design-system";

const GOLD = "rgba(207,164,92,";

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

type AnalyticsTab = "overview" | "tiers" | "insights" | "metrics";

const TIER_DESCRIPTIONS: Record<string, string> = {
  READING: "Raw input cataloguing, signal decomposition, sentiment vector mapping",
  ANALYSIS: "Recursive validation, hierarchy construction, output formation",
  STRUCTURE: "Bundle construction, marketing voice, SEO, suppression risk, variants",
  REVIEW: "Constraint boundaries, cross-platform mapping, integrity compilation",
  QUALITY: "Final integrity audit, decision binding, boundary localization, delivery",
  PSYCH: "Deep signal extraction, causal chain, pattern alignment, synthesis",
};

const TIER_COLOR_MAP: Record<string, string> = {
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
        style={{ width: `${Math.min(100, Math.max(0, value))}%`, background: color, boxShadow: `0 0 8px ${color}55` }}
      />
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
    <span className="flex items-center gap-1 font-mono text-[10px]" style={{ color }} data-testid={`delta-${label}`}>
      <Icon className="w-3 h-3" />
      {isZero ? "same as last" : `${isPositive ? "+" : ""}${delta}% vs last session`}
    </span>
  );
}

function RingWidget({ value, color, label, sublabel }: { value: number | null; color: string; label: string; sublabel?: string }) {
  const r = 38;
  const circ = 2 * Math.PI * r;
  const pct = value ?? 0;
  const offset = circ * (1 - pct / 100);
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative" style={{ width: 96, height: 96 }}>
        <svg width="96" height="96" viewBox="0 0 96 96">
          <circle cx="48" cy="48" r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="6" />
          <circle
            cx="48" cy="48" r={r} fill="none"
            stroke={color}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={value != null ? offset : circ}
            style={{ transform: "rotate(-90deg)", transformOrigin: "48px 48px", transition: "stroke-dashoffset 0.8s ease", filter: `drop-shadow(0 0 6px ${color}55)` }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-orbitron text-lg font-bold leading-none" style={{ color }}>
            {value != null ? `${value}%` : "--"}
          </span>
        </div>
      </div>
      <div className="text-center">
        <div className="font-mono text-[9px] uppercase tracking-[0.18em]" style={{ color: "rgba(255,255,255,0.45)" }}>{label}</div>
        {sublabel && <div className="font-mono text-[8px] mt-0.5" style={{ color: "rgba(255,255,255,0.22)" }}>{sublabel}</div>}
      </div>
    </div>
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
      {/* Ring-based convergence + synthesis overview */}
      <CodexPanel className="p-5" data-testid="panel-rings-overview">
        <div className="font-mono text-[9px] uppercase tracking-[0.22em] mb-5" style={{ color: `${GOLD}0.38)` }}>EXECUTION OVERVIEW</div>
        <div className="flex items-center justify-around gap-2">
          {/* Convergence ring + delta */}
          <div className="flex flex-col items-center gap-2" data-testid="stat-convergence">
            <RingWidget value={convergence} color="rgba(207,164,92,0.85)" label="Convergence" />
            <DeltaIndicator delta={convergenceDelta} label="convergence" />
          </div>

          <div className="w-px self-stretch" style={{ background: `${GOLD}0.08)` }} />

          {/* Center: Cone visualization */}
          <div className="flex flex-col items-center gap-2">
            <div className="relative flex items-center justify-center rounded-sm"
              style={{ width: 80, height: 88, background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.12)` }}>
              <CodexConeThumb runState={status} size={64} />
            </div>
            <span className="font-mono text-[8px] uppercase tracking-[0.14em]"
              style={{ color: status === "completed" ? "rgba(54,215,183,0.55)" : status === "hardlocked" ? "rgba(220,38,38,0.55)" : `${GOLD}0.40)` }}>
              {status === "completed" ? "COMPLETE" : status === "hardlocked" ? "HARDLOCKED" : status.toUpperCase()}
            </span>
          </div>

          <div className="w-px self-stretch" style={{ background: `${GOLD}0.08)` }} />

          {/* Synthesis quality ring + delta */}
          <div className="flex flex-col items-center gap-2" data-testid="stat-synthesis-quality">
            <RingWidget value={synthesisQuality} color="rgba(54,215,183,0.85)" label="Synthesis Quality" />
            <DeltaIndicator delta={synthDelta} label="synthesis" />
          </div>
        </div>

        {/* Stats row */}
        <div className="mt-4 pt-4 flex items-center justify-around gap-2" style={{ borderTop: `1px solid ${GOLD}0.08)` }}>
          {session.insightCount != null && (
            <div className="text-center">
              <div className="font-orbitron text-xl font-bold" style={{ color: "rgba(168,85,247,0.85)" }}>{session.insightCount}</div>
              <div className="font-mono text-[8px] uppercase tracking-[0.14em] mt-0.5" style={{ color: "rgba(255,255,255,0.28)" }}>Insights</div>
            </div>
          )}
          {session.duration != null && (
            <div className="text-center">
              <div className="font-orbitron text-xl font-bold" style={{ color: `${GOLD}0.85)` }}>
                {String(Math.floor(session.duration / 60)).padStart(2, "0")}:{String(session.duration % 60).padStart(2, "0")}
              </div>
              <div className="font-mono text-[8px] uppercase tracking-[0.14em] mt-0.5" style={{ color: "rgba(255,255,255,0.28)" }}>Duration</div>
            </div>
          )}
          {session.completedCount != null && session.routePhaseCount != null && (
            <div className="text-center">
              <div className="font-orbitron text-xl font-bold" style={{ color: "rgba(54,215,183,0.85)" }}>
                {session.completedCount}/{session.routePhaseCount}
              </div>
              <div className="font-mono text-[8px] uppercase tracking-[0.14em] mt-0.5" style={{ color: "rgba(255,255,255,0.28)" }}>Tiers</div>
            </div>
          )}
          {session.insightCount == null && session.duration == null && session.completedCount == null && (
            <span className="font-mono text-[9px]" style={{ color: "rgba(255,255,255,0.20)" }}>No metrics recorded</span>
          )}
        </div>
      </CodexPanel>

      <CodexPanel className="p-4" data-testid="panel-session-overview">
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] mb-3" style={{ color: `${GOLD}0.50)` }}>Session Summary</div>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.50)" }}>Status</span>
            <span
              className="font-mono text-[11px] font-bold uppercase tracking-[0.1em]"
              style={{
                color: status === "completed"
                  ? "rgba(34,197,94,0.85)"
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
            <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.50)" }}>Session ID</span>
            <span className="font-mono text-[11px]" style={{ color: `${GOLD}0.65)` }}>#{session.id.toString().padStart(6, "0")}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.50)" }}>Date</span>
            <span className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.50)" }}>
              {new Date(session.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
            </span>
          </div>
          {session.completedCount != null && session.routePhaseCount != null && (
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.50)" }}>Phases Completed</span>
              <span className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.50)" }}>
                {session.completedCount} / {session.routePhaseCount}
              </span>
            </div>
          )}
          {session.insightCount != null && (
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.50)" }}>Insights Generated</span>
              <span className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.50)" }}>{session.insightCount}</span>
            </div>
          )}
          {session.duration != null && (
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs" style={{ color: "rgba(229,233,240,0.50)" }}>Duration</span>
              <span className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.50)" }}>
                {session.duration < 60
                  ? `${session.duration}s`
                  : `${Math.floor(session.duration / 60)}m ${session.duration % 60}s`}
              </span>
            </div>
          )}
        </div>
      </CodexPanel>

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
            <CodexPanel key={cat} className="p-4" data-testid={`tier-row-${cat.toLowerCase()}`}>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}88` }} />
                  <span className="font-orbitron text-[11px] font-bold tracking-[0.14em] uppercase" style={{ color }}>{cat}</span>
                </div>
                <span className="font-mono text-sm font-bold" style={{ color: "rgba(255,255,255,0.25)" }}>
                  {convergence != null ? `${convergence}%` : "--"}
                </span>
              </div>
              {convergence != null && <ProgressBar value={convergence} color={color} />}
              <p className="font-mono text-[10px] mt-2 leading-relaxed" style={{ color: "rgba(229,233,240,0.35)" }}>
                {TIER_DESCRIPTIONS[cat] ?? ""}
              </p>
            </CodexPanel>
          );
        })}
        <CodexPanel className="p-3" data-testid="tier-note">
          <p className="font-mono text-[10px]" style={{ color: "rgba(229,233,240,0.35)" }}>
            Detailed per-tier phase data is available for recent sessions.
          </p>
        </CodexPanel>
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="tab-panel-tiers">
      {tierBreakdown.map(tier => {
        const color = TIER_COLOR_MAP[tier.tier] ?? "rgba(207,164,92,0.80)";
        const pct = tier.total > 0 ? Math.round((tier.completed / tier.total) * 100) : 0;
        return (
          <CodexPanel key={tier.tier} className="p-4" data-testid={`tier-row-${tier.tier.toLowerCase()}`}>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}88` }} />
                <span className="font-orbitron text-[11px] font-bold tracking-[0.14em] uppercase" style={{ color }}>{tier.tier}</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.30)" }}>
                  {tier.completed}/{tier.total} phases
                </span>
                <span className="font-mono text-sm font-bold" style={{ color }}>{pct}%</span>
              </div>
            </div>
            <ProgressBar value={pct} color={color} />
            {tier.failed > 0 && (
              <div className="mt-1.5">
                <span className="font-mono text-[9px]" style={{ color: "rgba(239,68,68,0.65)" }}>
                  {tier.failed} phase{tier.failed !== 1 ? "s" : ""} failed
                </span>
              </div>
            )}
            <p className="font-mono text-[10px] mt-2 leading-relaxed" style={{ color: "rgba(229,233,240,0.35)" }}>
              {TIER_DESCRIPTIONS[tier.tier] ?? ""}
            </p>
          </CodexPanel>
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
    { label: "Insight Density", value: insightDensity ?? "--", unit: "per phase", color: `${GOLD}0.88)`, icon: TrendingUp, testId: "stat-insight-density" },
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
            <CodexPanel key={m.label} className="p-4" data-testid={m.testId}>
              <div className="flex items-center gap-1.5 mb-2">
                <Icon className="w-3 h-3" style={{ color: m.color }} />
                <span className="font-mono text-[9px] uppercase tracking-[0.18em]" style={{ color: "rgba(255,255,255,0.32)" }}>{m.label}</span>
              </div>
              <div className="font-orbitron text-xl font-bold" style={{ color: m.color }}>{m.value}</div>
              <div className="font-mono text-[9px] mt-0.5" style={{ color: "rgba(255,255,255,0.25)" }}>{m.unit}</div>
            </CodexPanel>
          );
        })}
      </div>

      {insightCount != null && (
        <CodexPanel className="p-4" data-testid="panel-insight-summary">
          <div className="font-mono text-[9px] uppercase tracking-[0.20em] mb-2" style={{ color: `${GOLD}0.50)` }}>Insight Output Summary</div>
          <p className="font-mono text-xs leading-relaxed" style={{ color: "rgba(229,233,240,0.55)" }}>
            This session generated <span style={{ color: `${GOLD}0.90)`, fontWeight: "bold" }}>{insightCount}</span> insight{insightCount !== 1 ? "s" : ""} across{" "}
            {completedPhases != null ? (
              <span style={{ color: "#36d7b7", fontWeight: "bold" }}>{completedPhases}</span>
            ) : "the"} completed phase{completedPhases !== 1 ? "s" : ""}.
            {insightDensity && (
              <> Average density: <span style={{ color: "#f59e0b", fontWeight: "bold" }}>{insightDensity}</span> insights per phase.</>
            )}
          </p>
        </CodexPanel>
      )}

      {insightCount == null && (
        <CodexPanel className="p-4" data-testid="panel-no-insight-data">
          <p className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.35)" }}>
            Detailed insight metrics are available for sessions completed with full protocol execution.
          </p>
        </CodexPanel>
      )}
    </div>
  );
}

function SystemMetricsTab({ session, allSessions }: { session: HistorySession; allSessions: HistorySession[] }) {
  const completedSessions = allSessions.filter(s => s.status === "completed" || s.status === "completed_with_errors");
  const hardlockedSessions = allSessions.filter(s => s.status === "hardlocked" || s.status === "hardlocked_reviewable");
  const failedSessions = allSessions.filter(s => s.status === "failed" || s.status === "error");

  const totalSessions = allSessions.length;
  const completionRate = totalSessions > 0 ? Math.round((completedSessions.length / totalSessions) * 100) : 0;
  const hardlockRate = totalSessions > 0 ? Math.round((hardlockedSessions.length / totalSessions) * 100) : 0;
  const failureRate = totalSessions > 0 ? Math.round((failedSessions.length / totalSessions) * 100) : 0;

  const avgConvergence = completedSessions.length > 0
    ? Math.round(completedSessions.reduce((acc, s) => {
        if (s.completedCount != null && s.routePhaseCount && s.routePhaseCount > 0) {
          return acc + (s.completedCount / s.routePhaseCount) * 100;
        }
        return acc + 100;
      }, 0) / completedSessions.length)
    : null;

  const avgDuration = allSessions.filter(s => s.duration != null).length > 0
    ? Math.round(allSessions.filter(s => s.duration != null).reduce((acc, s) => acc + (s.duration ?? 0), 0)
        / allSessions.filter(s => s.duration != null).length)
    : null;

  const totalInsights = allSessions.reduce((acc, s) => acc + (s.insightCount ?? 0), 0);
  const thisSessionConvergence = computeConvergence(session);

  const systemMetrics = [
    { label: "Total Sessions", value: `${totalSessions}`, color: `${GOLD}0.88)`, icon: Activity, testId: "sys-total-sessions" },
    { label: "Completion Rate", value: `${completionRate}%`, color: "#36d7b7", icon: TrendingUp, testId: "sys-completion-rate" },
    { label: "Hardlock Rate", value: `${hardlockRate}%`, color: hardlockRate > 20 ? "rgba(239,68,68,0.80)" : "#f59e0b", icon: Zap, testId: "sys-hardlock-rate" },
    { label: "Failure Rate", value: `${failureRate}%`, color: failureRate > 10 ? "rgba(239,68,68,0.80)" : "rgba(255,255,255,0.40)", icon: Activity, testId: "sys-failure-rate" },
    { label: "Avg Convergence", value: avgConvergence != null ? `${avgConvergence}%` : "—", color: `${GOLD}0.75)`, icon: BarChart3, testId: "sys-avg-convergence" },
    { label: "Avg Duration", value: avgDuration != null ? `${avgDuration < 60 ? `${avgDuration}s` : `${Math.floor(avgDuration / 60)}m`}` : "—", color: "#4dd0e1", icon: Clock, testId: "sys-avg-duration" },
    { label: "Total Insights", value: `${totalInsights}`, color: "#a855f7", icon: Layers, testId: "sys-total-insights" },
    { label: "This Session", value: thisSessionConvergence != null ? `${thisSessionConvergence}%` : "—", color: `${GOLD}0.88)`, icon: Cpu, testId: "sys-this-session" },
  ];

  return (
    <div className="space-y-4" data-testid="tab-panel-metrics">
      <div className="grid grid-cols-2 gap-3">
        {systemMetrics.map(m => {
          const Icon = m.icon;
          return (
            <CodexPanel key={m.label} className="p-4" data-testid={m.testId}>
              <div className="flex items-center gap-1.5 mb-2">
                <Icon className="w-3 h-3" style={{ color: m.color }} />
                <span className="font-mono text-[9px] uppercase tracking-[0.18em]" style={{ color: "rgba(255,255,255,0.32)" }}>{m.label}</span>
              </div>
              <div className="font-orbitron text-xl font-bold" style={{ color: m.color }}>{m.value}</div>
            </CodexPanel>
          );
        })}
      </div>

      <CodexPanel className="p-4" data-testid="panel-session-distribution">
        <div className="font-mono text-[9px] uppercase tracking-[0.20em] mb-3" style={{ color: `${GOLD}0.50)` }}>Session Distribution</div>
        <div className="space-y-2.5">
          {[
            { label: "Completed", count: completedSessions.length, pct: completionRate, color: "#36d7b7" },
            { label: "Hardlocked", count: hardlockedSessions.length, pct: hardlockRate, color: "#f59e0b" },
            { label: "Failed", count: failedSessions.length, pct: failureRate, color: "rgba(239,68,68,0.75)" },
          ].map(item => (
            <div key={item.label}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-mono text-[10px]" style={{ color: "rgba(229,233,240,0.55)" }}>{item.label}</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[9px]" style={{ color: "rgba(255,255,255,0.28)" }}>{item.count}</span>
                  <span className="font-mono text-[10px] font-bold" style={{ color: item.color }}>{item.pct}%</span>
                </div>
              </div>
              <div className="w-full rounded-full overflow-hidden" style={{ height: 3, background: "rgba(255,255,255,0.06)" }}>
                <div className="h-full rounded-full transition-all duration-700" style={{ width: `${item.pct}%`, background: item.color }} />
              </div>
            </div>
          ))}
        </div>
      </CodexPanel>
    </div>
  );
}

export default function CodexSessionAnalytics() {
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
    { key: "metrics", label: "SYSTEM METRICS", icon: Cpu },
  ];

  return (
    <CodexShell topBarStatus="READY">
      <div className="p-5 space-y-4 max-w-4xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <BarChart3 className="w-5 h-5 shrink-0" style={{ color: `${GOLD}0.55)` }} />
          <div>
            <h1 className="font-orbitron text-lg font-bold tracking-widest" style={{ color: `${GOLD}0.90)` }}>
              ANALYTICS MATRIX
            </h1>
            <p className="font-mono text-[10px] tracking-wider uppercase mt-0.5" style={{ color: "rgba(255,255,255,0.30)" }}>
              Session performance intelligence · Convergence analysis
            </p>
          </div>
        </div>

        {/* Loading */}
        {isLoading && (
          <div className="flex items-center justify-center py-16 gap-3" data-testid="loading-analytics">
            <Loader2 className="w-5 h-5 animate-spin" style={{ color: `${GOLD}0.60)` }} />
            <span className="font-mono text-sm" style={{ color: "rgba(229,233,240,0.40)" }}>Loading analytics…</span>
          </div>
        )}

        {/* Not authenticated */}
        {!isLoading && !isAuthenticated && (
          <CodexPanel className="p-6 text-center" data-testid="banner-login-required-analytics">
            <p className="font-mono text-sm mb-4" style={{ color: "rgba(229,233,240,0.55)" }}>
              Sign in to view session analytics.
            </p>
            <button
              onClick={() => setLocation("/login")}
              data-testid="button-login-analytics"
              className="px-5 py-2 rounded-sm font-mono text-[11px] tracking-[0.1em] uppercase transition-colors hover:opacity-80"
              style={{ background: `${GOLD}0.10)`, color: `${GOLD}0.85)`, border: `1px solid ${GOLD}0.30)` }}
            >
              Sign In
            </button>
          </CodexPanel>
        )}

        {/* Empty */}
        {!isLoading && isAuthenticated && sessions.length === 0 && (
          <CodexPanel className="p-8 text-center" data-testid="empty-analytics">
            <BarChart3 className="w-8 h-8 mx-auto mb-3" style={{ color: `${GOLD}0.25)` }} />
            <p className="font-orbitron text-sm tracking-wider uppercase mb-1" style={{ color: `${GOLD}0.50)` }}>No Data Yet</p>
            <p className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.35)" }}>
              Complete an analysis session to see analytics.
            </p>
            <button
              onClick={() => setLocation("/?mode=analyze")}
              data-testid="button-start-analysis"
              className="mt-5 px-5 py-2 rounded-sm font-mono text-[11px] tracking-[0.1em] uppercase transition-colors hover:opacity-80"
              style={{ background: `${GOLD}0.10)`, color: `${GOLD}0.85)`, border: `1px solid ${GOLD}0.28)` }}
            >
              Start Analyzing
            </button>
          </CodexPanel>
        )}

        {/* Analytics content */}
        {!isLoading && isAuthenticated && selectedSession && (
          <>
            {/* Session selector */}
            {sessions.length > 1 && (
              <div className="mb-5">
                <label className="block font-mono text-[10px] uppercase tracking-[0.18em] mb-2" style={{ color: `${GOLD}0.45)` }}>
                  Select Session
                </label>
                <select
                  data-testid="select-session"
                  value={selectedSession.id}
                  onChange={e => setSelectedSessionId(parseInt(e.target.value, 10))}
                  className="w-full rounded-sm px-3 py-2 font-mono text-xs"
                  style={{
                    background: `${GOLD}0.04)`,
                    border: `1px solid ${GOLD}0.20)`,
                    color: "rgba(229,233,240,0.75)",
                    outline: "none",
                  }}
                >
                  {sessions.map(s => (
                    <option key={s.id} value={s.id}>
                      {toHexSessionId(s.id)} — {new Date(s.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })} — {(s.topic || "No topic").slice(0, 50)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Session chip */}
            <CodexPanel className="p-3 mb-5" data-testid="panel-selected-session-info">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className="font-mono text-[10px] px-2 py-0.5 rounded-sm"
                  style={{ background: `${GOLD}0.07)`, color: `${GOLD}0.65)`, border: `1px solid ${GOLD}0.15)` }}
                >
                  {toHexSessionId(selectedSession.id)}
                </span>
                {selectedSession.id === sessions[0]?.id && (
                  <span
                    className="font-mono text-[10px] px-2 py-0.5 rounded-sm"
                    style={{ background: "rgba(74,222,128,0.06)", color: "rgba(74,222,128,0.7)", border: "1px solid rgba(74,222,128,0.18)" }}
                  >
                    MOST RECENT
                  </span>
                )}
                <span className="font-mono text-[11px] flex-1 min-w-0 truncate" style={{ color: "rgba(229,233,240,0.55)" }}>
                  {selectedSession.topic || "No topic recorded"}
                </span>
              </div>
            </CodexPanel>

            {/* Tabs */}
            <div className="flex gap-1 mb-5 p-1 rounded-sm" style={{ background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.10)` }}>
              {TABS.map(tab => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    data-testid={`tab-${tab.key}`}
                    onClick={() => setActiveTab(tab.key)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-sm font-mono text-[10px] tracking-[0.1em] transition-all duration-200"
                    style={isActive ? {
                      background: `${GOLD}0.14)`,
                      color: `${GOLD}0.92)`,
                      border: `1px solid ${GOLD}0.30)`,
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
            {activeTab === "metrics" && <SystemMetricsTab session={selectedSession} allSessions={sessions} />}

            <div className="flex items-center justify-end mt-4">
              <button
                data-testid="button-view-session-detail"
                onClick={() => setLocation(`/session/${selectedSession.id}/view`)}
                className="flex items-center gap-2 px-4 py-2 rounded-sm font-mono text-[11px] tracking-[0.1em] uppercase transition-all hover:opacity-80"
                style={{ background: `${GOLD}0.08)`, color: `${GOLD}0.75)`, border: `1px solid ${GOLD}0.22)` }}
              >
                View Full Session
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        )}
      </div>
    </CodexShell>
  );
}
