/**
 * CodexSessionsHub — v2 admin sessions hub.
 * Standalone with CodexShell admin variant — routed outside AdminPanel.
 * DO NOT mutate original sessions-hub.tsx.
 */
import { useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Layers, Search, ChevronRight, Loader2, AlertCircle } from "lucide-react";
import { CodexShell, CodexPanel, CodexButton, CodexInput, CodexConeThumb, toHexSessionId } from "../../design-system";

const GOLD = "rgba(207,164,92,";

interface AdminSession {
  id: number;
  status: string;
  createdAt: string;
  completedAt?: string;
  completedCount?: number;
  routePhaseCount?: number;
  topic?: string;
  provider?: string;
  userCode?: string;
  integrityScore?: number;
  duration?: number;
  tierBreakdown?: { tier: string; total: number; completed: number }[] | null;
}

export default function CodexSessionsHub() {
  const [, setLocation] = useLocation();
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;

  const { data, isLoading, error } = useQuery<{ sessions: AdminSession[] }>({
    queryKey: ["/api/admin/sessions"],
    staleTime: 15000,
  });

  const sessions = data?.sessions ?? [];

  const filtered = sessions.filter(s => {
    const matchSearch = !search.trim() || (
      toHexSessionId(s.id).toLowerCase().includes(search.toLowerCase()) ||
      (s.topic || "").toLowerCase().includes(search.toLowerCase()) ||
      (s.userCode || "").toLowerCase().includes(search.toLowerCase())
    );
    const matchStatus = filterStatus === "all" || s.status === filterStatus;
    return matchSearch && matchStatus;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const STATUS_FILTERS = [
    { value: "all", label: "ALL" },
    { value: "in_progress", label: "RUNNING" },
    { value: "completed", label: "COMPLETE" },
    { value: "hardlocked", label: "HARDLOCK" },
    { value: "failed", label: "FAILED" },
  ];

  const getStatusStyle = (status: string) => {
    switch (status) {
      case "completed": return { color: "rgba(54,215,183,0.80)" };
      case "completed_with_errors": return { color: "rgba(245,158,11,0.75)" };
      case "hardlocked": case "hardlocked_reviewable": return { color: "rgba(220,38,38,0.80)" };
      case "failed": return { color: "rgba(220,38,38,0.70)" };
      case "in_progress": case "running": return { color: `${GOLD}0.85)` };
      default: return { color: "rgba(255,255,255,0.40)" };
    }
  };

  const fmtDate = (iso: string) => {
    try { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); }
    catch { return iso; }
  };

  const fmtDuration = (secs?: number) => {
    if (secs == null) return "—";
    if (secs < 60) return `${secs}s`;
    return `${Math.floor(secs / 60)}m ${secs % 60}s`;
  };

  const getConvergencePct = (s: AdminSession): string => {
    if (s.completedCount != null && s.routePhaseCount != null && s.routePhaseCount > 0) {
      return `${Math.round((s.completedCount / s.routePhaseCount) * 100)}%`;
    }
    if (s.status === "completed") return "100%";
    return "—";
  };

  const getTiersComplete = (s: AdminSession): string => {
    if (s.tierBreakdown && s.tierBreakdown.length > 0) {
      const complete = s.tierBreakdown.filter(t => t.total > 0 && t.completed === t.total).length;
      const total = s.tierBreakdown.filter(t => t.total > 0).length;
      return `${complete}/${total}`;
    }
    return "—";
  };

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
    <CodexShell topBarStatus="READY" isAdmin onLogout={handleLogout}>
      <div className="p-5 space-y-4 max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-3 mb-4">
          <Layers className="w-5 h-5 shrink-0" style={{ color: `${GOLD}0.55)` }} />
          <div>
            <h1 className="font-orbitron text-lg font-bold tracking-widest" style={{ color: `${GOLD}0.90)` }}>
              SESSIONS HUB
            </h1>
            <p className="font-mono text-[10px] tracking-wider uppercase mt-0.5" style={{ color: "rgba(255,255,255,0.30)" }}>
              Global session intelligence — all records
            </p>
          </div>
          <div className="ml-auto font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.28)" }}>
            {filtered.length} session{filtered.length !== 1 ? "s" : ""}
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="flex items-start gap-3 rounded-sm p-4" style={{ background: "rgba(220,38,38,0.06)", border: "1px solid rgba(220,38,38,0.20)" }}>
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div className="font-mono text-xs text-white/45">Could not load sessions. Verify admin permissions.</div>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[200px]">
            <CodexInput
              placeholder="Search sessions, topics, codes…"
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }}
              icon={<Search className="w-3.5 h-3.5" />}
              data-testid="input-session-search"
            />
          </div>
          <div className="flex gap-1 p-1 rounded-sm shrink-0" style={{ background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.10)` }}>
            {STATUS_FILTERS.map(f => (
              <button
                key={f.value}
                onClick={() => { setFilterStatus(f.value); setPage(1); }}
                data-testid={`filter-${f.value}`}
                className="px-2.5 py-1 rounded-sm font-mono text-[9px] tracking-[0.10em] transition-all duration-150"
                style={{
                  background: filterStatus === f.value ? `${GOLD}0.12)` : "transparent",
                  color: filterStatus === f.value ? `${GOLD}0.90)` : "rgba(255,255,255,0.35)",
                  border: filterStatus === f.value ? `1px solid ${GOLD}0.28)` : "1px solid transparent",
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Loading */}
        {isLoading && (
          <div className="flex items-center justify-center py-16 gap-3">
            <Loader2 className="w-5 h-5 animate-spin" style={{ color: `${GOLD}0.55)` }} />
            <span className="font-mono text-sm" style={{ color: "rgba(229,233,240,0.38)" }}>Loading sessions…</span>
          </div>
        )}

        {/* Empty */}
        {!isLoading && !error && filtered.length === 0 && (
          <CodexPanel className="p-8 text-center" data-testid="empty-sessions-hub">
            <Layers className="w-8 h-8 mx-auto mb-3" style={{ color: `${GOLD}0.25)` }} />
            <p className="font-orbitron text-sm tracking-wider uppercase mb-1" style={{ color: `${GOLD}0.50)` }}>No Sessions Found</p>
            <p className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.35)" }}>
              {search || filterStatus !== "all" ? "Adjust filters to see more results." : "No sessions have been recorded yet."}
            </p>
          </CodexPanel>
        )}

        {/* Table */}
        {!isLoading && !error && currentPage.length > 0 && (
          <CodexPanel data-testid="sessions-hub-table">
            {/* Column headers */}
            <div className="flex items-center px-4 py-2 gap-2"
              style={{ borderBottom: `1px solid ${GOLD}0.09)`, background: `${GOLD}0.03)` }}>
              <div className="w-5 shrink-0" />
              <div className="font-mono text-[8px] uppercase tracking-widest shrink-0 w-24" style={{ color: `${GOLD}0.35)` }}>Session ID</div>
              <div className="font-mono text-[8px] uppercase tracking-widest flex-1" style={{ color: `${GOLD}0.35)` }}>Topic</div>
              <div className="font-mono text-[8px] uppercase tracking-widest shrink-0 w-16 hidden sm:block" style={{ color: `${GOLD}0.35)` }}>Date</div>
              <div className="font-mono text-[8px] uppercase tracking-widest shrink-0 w-20 hidden md:block" style={{ color: `${GOLD}0.35)` }}>Status</div>
              <div className="font-mono text-[8px] uppercase tracking-widest shrink-0 w-16 hidden lg:block" style={{ color: `${GOLD}0.35)` }}>Conv.</div>
              <div className="font-mono text-[8px] uppercase tracking-widest shrink-0 w-14 hidden xl:block" style={{ color: `${GOLD}0.35)` }}>Tiers</div>
              <div className="font-mono text-[8px] uppercase tracking-widest shrink-0 w-14 hidden xl:block" style={{ color: `${GOLD}0.35)` }}>Dur.</div>
              <div className="w-4 shrink-0" />
            </div>

            {currentPage.map((session, idx) => {
              const { color } = getStatusStyle(session.status);
              const statusLabel = session.status === "in_progress" ? "RUNNING"
                : session.status === "completed" ? "COMPLETE"
                : session.status === "completed_with_errors" ? "COMPLETE*"
                : session.status.toUpperCase().replace(/_/g, " ");
              const coneState = session.status === "in_progress" ? "running"
                : session.status === "completed" ? "completed"
                : session.status === "hardlocked" ? "hardlocked"
                : session.status === "failed" ? "failed"
                : "completed";
              const convergence = getConvergencePct(session);
              const tiersComplete = getTiersComplete(session);
              const duration = fmtDuration(session.duration);
              return (
                <button
                  key={session.id}
                  data-testid={`admin-session-row-${session.id}`}
                  onClick={() => setLocation(`/admin/sessions/${session.id}`)}
                  className="w-full flex items-center px-4 py-3 gap-2 text-left transition-all duration-150"
                  style={{ borderBottom: idx < currentPage.length - 1 ? `1px solid ${GOLD}0.06)` : "none" }}
                  onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = `${GOLD}0.04)`; }}
                  onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = "transparent"; }}
                >
                  <div className="w-5 shrink-0 flex justify-center">
                    <CodexConeThumb runState={coneState} size={14} />
                  </div>
                  <div className="w-24 shrink-0">
                    <span className="font-mono text-[10px] tracking-[0.14em] font-bold" style={{ color: `${GOLD}0.70)` }}>
                      {toHexSessionId(session.id)}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="font-mono text-[11px] truncate block" style={{ color: "rgba(229,233,240,0.62)" }}>
                      {session.topic || <span style={{ color: "rgba(255,255,255,0.22)" }}>No topic</span>}
                    </span>
                  </div>
                  <div className="shrink-0 w-16 hidden sm:block">
                    <span className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.35)" }}>{fmtDate(session.createdAt)}</span>
                  </div>
                  <div className="shrink-0 w-20 hidden md:block">
                    <span className="font-mono text-[9px] font-bold" style={{ color }}>{statusLabel}</span>
                  </div>
                  <div className="shrink-0 w-16 hidden lg:block" data-testid={`cell-convergence-${session.id}`}>
                    <span className="font-mono text-[10px]" style={{ color: `${GOLD}0.65)` }}>{convergence}</span>
                  </div>
                  <div className="shrink-0 w-14 hidden xl:block" data-testid={`cell-tiers-${session.id}`}>
                    <span className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.38)" }}>{tiersComplete}</span>
                  </div>
                  <div className="shrink-0 w-14 hidden xl:block" data-testid={`cell-duration-${session.id}`}>
                    <span className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.38)" }}>{duration}</span>
                  </div>
                  <div className="w-4 shrink-0 flex justify-end">
                    <ChevronRight className="w-3.5 h-3.5" style={{ color: `${GOLD}0.25)` }} />
                  </div>
                </button>
              );
            })}

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3" style={{ borderTop: `1px solid ${GOLD}0.09)` }}>
                <span className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.28)" }}>
                  Page {page} of {totalPages} · {filtered.length} records
                </span>
                <div className="flex gap-2">
                  <CodexButton variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))} data-testid="button-prev-page">
                    ← Prev
                  </CodexButton>
                  <CodexButton variant="ghost" size="sm" disabled={page >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))} data-testid="button-next-page">
                    Next →
                  </CodexButton>
                </div>
              </div>
            )}
          </CodexPanel>
        )}
      </div>
    </CodexShell>
  );
}
