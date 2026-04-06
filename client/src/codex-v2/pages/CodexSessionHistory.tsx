/**
 * CodexSessionHistory — v2 session history page.
 * Full functional parity with session-history.tsx, wrapped in CodexShell.
 * DO NOT mutate original session-history.tsx.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth";
import {
  Loader2, CheckCircle2, Lock, AlertTriangle, Clock, ChevronRight,
  History, XCircle, Search, Filter,
} from "lucide-react";
import { CodexShell, CodexPanel, CodexInput, CodexButton, CodexConeThumb, toHexSessionId } from "../design-system";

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
  outputStatus?: string | null;
  convergencePct?: number | null;
  completedCount?: number | null;
  routePhaseCount?: number | null;
  insightCount?: number | null;
  duration?: number | null;
  tierBreakdown?: TierBreakdownEntry[] | null;
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatTime(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}

function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "--";
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

type FilterState = "ALL" | "COMPLETED" | "INTERRUPTED" | "ERROR";

function StatusBadge({ status, outputStatus }: { status?: string; outputStatus?: string | null }) {
  if (status === "hardlocked") {
    return (
      <span
        data-testid="badge-status-hardlocked"
        className="flex items-center gap-1 px-2 py-0.5 rounded-sm font-mono text-[9px] font-bold uppercase tracking-[0.12em]"
        style={{ background: "rgba(251,191,36,0.08)", color: "rgba(251,191,36,0.85)", border: "1px solid rgba(251,191,36,0.22)" }}
      >
        <Lock className="w-2 h-2" />
        INTERRUPTED
      </span>
    );
  }
  if (status === "in_progress") {
    return (
      <span
        data-testid="badge-status-in-progress"
        className="flex items-center gap-1 px-2 py-0.5 rounded-sm font-mono text-[9px] font-bold uppercase tracking-[0.12em]"
        style={{ background: `${GOLD}0.08)`, color: `${GOLD}0.88)`, border: `1px solid ${GOLD}0.25)` }}
      >
        <Loader2 className="w-2 h-2 animate-spin" />
        IN PROGRESS
      </span>
    );
  }
  if (status === "completed" && (outputStatus === "withheld" || outputStatus === "missing" || outputStatus === "partial")) {
    return (
      <span
        data-testid="badge-status-partial"
        className="flex items-center gap-1 px-2 py-0.5 rounded-sm font-mono text-[9px] font-bold uppercase tracking-[0.12em]"
        style={{ background: "rgba(251,191,36,0.08)", color: "rgba(251,191,36,0.85)", border: "1px solid rgba(251,191,36,0.22)" }}
      >
        <AlertTriangle className="w-2 h-2" />
        PARTIAL
      </span>
    );
  }
  if (status === "error" || status === "failed") {
    return (
      <span
        data-testid={status === "failed" ? "badge-status-failed" : "badge-status-error"}
        className="flex items-center gap-1 px-2 py-0.5 rounded-sm font-mono text-[9px] font-bold uppercase tracking-[0.12em]"
        style={{ background: "rgba(239,68,68,0.08)", color: "rgba(239,68,68,0.82)", border: "1px solid rgba(239,68,68,0.22)" }}
      >
        <XCircle className="w-2 h-2" />
        ERROR
      </span>
    );
  }
  return (
    <span
      data-testid="badge-status-completed"
      className="flex items-center gap-1 px-2 py-0.5 rounded-sm font-mono text-[9px] font-bold uppercase tracking-[0.12em]"
      style={{ background: "rgba(34,197,94,0.08)", color: "rgba(34,197,94,0.82)", border: "1px solid rgba(34,197,94,0.22)" }}
    >
      <CheckCircle2 className="w-2 h-2" />
      COMPLETED
    </span>
  );
}

function SessionRow({ session, onClick }: { session: HistorySession; onClick: () => void }) {
  const convergence = session.convergencePct ?? (
    session.completedCount != null && session.routePhaseCount != null && session.routePhaseCount > 0
      ? Math.round((session.completedCount / session.routePhaseCount) * 100)
      : null
  );
  const tierBreakdown = session.tierBreakdown;
  const tiersComplete = tierBreakdown != null
    ? tierBreakdown.filter(t => t.total > 0 && t.completed === t.total).length
    : null;
  const tiersTotal = tierBreakdown != null
    ? tierBreakdown.filter(t => t.total > 0).length
    : null;

  const coneRunState = session.status === "completed" ? "completed"
    : session.status === "hardlocked" ? "hardlocked"
    : session.status === "in_progress" ? "running"
    : session.status === "error" || session.status === "failed" ? "error"
    : "completed";

  return (
    <button
      data-testid={`row-session-${session.id}`}
      onClick={onClick}
      className="w-full text-left group transition-all duration-200 rounded-sm relative overflow-hidden"
      style={{
        background: `${GOLD}0.015)`,
        border: `1px solid ${GOLD}0.10)`,
      }}
      onMouseEnter={e => {
        (e.currentTarget as HTMLElement).style.background = `${GOLD}0.04)`;
        (e.currentTarget as HTMLElement).style.borderColor = `${GOLD}0.28)`;
      }}
      onMouseLeave={e => {
        (e.currentTarget as HTMLElement).style.background = `${GOLD}0.015)`;
        (e.currentTarget as HTMLElement).style.borderColor = `${GOLD}0.10)`;
      }}
    >
      <div className="flex items-stretch">
        {/* Mini cone thumbnail */}
        <div
          className="flex items-center justify-center shrink-0 px-3"
          style={{
            borderRight: `1px solid ${GOLD}0.08)`,
            background: "radial-gradient(ellipse at 50% 50%, rgba(207,164,92,0.03) 0%, transparent 70%)",
            width: 72,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
            <CodexConeThumb runState={coneRunState} size={32} />
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 p-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap mb-1.5">
                <span
                  data-testid={`chip-session-id-${session.id}`}
                  className="font-mono text-[9px] tracking-[0.20em]"
                  style={{ color: `${GOLD}0.45)` }}
                >
                  {toHexSessionId(session.id)}
                </span>
                <StatusBadge status={session.status} outputStatus={session.outputStatus} />
              </div>

              <p
                data-testid={`text-session-topic-${session.id}`}
                className="font-mono text-[12px] leading-snug mb-2 line-clamp-1"
                style={{ color: "rgba(229,233,240,0.78)" }}
              >
                {session.topic || "No topic recorded"}
              </p>

              <div className="flex items-center gap-3 flex-wrap">
                <span className="flex items-center gap-1 font-mono text-[9px]" style={{ color: "rgba(255,255,255,0.30)" }}>
                  <Clock className="w-2.5 h-2.5" />
                  <span data-testid={`text-session-date-${session.id}`}>{formatDate(session.date)} · {formatTime(session.date)}</span>
                </span>
                {session.duration != null && (
                  <span className="font-mono text-[9px]" style={{ color: "rgba(255,255,255,0.30)" }}>
                    <span data-testid={`text-session-duration-${session.id}`}>{formatDuration(session.duration)}</span>
                  </span>
                )}
              </div>
            </div>

            {/* Right stats */}
            <div className="shrink-0 flex flex-col items-end gap-1.5 text-right">
              {convergence != null && (
                <div>
                  <div className="font-orbitron text-sm font-bold" style={{ color: `${GOLD}0.85)` }}>
                    <span data-testid={`text-session-convergence-${session.id}`}>{convergence}%</span>
                  </div>
                  <div className="font-mono text-[8px] uppercase tracking-wider" style={{ color: `${GOLD}0.35)` }}>convergence</div>
                </div>
              )}
              <div className="flex flex-col items-end gap-0.5">
                {session.insightCount != null && (
                  <span className="font-mono text-[9px]" style={{ color: "rgba(229,233,240,0.40)" }}>
                    <span data-testid={`text-session-insights-${session.id}`}>{session.insightCount} insights</span>
                  </span>
                )}
                {tiersComplete != null && tiersTotal != null && (
                  <span className="font-mono text-[9px]" style={{ color: "rgba(229,233,240,0.30)" }}>
                    <span data-testid={`text-session-tiers-${session.id}`}>{tiersComplete}/{tiersTotal} tiers</span>
                  </span>
                )}
              </div>
            </div>

            <ChevronRight
              className="w-3.5 h-3.5 shrink-0 mt-1 transition-transform group-hover:translate-x-0.5"
              style={{ color: `${GOLD}0.30)` }}
            />
          </div>
        </div>
      </div>
    </button>
  );
}

const FILTER_OPTIONS: { key: FilterState; label: string }[] = [
  { key: "ALL", label: "ALL" },
  { key: "COMPLETED", label: "COMPLETED" },
  { key: "INTERRUPTED", label: "INTERRUPTED" },
  { key: "ERROR", label: "ERROR" },
];

export default function CodexSessionHistory() {
  const [, setLocation] = useLocation();
  const { isAuthenticated } = useAuth();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterState>("ALL");

  const { data, isLoading } = useQuery<{ sessions: HistorySession[] }>({
    queryKey: ["/api/public/session-history"],
    staleTime: 30000,
  });

  const sessions = data?.sessions ?? [];

  const filteredSessions = sessions.filter(s => {
    const matchSearch = !search || (s.topic ?? "").toLowerCase().includes(search.toLowerCase()) || (s.prompt ?? "").toLowerCase().includes(search.toLowerCase());
    const matchFilter = filter === "ALL"
      || (filter === "COMPLETED" && s.status === "completed")
      || (filter === "INTERRUPTED" && s.status === "hardlocked")
      || (filter === "ERROR" && (s.status === "error" || s.status === "failed"));
    return matchSearch && matchFilter;
  });

  const handleSessionClick = (session: HistorySession) => {
    setLocation(`/session/${session.id}/view`);
  };

  return (
    <CodexShell topBarStatus="READY">
      <div className="p-5 space-y-4 max-w-4xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <History className="w-5 h-5 shrink-0" style={{ color: `${GOLD}0.55)` }} />
          <div>
            <h1 className="font-orbitron text-lg font-bold tracking-widest" style={{ color: `${GOLD}0.90)` }}>
              SESSION LOG
            </h1>
            <p className="font-mono text-[10px] tracking-wider uppercase mt-0.5" style={{ color: "rgba(255,255,255,0.30)" }}>
              Analysis history — all records permanent
            </p>
          </div>
        </div>

        {!isAuthenticated && (
          <CodexPanel className="p-8 text-center" data-testid="banner-login-required">
            <History className="w-8 h-8 mx-auto mb-3" style={{ color: `${GOLD}0.25)` }} />
            <p className="font-mono text-sm mb-4" style={{ color: "rgba(229,233,240,0.55)" }}>
              Sign in to view your session history.
            </p>
            <CodexButton
              variant="primary"
              onClick={() => setLocation("/login")}
              data-testid="button-login-to-view"
            >
              Sign In
            </CodexButton>
          </CodexPanel>
        )}

        {isAuthenticated && isLoading && (
          <div className="flex items-center justify-center py-16 gap-3" data-testid="loading-session-history">
            <Loader2 className="w-5 h-5 animate-spin" style={{ color: `${GOLD}0.60)` }} />
            <span className="font-mono text-sm" style={{ color: "rgba(229,233,240,0.40)" }}>Loading sessions…</span>
          </div>
        )}

        {isAuthenticated && !isLoading && (
          <>
            {/* ── Search + Filter Bar ── */}
            <div className="flex flex-col sm:flex-row gap-3 mb-4">
              <div className="flex-1">
                <CodexInput
                  placeholder="Search sessions..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  icon={<Search className="w-3.5 h-3.5" />}
                  data-testid="input-search-sessions"
                />
              </div>
              <div className="flex items-center gap-1">
                {FILTER_OPTIONS.map(opt => (
                  <button
                    key={opt.key}
                    data-testid={`filter-${opt.key.toLowerCase()}`}
                    onClick={() => setFilter(opt.key)}
                    className="font-mono text-[9px] tracking-[0.14em] uppercase px-2.5 py-1.5 rounded-sm transition-all duration-150"
                    style={{
                      background: filter === opt.key ? `${GOLD}0.12)` : "transparent",
                      border: `1px solid ${filter === opt.key ? `${GOLD}0.30)` : `${GOLD}0.10)`}`,
                      color: filter === opt.key ? `${GOLD}0.88)` : `${GOLD}0.38)`,
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {sessions.length === 0 ? (
              <CodexPanel className="p-8 text-center" data-testid="empty-session-history">
                <History className="w-8 h-8 mx-auto mb-3" style={{ color: `${GOLD}0.25)` }} />
                <p className="font-orbitron text-sm tracking-wider uppercase mb-1" style={{ color: `${GOLD}0.50)` }}>
                  No Sessions Yet
                </p>
                <p className="font-mono text-[11px] mb-5" style={{ color: "rgba(229,233,240,0.35)" }}>
                  Submit your first analysis to see history here.
                </p>
                <CodexButton
                  variant="primary"
                  onClick={() => setLocation("/?mode=analyze")}
                  data-testid="button-start-first-session"
                >
                  Start Analyzing
                </CodexButton>
              </CodexPanel>
            ) : (
              <div data-testid="list-session-history">
                {/* Count + filter info */}
                <div className="flex items-center justify-between mb-3">
                  <span className="font-mono text-[9px] uppercase tracking-[0.18em]" style={{ color: `${GOLD}0.38)` }}>
                    {filteredSessions.length} of {sessions.length} session{sessions.length !== 1 ? "s" : ""}
                  </span>
                  <div className="flex items-center gap-1">
                    <Filter className="w-3 h-3" style={{ color: `${GOLD}0.28)` }} />
                    <span className="font-mono text-[9px] uppercase tracking-wider" style={{ color: `${GOLD}0.28)` }}>FILTERS</span>
                  </div>
                </div>

                {filteredSessions.length === 0 ? (
                  <div
                    className="rounded-sm p-6 text-center"
                    style={{ background: `${GOLD}0.02)`, border: `1px solid ${GOLD}0.10)` }}
                  >
                    <p className="font-mono text-sm" style={{ color: "rgba(229,233,240,0.40)" }}>
                      No sessions match your filters.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredSessions.map(session => (
                      <SessionRow
                        key={session.id}
                        session={session}
                        onClick={() => handleSessionClick(session)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* ── Footer Quote ── */}
        <div className="mt-12 text-center space-y-1">
          <div className="w-12 h-12 mx-auto mb-3 rounded-sm flex items-center justify-center" style={{ background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.12)` }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
              <CodexConeThumb runState="completed" size={28} />
            </div>
          </div>
          <p className="font-mono text-[10px] italic" style={{ color: "rgba(229,233,240,0.28)" }}>
            "Every session is a step closer to truth."
          </p>
          <p className="font-orbitron text-[9px] tracking-[0.18em] uppercase" style={{ color: `${GOLD}0.30)` }}>
            RESONANCE remembers.
          </p>
        </div>
      </div>
    </CodexShell>
  );
}
