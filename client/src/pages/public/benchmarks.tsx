import { useState, useEffect, type CSSProperties } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent,
  SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton,
  SidebarMenuItem, SidebarProvider, SidebarTrigger,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Loader2, Activity, Play, Star, BarChart3, KeyRound, History, LogOut, Terminal, HelpCircle,
  Trophy, Target, Shield, TrendingUp, Users, Zap,
} from "lucide-react";
import { PatentNoticeFooter, PatentNoticeSidebar } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";
import { NAV_ITEMS_DATA } from "@shared/constants";

const ICON_MAP: Record<string, typeof Activity> = {
  runtime: Activity,
  execution: Play,
  reviews: Star,
  benchmarks: BarChart3,
};

const NAV_ITEMS = NAV_ITEMS_DATA.map(item => ({
  ...item,
  icon: ICON_MAP[item.key] || Activity,
}));

const CATEGORY_ICONS: Record<string, typeof Activity> = {
  personal: Users,
  legal: Shield,
  creative: Zap,
  corporate: Target,
  social: TrendingUp,
};

const CATEGORY_LABELS: Record<string, string> = {
  personal: "Personal",
  legal: "Legal",
  creative: "Creative",
  corporate: "Corporate",
  social: "Social",
};

type BenchmarkStats = {
  empty: boolean;
  totalEvaluations?: number;
  overallWinRate?: number;
  wins?: number;
  ties?: number;
  categoryBreakdown?: Array<{
    category: string;
    total: number;
    wins: number;
    ties: number;
    winRate: number;
  }>;
  metrics?: {
    contradictions: { resonance: number; baseline: number };
    citations: { resonance: number; baseline: number };
    structuralCompleteness: { resonance: number; baseline: number };
  };
  humanEvalStats?: {
    total: number;
    wins: number;
    winRate: number;
  } | null;
};

function AnimatedBackground() {
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
      <div className="absolute inset-0 neural-grid" />
      <div className="absolute top-[-5%] left-[20%] w-[600px] h-[500px]" style={{ background: "radial-gradient(ellipse, rgba(0,229,255,0.04) 0%, transparent 70%)" }} />
      <div className="absolute bottom-[10%] right-[10%] w-[500px] h-[400px]" style={{ background: "radial-gradient(ellipse, rgba(0,229,255,0.03) 0%, transparent 70%)" }} />
    </div>
  );
}

function BenchmarksSidebar() {
  const [, setLocation] = useLocation();
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    fetch("/api/public/token-info", { credentials: "include" })
      .then(res => { if (res.ok) setIsAuthenticated(true); })
      .catch(() => {});
  }, []);

  const handleLogout = async () => {
    try {
      const csrfMatch = document.cookie.match(/(?:^|;\s*)resonance_csrf=([^;]*)/);
      const csrf = csrfMatch ? decodeURIComponent(csrfMatch[1]) : undefined;
      await fetch("/api/public/logout", { method: "POST", headers: csrf ? { "x-csrf-token": csrf } : {}, credentials: "include" });
    } catch {}
    try { localStorage.removeItem("resonance_original_code"); } catch {}
    setIsAuthenticated(false);
    window.location.href = "/login";
  };

  return (
    <Sidebar style={{ background: "#060910", borderRight: "1px solid rgba(0,229,255,0.10)" }}>
      <SidebarHeader style={{
        borderBottom: "1px solid rgba(0,229,255,0.15)",
        padding: 0,
        background: "linear-gradient(180deg, #0a1018 0%, #070c14 100%)",
      }}>
        <button
          onClick={() => setLocation("/")}
          className="w-full group transition-all duration-300"
          style={{ padding: "16px 16px 14px" }}
          data-testid="button-cog-home"
          title="Return to home"
        >
          <div className="flex items-center gap-3 w-full">
            <div className="shrink-0 w-8 h-8 rounded-md flex items-center justify-center"
              style={{
                background: "rgba(0,229,255,0.06)",
                border: "1px solid rgba(0,229,255,0.15)",
                boxShadow: "0 0 12px rgba(0,229,255,0.05)",
              }}>
              <svg width="16" height="16" viewBox="0 0 22 22" fill="none">
                <circle cx="11" cy="11" r="6" fill="rgba(7,10,16,0.90)" stroke="#00e5ff" strokeOpacity="0.4" strokeWidth="0.8" />
                {Array.from({ length: 8 }, (_, i) => {
                  const ba = (i / 8) * 2 * Math.PI;
                  const rh = 12 * (Math.PI / 180); const th = 8 * (Math.PI / 180);
                  const rR = 6; const tR = 9.5;
                  const p1x = 11 + rR * Math.cos(ba - rh), p1y = 11 + rR * Math.sin(ba - rh);
                  const p2x = 11 + tR * Math.cos(ba - th), p2y = 11 + tR * Math.sin(ba - th);
                  const p3x = 11 + tR * Math.cos(ba + th), p3y = 11 + tR * Math.sin(ba + th);
                  const p4x = 11 + rR * Math.cos(ba + rh), p4y = 11 + rR * Math.sin(ba + rh);
                  return <polygon key={i} points={`${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}`} fill="#00e5ff" fillOpacity="0.55" />;
                })}
                <circle cx="11" cy="11" r="2.5" fill="rgba(7,10,16,0.95)" stroke="#00e5ff" strokeOpacity="0.5" strokeWidth="0.7" />
              </svg>
            </div>
            <div className="flex flex-col min-w-0">
              <span data-testid="text-sidebar-branding" className="font-orbitron text-[13px] font-bold tracking-[0.14em] uppercase leading-tight" style={{ color: "#00e5ff" }}>
                RESONANCE
              </span>
              <span className="text-[10px] font-mono tracking-[0.15em] uppercase mt-0.5" style={{ color: "rgba(0,229,255,0.45)" }}>
                AI Content Analysis
              </span>
            </div>
          </div>
          <div data-testid="status-sidebar-online" className="flex items-center gap-1.5 mt-3 ml-0.5">
            <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "#00e5ff", boxShadow: "0 0 8px rgba(0,229,255,0.7)" }} />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em]" style={{ color: "rgba(0,229,255,0.6)" }}>ONLINE</span>
          </div>
        </button>
      </SidebarHeader>

      <SidebarContent style={{ paddingTop: "12px" }}>
        <div className="mx-4 mb-2">
          <span className="block text-[10px] font-mono font-medium tracking-[0.2em] uppercase" style={{ color: "rgba(0,229,255,0.4)" }}>
            NAVIGATION
          </span>
        </div>
        <SidebarGroup style={{ padding: "0 8px" }}>
          <SidebarGroupContent>
            <SidebarMenu>
              <TooltipProvider delayDuration={400}>
                {NAV_ITEMS.map((item) => {
                  const isActive = item.key === "benchmarks";
                  return (
                    <SidebarMenuItem key={item.key}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <SidebarMenuButton
                            isActive={isActive}
                            onClick={() => { setLocation(item.path); if (item.hash) window.location.hash = item.hash; }}
                            data-testid={`nav-${item.key}`}
                            className="font-mono text-[11px] tracking-wider transition-all duration-250 rounded-sm my-0.5"
                            style={isActive ? {
                              borderLeft: "2px solid #00e5ff",
                              background: "linear-gradient(90deg, rgba(0,229,255,0.10) 0%, rgba(0,229,255,0.02) 100%)",
                              color: "#00e5ff",
                              paddingLeft: "10px",
                            } : {
                              borderLeft: "2px solid transparent",
                              color: "rgba(229,233,240,0.55)",
                              paddingLeft: "10px",
                            }}
                          >
                            <item.icon className="w-3.5 h-3.5 shrink-0" style={isActive ? { color: "#00e5ff" } : { color: "rgba(0,229,255,0.45)" }} />
                            <span className="uppercase tracking-[0.1em] text-[11px] font-semibold">{item.label}</span>
                          </SidebarMenuButton>
                        </TooltipTrigger>
                        <TooltipContent side="right" className="font-mono text-[11px] border-cyan-500/10 bg-[#0a0f18] text-cyan-200/60">
                          {item.tip}
                        </TooltipContent>
                      </Tooltip>
                    </SidebarMenuItem>
                  );
                })}
              </TooltipProvider>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter style={{ borderTop: "1px solid rgba(0,229,255,0.10)", padding: "12px 14px 14px" }}>
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-mono font-medium uppercase tracking-[0.2em]" style={{ color: "rgba(0,229,255,0.4)" }}>Status</span>
            <div className="flex items-center gap-1.5">
              <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "#00e5ff", boxShadow: "0 0 6px rgba(0,229,255,0.7)" }} />
              <span className="text-[10px] font-mono font-semibold" style={{ color: "rgba(0,229,255,0.7)" }}>Ready</span>
            </div>
          </div>
          <div className="h-px" style={{ background: "rgba(0,229,255,0.08)" }} />
          <button
            data-testid="button-request-api-access"
            onClick={() => setLocation("/")}
            className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
            style={{ color: "rgba(0,229,255,0.55)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
          >
            <Terminal className="w-3 h-3" />
            <span>API Access</span>
          </button>
          <button
            data-testid="link-admin-access"
            onClick={() => setLocation("/admin")}
            className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
            style={{ color: "rgba(0,229,255,0.55)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
          >
            <KeyRound className="w-3 h-3" />
            <span>Admin Access</span>
          </button>
          {isAuthenticated && (
            <>
              <div className="h-px" style={{ background: "rgba(0,229,255,0.08)" }} />
              <button
                data-testid="link-my-profile"
                onClick={() => setLocation("/profile")}
                className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
                style={{ color: "rgba(0,229,255,0.55)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
              >
                <History className="w-3 h-3" />
                <span>Profile</span>
              </button>
              <button
                data-testid="button-logout"
                onClick={handleLogout}
                className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(220,80,80,0.05)]"
                style={{ color: "rgba(220,80,80,0.45)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(220,80,80,0.85)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(220,80,80,0.45)")}
              >
                <LogOut className="w-3 h-3" />
                <span>Logout</span>
              </button>
            </>
          )}
          <PatentNoticeSidebar />
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}

function MetricBar({ label, resonance, baseline, unit, higherIsBetter = true }: {
  label: string;
  resonance: number;
  baseline: number;
  unit?: string;
  higherIsBetter?: boolean;
}) {
  const maxVal = Math.max(resonance, baseline, 1);
  const resonanceWidth = (resonance / maxVal) * 100;
  const baselineWidth = (baseline / maxVal) * 100;
  const resonanceWins = higherIsBetter ? resonance >= baseline : resonance <= baseline;

  return (
    <div className="space-y-2" data-testid={`metric-bar-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-mono uppercase tracking-wider" style={{ color: "rgba(229,233,240,0.7)" }}>{label}</span>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center gap-3">
          <span className="text-[10px] font-mono w-20 shrink-0" style={{ color: resonanceWins ? "#00e5ff" : "rgba(229,233,240,0.5)" }}>RESONANCE</span>
          <div className="flex-1 h-5 rounded-sm overflow-hidden" style={{ background: "rgba(0,229,255,0.05)" }}>
            <div
              className="h-full rounded-sm transition-all duration-700 flex items-center justify-end px-2"
              style={{
                width: `${Math.max(resonanceWidth, 8)}%`,
                background: resonanceWins
                  ? "linear-gradient(90deg, rgba(0,229,255,0.15) 0%, rgba(0,229,255,0.35) 100%)"
                  : "linear-gradient(90deg, rgba(100,116,139,0.15) 0%, rgba(100,116,139,0.25) 100%)",
                border: resonanceWins ? "1px solid rgba(0,229,255,0.3)" : "1px solid rgba(100,116,139,0.2)",
              }}
            >
              <span className="text-[10px] font-mono font-bold" style={{ color: resonanceWins ? "#00e5ff" : "rgba(229,233,240,0.6)" }}>
                {resonance}{unit}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[10px] font-mono w-20 shrink-0" style={{ color: !resonanceWins ? "rgba(250,204,21,0.7)" : "rgba(229,233,240,0.4)" }}>BASELINE</span>
          <div className="flex-1 h-5 rounded-sm overflow-hidden" style={{ background: "rgba(250,204,21,0.03)" }}>
            <div
              className="h-full rounded-sm transition-all duration-700 flex items-center justify-end px-2"
              style={{
                width: `${Math.max(baselineWidth, 8)}%`,
                background: !resonanceWins
                  ? "linear-gradient(90deg, rgba(250,204,21,0.10) 0%, rgba(250,204,21,0.25) 100%)"
                  : "linear-gradient(90deg, rgba(100,116,139,0.10) 0%, rgba(100,116,139,0.20) 100%)",
                border: !resonanceWins ? "1px solid rgba(250,204,21,0.2)" : "1px solid rgba(100,116,139,0.15)",
              }}
            >
              <span className="text-[10px] font-mono font-bold" style={{ color: !resonanceWins ? "rgba(250,204,21,0.8)" : "rgba(229,233,240,0.5)" }}>
                {baseline}{unit}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[50vh] text-center px-6" data-testid="benchmarks-empty-state">
      <div className="w-16 h-16 rounded-xl flex items-center justify-center mb-6"
        style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.12)" }}>
        <BarChart3 className="w-8 h-8" style={{ color: "rgba(0,229,255,0.4)" }} />
      </div>
      <h2 className="font-orbitron text-lg font-bold tracking-wider uppercase mb-3" style={{ color: "rgba(0,229,255,0.7)" }}>
        Benchmarks Coming Soon
      </h2>
      <p className="text-sm font-mono max-w-md" style={{ color: "rgba(229,233,240,0.45)" }}>
        This page will show side-by-side quality comparisons between RESONANCE's multi-step analysis and a standard AI response — measuring accuracy, depth, and completeness across real content.
      </p>
    </div>
  );
}

function BenchmarksContent({ data }: { data: BenchmarkStats }) {
  if (data.empty) return <EmptyState />;

  const { totalEvaluations, overallWinRate, wins, ties, categoryBreakdown, metrics, humanEvalStats } = data;

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-12" data-testid="benchmarks-content">
      <div className="text-center space-y-4 pt-2">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full" style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.12)" }}>
          <Trophy className="w-3.5 h-3.5" style={{ color: "#00e5ff" }} />
          <span className="text-[10px] font-mono uppercase tracking-[0.2em]" style={{ color: "rgba(0,229,255,0.7)" }}>Performance Verified</span>
        </div>
        <h1 className="font-orbitron text-2xl md:text-3xl font-bold tracking-wider uppercase" style={{ color: "#00e5ff" }} data-testid="text-hero-title">
          Benchmark Results
        </h1>
        <p className="text-sm font-mono max-w-2xl mx-auto" style={{ color: "rgba(229,233,240,0.5)" }}>
          How RESONANCE's multi-step analysis compares to a standard AI response — scored on accuracy, depth, and completeness
        </p>
      </div>

      <div className="rounded-lg p-8 text-center" data-testid="hero-win-rate"
        style={{
          background: "linear-gradient(135deg, rgba(0,229,255,0.06) 0%, rgba(0,229,255,0.02) 100%)",
          border: "1px solid rgba(0,229,255,0.15)",
          boxShadow: "0 0 40px rgba(0,229,255,0.04)",
        }}>
        <div className="font-orbitron text-5xl md:text-6xl font-bold mb-3" style={{ color: "#00e5ff", textShadow: "0 0 30px rgba(0,229,255,0.3)" }} data-testid="text-overall-win-rate">
          {overallWinRate}%
        </div>
        <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.6)" }}>
          RESONANCE produced a higher-quality result than standard AI in <strong style={{ color: "#00e5ff" }}>{overallWinRate}%</strong> of tests
        </p>
        <div className="flex items-center justify-center gap-6 mt-4">
          <div className="text-center">
            <div className="font-mono text-lg font-bold" style={{ color: "rgba(0,229,255,0.8)" }} data-testid="text-total-evaluations">{totalEvaluations}</div>
            <div className="text-[10px] font-mono uppercase tracking-wider" style={{ color: "rgba(229,233,240,0.4)" }}>Total Tests</div>
          </div>
          <div className="w-px h-8" style={{ background: "rgba(0,229,255,0.15)" }} />
          <div className="text-center">
            <div className="font-mono text-lg font-bold" style={{ color: "rgba(0,229,255,0.8)" }} data-testid="text-wins">{wins}</div>
            <div className="text-[10px] font-mono uppercase tracking-wider" style={{ color: "rgba(229,233,240,0.4)" }}>Wins</div>
          </div>
          <div className="w-px h-8" style={{ background: "rgba(0,229,255,0.15)" }} />
          <div className="text-center">
            <div className="font-mono text-lg font-bold" style={{ color: "rgba(229,233,240,0.6)" }} data-testid="text-ties">{ties}</div>
            <div className="text-[10px] font-mono uppercase tracking-wider" style={{ color: "rgba(229,233,240,0.4)" }}>Ties</div>
          </div>
        </div>
      </div>

      {humanEvalStats && (
        <div className="rounded-lg p-5" data-testid="human-eval-stats"
          style={{
            background: "linear-gradient(135deg, rgba(250,204,21,0.04) 0%, rgba(250,204,21,0.01) 100%)",
            border: "1px solid rgba(250,204,21,0.15)",
          }}>
          <div className="flex items-center gap-3 mb-2">
            <Users className="w-4 h-4" style={{ color: "rgba(250,204,21,0.7)" }} />
            <span className="text-[11px] font-mono uppercase tracking-wider font-semibold" style={{ color: "rgba(250,204,21,0.8)" }}>Human Evaluator Results</span>
          </div>
          <div className="flex items-center gap-6">
            <div>
              <span className="font-orbitron text-2xl font-bold" style={{ color: "rgba(250,204,21,0.9)" }} data-testid="text-human-win-rate">{humanEvalStats.winRate}%</span>
              <span className="text-[10px] font-mono ml-2" style={{ color: "rgba(250,204,21,0.5)" }}>win rate</span>
            </div>
            <div className="w-px h-6" style={{ background: "rgba(250,204,21,0.15)" }} />
            <div>
              <span className="font-mono text-sm font-bold" style={{ color: "rgba(250,204,21,0.7)" }}>{humanEvalStats.total}</span>
              <span className="text-[10px] font-mono ml-2" style={{ color: "rgba(250,204,21,0.4)" }}>human evaluations</span>
            </div>
          </div>
        </div>
      )}

      {categoryBreakdown && categoryBreakdown.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-4">
            <Target className="w-4 h-4" style={{ color: "rgba(0,229,255,0.5)" }} />
            <h2 className="font-orbitron text-sm font-bold tracking-wider uppercase" style={{ color: "rgba(0,229,255,0.8)" }}>
              Per-Category Breakdown
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {categoryBreakdown.map((cat) => {
              const Icon = CATEGORY_ICONS[cat.category] || Target;
              const label = CATEGORY_LABELS[cat.category] || cat.category;
              return (
                <div key={cat.category} className="rounded-lg p-4"
                  data-testid={`category-card-${cat.category}`}
                  style={{
                    background: "rgba(0,229,255,0.03)",
                    border: "1px solid rgba(0,229,255,0.10)",
                  }}>
                  <div className="flex items-center gap-2 mb-3">
                    <Icon className="w-4 h-4" style={{ color: "rgba(0,229,255,0.5)" }} />
                    <span className="text-[11px] font-mono uppercase tracking-wider font-semibold" style={{ color: "rgba(229,233,240,0.7)" }}>
                      {label}
                    </span>
                  </div>
                  <div className="font-orbitron text-2xl font-bold mb-1" style={{ color: "#00e5ff" }} data-testid={`text-winrate-${cat.category}`}>
                    {cat.winRate}%
                  </div>
                  <div className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.4)" }}>
                    {cat.wins} wins / {cat.total} tests
                    {cat.ties > 0 && <span> · {cat.ties} ties</span>}
                  </div>
                  <div className="mt-3 h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(0,229,255,0.06)" }}>
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{
                        width: `${cat.winRate}%`,
                        background: cat.winRate >= 70
                          ? "linear-gradient(90deg, rgba(0,229,255,0.4) 0%, rgba(0,229,255,0.7) 100%)"
                          : cat.winRate >= 50
                            ? "linear-gradient(90deg, rgba(250,204,21,0.3) 0%, rgba(250,204,21,0.6) 100%)"
                            : "linear-gradient(90deg, rgba(239,68,68,0.3) 0%, rgba(239,68,68,0.6) 100%)",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {metrics && (
        <div>
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="w-4 h-4" style={{ color: "rgba(0,229,255,0.5)" }} />
            <h2 className="font-orbitron text-sm font-bold tracking-wider uppercase" style={{ color: "rgba(0,229,255,0.8)" }}>
              Key Metrics Comparison
            </h2>
          </div>
          <div className="rounded-lg p-5 space-y-6" data-testid="metrics-comparison"
            style={{
              background: "rgba(0,229,255,0.02)",
              border: "1px solid rgba(0,229,255,0.08)",
            }}>
            <MetricBar
              label="Errors & Contradictions Found"
              resonance={metrics.contradictions.resonance}
              baseline={metrics.contradictions.baseline}
              higherIsBetter={true}
            />
            <MetricBar
              label="Sources Cited"
              resonance={metrics.citations.resonance}
              baseline={metrics.citations.baseline}
              higherIsBetter={true}
            />
            <MetricBar
              label="Coverage of Key Topics"
              resonance={metrics.structuralCompleteness.resonance}
              baseline={metrics.structuralCompleteness.baseline}
              unit="%"
              higherIsBetter={true}
            />
          </div>
        </div>
      )}

      <div className="text-center pt-4">
        <p className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.3)" }}>
          Results based on {totalEvaluations} automated{humanEvalStats ? ` and ${humanEvalStats.total} human` : ""} evaluations
        </p>
      </div>
    </div>
  );
}

export default function BenchmarksPage() {
  const { data, isLoading, error } = useQuery<BenchmarkStats>({
    queryKey: ["/api/public/benchmark-stats"],
  });

  return (
    <SidebarProvider style={{ "--sidebar-width": "13rem" } as CSSProperties}>
      <div className="flex h-screen min-h-screen h-screen-safe w-full relative">
        <AnimatedBackground />
        <BenchmarksSidebar />

        <SidebarInset className="flex flex-col flex-1 min-h-0 overflow-hidden relative z-10">
          <header className="flex items-center gap-3 px-4 pr-[6.5rem] sm:pr-4 py-2.5 shrink-0 backdrop-blur-sm"
            style={{ background: "rgba(8,11,16,0.90)", borderBottom: "1px solid rgba(0,229,255,0.10)" }}>
            <SidebarTrigger style={{ color: "rgba(0,229,255,0.3)" }} className="transition-colors" data-testid="button-sidebar-trigger" />
            <div className="h-4 w-px" style={{ background: "rgba(0,229,255,0.12)" }} />
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4" style={{ color: "rgba(0,229,255,0.5)" }} />
              <span className="font-orbitron text-[12px] uppercase tracking-[0.2em] hidden sm:block" style={{ color: "rgba(0,229,255,0.95)" }}>
                Benchmarks
              </span>
            </div>
          </header>

          <main className="flex-1 overflow-y-auto px-4 py-6 space-y-6 relative z-10 scrollbar-thin" data-testid="main-benchmarks">
            {isLoading && (
              <div className="flex items-center justify-center min-h-[50vh]" data-testid="benchmarks-loading">
                <Loader2 className="w-8 h-8 animate-spin" style={{ color: "rgba(0,229,255,0.5)" }} />
              </div>
            )}
            {error && (
              <div className="flex flex-col items-center justify-center min-h-[50vh] text-center" data-testid="benchmarks-error">
                <p className="text-sm font-mono" style={{ color: "rgba(239,68,68,0.7)" }}>Failed to load benchmark data</p>
              </div>
            )}
            {data && <BenchmarksContent data={data} />}
            <LegalFooterLinks />
            <PatentNoticeFooter />
          </main>
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}