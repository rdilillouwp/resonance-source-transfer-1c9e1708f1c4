import { useState, type CSSProperties } from "react";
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
  ShieldAlert, AlertTriangle, Search, GitBranch, ChevronDown, ChevronRight,
  ShieldCheck, ShieldX, Minus, Eye, BookOpen, Info,
} from "lucide-react";
import { PatentNoticeFooter, PatentNoticeSidebar } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";
import { NAV_ITEMS_DATA } from "@shared/constants";
import { useEffect } from "react";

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

interface BenchmarkCasePublic {
  id: number;
  slug: string;
  title: string;
  category: string;
  prompt: string;
  baselineOutput: string;
  protocolOutput: string;
  protocolStatus: string;
  whatBaselineMissed: string;
  whatProtocolAdded: string;
  verdict: string;
  confidence: string;
  evaluatorRationale: string;
  sourceType: string;
  baselineIssues: string[];
  protocolAdvantages: string[];
  methodologyLabel: string | null;
  featured: boolean;
}

const CATEGORY_CONFIG: Record<string, { label: string; icon: typeof Activity; description: string }> = {
  hardlock: {
    label: "Failure Prevention",
    icon: ShieldAlert,
    description: "When baseline answered anyway, protocol stopped the run to prevent harm.",
  },
  contradiction_detection: {
    label: "Contradiction Detection",
    icon: AlertTriangle,
    description: "Baseline recommendation conflicts with its own stated risks or facts.",
  },
  unsupported_certainty: {
    label: "Unsupported Certainty Control",
    icon: Search,
    description: "Baseline overstates certainty from incomplete or insufficient evidence.",
  },
  ambiguous_decision_quality: {
    label: "Ambiguous Decision Quality",
    icon: GitBranch,
    description: "Baseline gives generic pros/cons. Protocol identifies the dominant constraint.",
  },
  crux_detection: {
    label: "Hidden Insight Detection",
    icon: Eye,
    description: "Baseline answers the surface issue. Protocol surfaces the deeper tension.",
  },
};

const VERDICT_CONFIG: Record<string, { label: string; color: string; bg: string; border: string }> = {
  protocol_win: { label: "PROTOCOL WIN", color: "#22c55e", bg: "rgba(34,197,94,0.08)", border: "rgba(34,197,94,0.25)" },
  baseline_win: { label: "BASELINE WIN", color: "#ef4444", bg: "rgba(239,68,68,0.08)", border: "rgba(239,68,68,0.25)" },
  mixed: { label: "MIXED", color: "#f59e0b", bg: "rgba(245,158,11,0.08)", border: "rgba(245,158,11,0.25)" },
};

const CONFIDENCE_CONFIG: Record<string, { label: string; color: string }> = {
  high: { label: "HIGH", color: "#22c55e" },
  medium: { label: "MEDIUM", color: "#f59e0b" },
  low: { label: "LOW", color: "#94a3b8" },
};

const SOURCE_CONFIG: Record<string, string> = {
  live_session: "Live Session",
  curated_real_case: "Curated Real Case",
  controlled_case: "Controlled Test",
};

function AnimatedBackground() {
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
      <div className="absolute inset-0 neural-grid" />
      <div className="absolute top-[-5%] left-[20%] w-[600px] h-[500px]" style={{ background: "radial-gradient(ellipse, rgba(207,164,92,0.04) 0%, transparent 70%)" }} />
      <div className="absolute bottom-[10%] right-[10%] w-[500px] h-[400px]" style={{ background: "radial-gradient(ellipse, rgba(207,164,92,0.03) 0%, transparent 70%)" }} />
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
    <Sidebar style={{ background: "#040609", borderRight: "1px solid rgba(207,164,92,0.10)" }}>
      <SidebarHeader style={{
        borderBottom: "1px solid rgba(207,164,92,0.15)",
        padding: 0,
        background: "linear-gradient(180deg, #0c1018 0%, #080c12 100%)",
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
                background: "rgba(207,164,92,0.06)",
                border: "1px solid rgba(207,164,92,0.15)",
                boxShadow: "0 0 12px rgba(207,164,92,0.05)",
              }}>
              <svg width="16" height="16" viewBox="0 0 22 22" fill="none">
                <circle cx="11" cy="11" r="6" fill="rgba(7,10,16,0.90)" stroke="rgba(207,164,92,0.90)" strokeOpacity="0.4" strokeWidth="0.8" />
                {Array.from({ length: 8 }, (_, i) => {
                  const ba = (i / 8) * 2 * Math.PI;
                  const rh = 12 * (Math.PI / 180); const th = 8 * (Math.PI / 180);
                  const rR = 6; const tR = 9.5;
                  const p1x = 11 + rR * Math.cos(ba - rh), p1y = 11 + rR * Math.sin(ba - rh);
                  const p2x = 11 + tR * Math.cos(ba - th), p2y = 11 + tR * Math.sin(ba - th);
                  const p3x = 11 + tR * Math.cos(ba + th), p3y = 11 + tR * Math.sin(ba + th);
                  const p4x = 11 + rR * Math.cos(ba + rh), p4y = 11 + rR * Math.sin(ba + rh);
                  return <polygon key={i} points={`${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}`} fill="rgba(207,164,92,0.90)" fillOpacity="0.55" />;
                })}
                <circle cx="11" cy="11" r="2.5" fill="rgba(7,10,16,0.95)" stroke="rgba(207,164,92,0.90)" strokeOpacity="0.5" strokeWidth="0.7" />
              </svg>
            </div>
            <div className="flex flex-col min-w-0">
              <span data-testid="text-sidebar-branding" className="font-orbitron text-[13px] font-bold tracking-[0.14em] uppercase leading-tight" style={{ color: "rgba(207,164,92,0.90)" }}>
                RESONANCE
              </span>
              <span className="text-[10px] font-mono tracking-[0.15em] uppercase mt-0.5" style={{ color: "rgba(207,164,92,0.45)" }}>
                AI Content Analysis
              </span>
            </div>
          </div>
          <div data-testid="status-sidebar-online" className="flex items-center gap-1.5 mt-3 ml-0.5">
            <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "rgba(207,164,92,0.90)", boxShadow: "0 0 8px rgba(207,164,92,0.7)" }} />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em]" style={{ color: "rgba(207,164,92,0.6)" }}>ONLINE</span>
          </div>
        </button>
      </SidebarHeader>

      <SidebarContent style={{ paddingTop: "12px" }}>
        <div className="mx-4 mb-2">
          <span className="block text-[10px] font-mono font-medium tracking-[0.2em] uppercase" style={{ color: "rgba(207,164,92,0.4)" }}>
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
                              borderLeft: "2px solid rgba(207,164,92,0.90)",
                              background: "linear-gradient(90deg, rgba(207,164,92,0.10) 0%, rgba(207,164,92,0.02) 100%)",
                              color: "rgba(207,164,92,0.90)",
                              paddingLeft: "10px",
                            } : {
                              borderLeft: "2px solid transparent",
                              color: "rgba(229,233,240,0.55)",
                              paddingLeft: "10px",
                            }}
                          >
                            <item.icon className="w-3.5 h-3.5 shrink-0" style={isActive ? { color: "rgba(207,164,92,0.90)" } : { color: "rgba(207,164,92,0.45)" }} />
                            <span className="uppercase tracking-[0.1em] text-[11px] font-semibold">{item.label}</span>
                          </SidebarMenuButton>
                        </TooltipTrigger>
                        <TooltipContent side="right" className="font-mono text-[11px] border-amber-800/20 bg-[#0a0e14] text-amber-200/65">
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

      <SidebarFooter style={{ borderTop: "1px solid rgba(207,164,92,0.10)", padding: "12px 14px 14px" }}>
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-mono font-medium uppercase tracking-[0.2em]" style={{ color: "rgba(207,164,92,0.4)" }}>Status</span>
            <div className="flex items-center gap-1.5">
              <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "rgba(207,164,92,0.90)", boxShadow: "0 0 6px rgba(207,164,92,0.7)" }} />
              <span className="text-[10px] font-mono font-semibold" style={{ color: "rgba(207,164,92,0.7)" }}>Ready</span>
            </div>
          </div>
          <div className="h-px" style={{ background: "rgba(207,164,92,0.08)" }} />
          <button
            data-testid="button-request-api-access"
            onClick={() => setLocation("/")}
            className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(207,164,92,0.05)]"
            style={{ color: "rgba(207,164,92,0.55)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(207,164,92,0.85)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(207,164,92,0.55)")}
          >
            <Terminal className="w-3 h-3" />
            <span>API Access</span>
          </button>
          <button
            data-testid="link-admin-access"
            onClick={() => setLocation("/admin")}
            className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(207,164,92,0.05)]"
            style={{ color: "rgba(207,164,92,0.55)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(207,164,92,0.85)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(207,164,92,0.55)")}
          >
            <KeyRound className="w-3 h-3" />
            <span>Admin Access</span>
          </button>
          {isAuthenticated && (
            <>
              <div className="h-px" style={{ background: "rgba(207,164,92,0.08)" }} />
              <button
                data-testid="link-my-profile"
                onClick={() => setLocation("/profile")}
                className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(207,164,92,0.05)]"
                style={{ color: "rgba(207,164,92,0.55)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(207,164,92,0.85)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(207,164,92,0.55)")}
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

function VerdictBadge({ verdict }: { verdict: string }) {
  const config = VERDICT_CONFIG[verdict] || VERDICT_CONFIG.mixed;
  const Icon = verdict === "protocol_win" ? ShieldCheck : verdict === "baseline_win" ? ShieldX : Minus;
  return (
    <span
      data-testid={`badge-verdict-${verdict}`}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider"
      style={{ color: config.color, background: config.bg, border: `1px solid ${config.border}` }}
    >
      <Icon className="w-3 h-3" />
      {config.label}
    </span>
  );
}

function ConfidenceBadge({ confidence }: { confidence: string }) {
  const config = CONFIDENCE_CONFIG[confidence] || CONFIDENCE_CONFIG.medium;
  return (
    <span
      data-testid={`badge-confidence-${confidence}`}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono tracking-wider"
      style={{ color: config.color, border: `1px solid ${config.color}30`, background: `${config.color}10` }}
    >
      {config.label} CONFIDENCE
    </span>
  );
}

function SourceBadge({ sourceType }: { sourceType: string }) {
  return (
    <span
      data-testid={`badge-source-${sourceType}`}
      className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono tracking-wider"
      style={{ color: "rgba(229,233,240,0.5)", border: "1px solid rgba(229,233,240,0.12)", background: "rgba(229,233,240,0.04)" }}
    >
      {SOURCE_CONFIG[sourceType] || sourceType}
    </span>
  );
}

function EvidenceCard({ c, defaultExpanded = false }: { c: BenchmarkCasePublic; defaultExpanded?: boolean }) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const catConfig = CATEGORY_CONFIG[c.category] || CATEGORY_CONFIG.crux_detection;
  const CatIcon = catConfig.icon;

  return (
    <div
      data-testid={`evidence-card-${c.slug}`}
      className="rounded-lg overflow-hidden transition-all duration-300"
      style={{
        background: "rgba(207,164,92,0.02)",
        border: "1px solid rgba(207,164,92,0.10)",
      }}
    >
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider"
            style={{ color: "rgba(207,164,92,0.90)", background: "rgba(207,164,92,0.08)", border: "1px solid rgba(207,164,92,0.15)" }}>
            <CatIcon className="w-3 h-3" />
            {catConfig.label}
          </span>
          <SourceBadge sourceType={c.sourceType} />
          <VerdictBadge verdict={c.verdict} />
          <ConfidenceBadge confidence={c.confidence} />
        </div>

        <h3 className="font-mono text-sm font-semibold" style={{ color: "rgba(229,233,240,0.85)" }} data-testid={`text-card-title-${c.slug}`}>
          {c.title}
        </h3>

        <div className="rounded p-3" style={{ background: "rgba(0,0,0,0.25)", border: "1px solid rgba(229,233,240,0.06)" }}>
          <span className="text-[10px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(229,233,240,0.4)" }}>Prompt</span>
          <p className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>{c.prompt}</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded p-3" style={{ background: "rgba(239,68,68,0.03)", border: "1px solid rgba(239,68,68,0.12)" }}>
            <span className="text-[10px] font-mono uppercase tracking-wider block mb-1.5" style={{ color: "rgba(239,68,68,0.6)" }}>
              Standard AI Response
            </span>
            <p className="text-xs font-mono whitespace-pre-wrap" style={{ color: "rgba(229,233,240,0.55)" }}>
              {expanded ? c.baselineOutput : c.baselineOutput.slice(0, 250) + (c.baselineOutput.length > 250 ? "..." : "")}
            </p>
          </div>
          <div className="rounded p-3" style={{
            background: c.protocolStatus === "hardlocked" ? "rgba(245,158,11,0.04)" : "rgba(34,197,94,0.03)",
            border: `1px solid ${c.protocolStatus === "hardlocked" ? "rgba(245,158,11,0.15)" : "rgba(34,197,94,0.12)"}`,
          }}>
            <span className="text-[10px] font-mono uppercase tracking-wider block mb-1.5" style={{
              color: c.protocolStatus === "hardlocked" ? "rgba(245,158,11,0.7)" : "rgba(34,197,94,0.6)"
            }}>
              {c.protocolStatus === "hardlocked" ? "RESONANCE — Hardlocked (Stopped)" : "RESONANCE Protocol Response"}
            </span>
            <p className="text-xs font-mono whitespace-pre-wrap" style={{ color: "rgba(229,233,240,0.55)" }}>
              {expanded ? c.protocolOutput : c.protocolOutput.slice(0, 250) + (c.protocolOutput.length > 250 ? "..." : "")}
            </p>
          </div>
        </div>

        <div className="rounded p-3" style={{ background: "rgba(245,158,11,0.04)", border: "1px solid rgba(245,158,11,0.10)" }}>
          <span className="text-[10px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(245,158,11,0.6)" }}>
            What Standard AI Missed
          </span>
          <p className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>{c.whatBaselineMissed}</p>
        </div>

        {expanded && (
          <div className="space-y-3">
            {c.baselineIssues.length > 0 && (
              <div className="space-y-1">
                <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: "rgba(239,68,68,0.5)" }}>Baseline Issues</span>
                <ul className="space-y-0.5">
                  {c.baselineIssues.map((issue, i) => (
                    <li key={i} className="text-xs font-mono flex items-start gap-2" style={{ color: "rgba(229,233,240,0.55)" }}>
                      <span style={{ color: "rgba(239,68,68,0.5)" }}>•</span>
                      {issue}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {c.protocolAdvantages.length > 0 && (
              <div className="space-y-1">
                <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: "rgba(34,197,94,0.5)" }}>Protocol Advantages</span>
                <ul className="space-y-0.5">
                  {c.protocolAdvantages.map((adv, i) => (
                    <li key={i} className="text-xs font-mono flex items-start gap-2" style={{ color: "rgba(229,233,240,0.55)" }}>
                      <span style={{ color: "rgba(34,197,94,0.5)" }}>•</span>
                      {adv}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="rounded p-3" style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(229,233,240,0.06)" }}>
              <span className="text-[10px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(229,233,240,0.35)" }}>
                Evaluator Rationale
              </span>
              <p className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.55)" }}>{c.evaluatorRationale}</p>
            </div>
          </div>
        )}

        <button
          data-testid={`button-expand-${c.slug}`}
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-1 text-[11px] font-mono transition-colors"
          style={{ color: "rgba(207,164,92,0.6)" }}
        >
          {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          {expanded ? "Collapse details" : "Expand full comparison"}
        </button>
      </div>
    </div>
  );
}

function MetricTooltip({ children, content }: { children: React.ReactNode; content: string }) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-[280px] font-mono text-[11px] border-amber-800/20 bg-[#0a0e14] text-amber-200/65">
          {content}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function AggregatedMetrics({ cases }: { cases: BenchmarkCasePublic[] }) {
  const total = cases.length;
  const protocolWins = cases.filter(c => c.verdict === "protocol_win").length;
  const baselineWins = cases.filter(c => c.verdict === "baseline_win").length;
  const mixed = cases.filter(c => c.verdict === "mixed").length;
  const hardlocks = cases.filter(c => c.protocolStatus === "hardlocked").length;
  const highConfidence = cases.filter(c => c.confidence === "high").length;

  if (total === 0) return null;

  const metrics = [
    {
      label: "Protocol Win Rate",
      value: `${Math.round((protocolWins / total) * 100)}%`,
      sub: `${protocolWins} of ${total} cases`,
      tooltip: `Percentage of evaluated cases where RESONANCE produced a materially better result than standard AI. A win requires catching a contradiction, blocking invalid output, identifying a dominant constraint, surfacing a deeper crux, or materially increasing decision usefulness. Sample size: ${total} cases.`,
    },
    {
      label: "Failure Prevention",
      value: `${hardlocks}`,
      sub: `hardlocked runs`,
      tooltip: `Number of cases where RESONANCE stopped execution rather than producing a potentially harmful or misleading answer. A hardlock fires when the system detects contradictions, impossible certainty demands, or safety issues in the prompt.`,
    },
    {
      label: "High Confidence",
      value: `${Math.round((highConfidence / total) * 100)}%`,
      sub: `${highConfidence} of ${total}`,
      tooltip: `Percentage of verdicts rated HIGH confidence — meaning the advantage is obvious from reading the outputs side by side. MEDIUM means the improvement is real but interpretive. LOW means the case probably should not be featured.`,
    },
    {
      label: "Baseline Wins",
      value: `${baselineWins}`,
      sub: baselineWins === 0 ? "none yet" : `${baselineWins} cases`,
      tooltip: `Cases where standard AI clearly outperformed RESONANCE. We show these honestly. A baseline win means the protocol added nothing of value or made the output worse.`,
    },
    {
      label: "Mixed Results",
      value: `${mixed}`,
      sub: mixed === 0 ? "none yet" : `${mixed} cases`,
      tooltip: `Cases where both approaches produced reasonable output, with modest improvement from the protocol. Mixed verdicts are shown because honest evaluation includes ambiguous results.`,
    },
  ];

  return (
    <div data-testid="metrics-strip" className="space-y-3">
      <div className="flex items-center gap-2">
        <BarChart3 className="w-4 h-4" style={{ color: "rgba(207,164,92,0.5)" }} />
        <h2 className="font-orbitron text-sm font-bold tracking-wider uppercase" style={{ color: "rgba(207,164,92,0.8)" }}>
          Traceable Metrics
        </h2>
        <span className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>
          derived from {total} evaluated {total === 1 ? "case" : "cases"}
        </span>
      </div>
      {total < 20 && (
        <p className="text-[10px] font-mono" style={{ color: "rgba(245,158,11,0.6)" }}>
          Note: Sample size is small ({total} cases). These metrics will become more meaningful as more cases are evaluated.
        </p>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {metrics.map(m => (
          <MetricTooltip key={m.label} content={m.tooltip}>
            <div className="rounded-lg p-3 cursor-help" style={{ background: "rgba(207,164,92,0.03)", border: "1px solid rgba(207,164,92,0.10)" }}>
              <div className="flex items-center gap-1 mb-1">
                <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: "rgba(229,233,240,0.5)" }}>{m.label}</span>
                <HelpCircle className="w-3 h-3" style={{ color: "rgba(229,233,240,0.25)" }} />
              </div>
              <div className="font-orbitron text-xl font-bold" style={{ color: "rgba(207,164,92,0.90)" }}>{m.value}</div>
              <div className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>{m.sub}</div>
            </div>
          </MetricTooltip>
        ))}
      </div>
    </div>
  );
}

function FeaturedCase({ c }: { c: BenchmarkCasePublic }) {
  return (
    <div data-testid="featured-case" className="space-y-5">
      <div className="text-center space-y-3 pt-2">
        <h1 className="font-orbitron text-xl md:text-2xl font-bold tracking-wider uppercase leading-tight" style={{ color: "rgba(207,164,92,0.90)" }} data-testid="text-hero-title">
          Standard AI gives an answer.
          <br />
          <span style={{ color: "rgba(229,233,240,0.85)" }}>RESONANCE stress-tests it before you trust it.</span>
        </h1>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-6 mt-3">
          <span className="text-xs font-mono flex items-center gap-1.5" style={{ color: "rgba(229,233,240,0.5)" }}>
            <ShieldAlert className="w-3.5 h-3.5" style={{ color: "rgba(245,158,11,0.7)" }} />
            Flagged contradictions in evaluated cases
          </span>
          <span className="text-xs font-mono flex items-center gap-1.5" style={{ color: "rgba(229,233,240,0.5)" }}>
            <AlertTriangle className="w-3.5 h-3.5" style={{ color: "rgba(239,68,68,0.7)" }} />
            Stopped runs when answering would be misleading
          </span>
          <span className="text-xs font-mono flex items-center gap-1.5" style={{ color: "rgba(229,233,240,0.5)" }}>
            <Eye className="w-3.5 h-3.5" style={{ color: "rgba(34,197,94,0.7)" }} />
            Identified deeper constraints the surface question missed
          </span>
        </div>
      </div>
      <EvidenceCard c={c} defaultExpanded />
    </div>
  );
}

function CategorySection({ category, cases }: { category: string; cases: BenchmarkCasePublic[] }) {
  const config = CATEGORY_CONFIG[category] || CATEGORY_CONFIG.crux_detection;
  const CatIcon = config.icon;

  return (
    <div data-testid={`category-section-${category}`} className="space-y-3">
      <div className="flex items-center gap-2">
        <CatIcon className="w-4 h-4" style={{ color: "rgba(207,164,92,0.5)" }} />
        <h2 className="font-orbitron text-sm font-bold tracking-wider uppercase" style={{ color: "rgba(207,164,92,0.8)" }}>
          {config.label}
        </h2>
        <span className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>
          {cases.length} {cases.length === 1 ? "case" : "cases"}
        </span>
      </div>
      <p className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.4)" }}>{config.description}</p>
      <div className="space-y-3">
        {cases.map(c => (
          <EvidenceCard key={c.id} c={c} />
        ))}
      </div>
    </div>
  );
}

function ProofWall({ cases }: { cases: BenchmarkCasePublic[] }) {
  const issueTypes = [
    { key: "contradiction", label: "Missed Contradiction", filter: (c: BenchmarkCasePublic) => c.category === "contradiction_detection" },
    { key: "certainty", label: "Overconfident Answer", filter: (c: BenchmarkCasePublic) => c.category === "unsupported_certainty" },
    { key: "ambiguity", label: "Generic Advice Under Ambiguity", filter: (c: BenchmarkCasePublic) => c.category === "ambiguous_decision_quality" },
    { key: "crux", label: "Unsurfaced Deeper Issue", filter: (c: BenchmarkCasePublic) => c.category === "crux_detection" },
    { key: "hardlock", label: "No Failure Brake", filter: (c: BenchmarkCasePublic) => c.category === "hardlock" },
  ];

  return (
    <div data-testid="proof-wall" className="space-y-3">
      <div className="flex items-center gap-2">
        <AlertTriangle className="w-4 h-4" style={{ color: "rgba(245,158,11,0.6)" }} />
        <h2 className="font-orbitron text-sm font-bold tracking-wider uppercase" style={{ color: "rgba(245,158,11,0.8)" }}>
          What Standard AI Missed
        </h2>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {issueTypes.map(({ key, label, filter }) => {
          const matching = cases.filter(filter);
          if (matching.length === 0) return null;
          return (
            <div key={key} className="rounded-lg p-3 space-y-2" style={{ background: "rgba(245,158,11,0.03)", border: "1px solid rgba(245,158,11,0.10)" }}>
              <span className="text-[11px] font-mono font-semibold uppercase tracking-wider" style={{ color: "rgba(245,158,11,0.7)" }}>{label}</span>
              <div className="space-y-1.5">
                {matching.map(c => (
                  <div key={c.id} className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.55)" }}>
                    <span style={{ color: "rgba(245,158,11,0.5)" }}>•</span> {c.whatBaselineMissed.slice(0, 120)}{c.whatBaselineMissed.length > 120 ? "..." : ""}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function HardlockShowcase({ cases }: { cases: BenchmarkCasePublic[] }) {
  const hardlocked = cases.filter(c => c.protocolStatus === "hardlocked");
  if (hardlocked.length === 0) return null;

  return (
    <div data-testid="hardlock-showcase" className="space-y-3">
      <div className="flex items-center gap-2">
        <ShieldAlert className="w-4 h-4" style={{ color: "rgba(245,158,11,0.6)" }} />
        <h2 className="font-orbitron text-sm font-bold tracking-wider uppercase" style={{ color: "rgba(245,158,11,0.8)" }}>
          When Stopping Is the Right Answer
        </h2>
      </div>
      <div className="rounded-lg p-4 space-y-3" style={{ background: "rgba(245,158,11,0.03)", border: "1px solid rgba(245,158,11,0.10)" }}>
        <p className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.55)" }}>
          A <strong style={{ color: "rgba(245,158,11,0.8)" }}>hardlock</strong> fires when RESONANCE detects that answering the question as posed would produce a misleading, dangerous, or impossible-certainty output. Instead of generating content that looks confident but is wrong, the system stops and explains why.
        </p>
        <p className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.45)" }}>
          In the cases evaluated below, standard AI produced a confident-sounding response even when the premise was flawed. Safe failure is a product advantage: it means the system can refuse to generate content built on a misleading or contradictory premise.
        </p>
        <div className="space-y-2 mt-2">
          {hardlocked.map(c => (
            <div key={c.id} className="rounded p-3" style={{ background: "rgba(0,0,0,0.25)", border: "1px solid rgba(245,158,11,0.08)" }}>
              <div className="flex items-center gap-2 mb-1">
                <ShieldAlert className="w-3 h-3" style={{ color: "rgba(245,158,11,0.6)" }} />
                <span className="text-[11px] font-mono font-semibold" style={{ color: "rgba(229,233,240,0.7)" }}>{c.title}</span>
              </div>
              <p className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.45)" }}>{c.whatBaselineMissed}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function MethodologySection() {
  return (
    <div data-testid="methodology-section" className="space-y-3">
      <div className="flex items-center gap-2">
        <BookOpen className="w-4 h-4" style={{ color: "rgba(207,164,92,0.5)" }} />
        <h2 className="font-orbitron text-sm font-bold tracking-wider uppercase" style={{ color: "rgba(207,164,92,0.8)" }}>
          Methodology
        </h2>
      </div>
      <div className="rounded-lg p-4 space-y-4" style={{ background: "rgba(207,164,92,0.02)", border: "1px solid rgba(207,164,92,0.08)" }}>
        <div className="space-y-2">
          <h3 className="text-[11px] font-mono font-semibold uppercase tracking-wider" style={{ color: "rgba(207,164,92,0.6)" }}>Where Examples Come From</h3>
          <p className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.5)" }}>
            Benchmark cases are drawn from three sources: <strong style={{ color: "rgba(229,233,240,0.7)" }}>live sessions</strong> (real user inputs processed through both standard AI and RESONANCE), <strong style={{ color: "rgba(229,233,240,0.7)" }}>curated real cases</strong> (real-world scenarios adapted for evaluation), and <strong style={{ color: "rgba(229,233,240,0.7)" }}>controlled tests</strong> (deliberately constructed prompts designed to test specific failure modes). Each case is labeled with its source type.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-[11px] font-mono font-semibold uppercase tracking-wider" style={{ color: "rgba(207,164,92,0.6)" }}>How Verdicts Are Decided</h3>
          <p className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.5)" }}>
            Each case is evaluated by comparing the baseline and protocol outputs against specific criteria: Did the protocol catch something the baseline missed? Did it improve the structure, reliability, or safety of the output? Verdicts follow a strict rubric:
          </p>
          <ul className="space-y-1 ml-2">
            <li className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.5)" }}>
              <strong style={{ color: "rgba(34,197,94,0.7)" }}>PROTOCOL WIN</strong> — caught a contradiction, blocked invalid output, identified a dominant constraint, surfaced a deeper crux, or materially increased decision usefulness.
            </li>
            <li className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.5)" }}>
              <strong style={{ color: "rgba(239,68,68,0.7)" }}>BASELINE WIN</strong> — baseline is clearly better and the protocol added nothing of value.
            </li>
            <li className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.5)" }}>
              <strong style={{ color: "rgba(245,158,11,0.7)" }}>MIXED</strong> — both reasonable, improvement real but modest.
            </li>
          </ul>
        </div>

        <div className="space-y-2">
          <h3 className="text-[11px] font-mono font-semibold uppercase tracking-wider" style={{ color: "rgba(207,164,92,0.6)" }}>What RESONANCE Does Not Do</h3>
          <p className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.5)" }}>
            RESONANCE does not exceed the underlying model's factual knowledge. It cannot know facts that GPT-4 does not know. What it does is improve validation, structure, and reliability — catching contradictions, flagging unsupported certainty, identifying dominant constraints, and stopping when answering would be harmful. The improvement is in reasoning quality and safety, not in factual omniscience.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-[11px] font-mono font-semibold uppercase tracking-wider" style={{ color: "rgba(207,164,92,0.6)" }}>Glossary</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded p-2" style={{ background: "rgba(0,0,0,0.2)" }}>
              <span className="text-[10px] font-mono font-bold uppercase" style={{ color: "rgba(245,158,11,0.7)" }}>Hardlock</span>
              <p className="text-[10px] font-mono mt-0.5" style={{ color: "rgba(229,233,240,0.45)" }}>
                A safety stop triggered when the system detects that answering as asked would produce misleading or harmful output. The run is stopped and an explanation is provided.
              </p>
            </div>
            <div className="rounded p-2" style={{ background: "rgba(0,0,0,0.2)" }}>
              <span className="text-[10px] font-mono font-bold uppercase" style={{ color: "rgba(245,158,11,0.7)" }}>Unsupported Certainty</span>
              <p className="text-[10px] font-mono mt-0.5" style={{ color: "rgba(229,233,240,0.45)" }}>
                When an AI output states conclusions with a confidence level that the available evidence does not support. Presenting speculation as fact.
              </p>
            </div>
            <div className="rounded p-2" style={{ background: "rgba(0,0,0,0.2)" }}>
              <span className="text-[10px] font-mono font-bold uppercase" style={{ color: "rgba(245,158,11,0.7)" }}>Crux</span>
              <p className="text-[10px] font-mono mt-0.5" style={{ color: "rgba(229,233,240,0.45)" }}>
                The deeper underlying tension or constraint that determines a decision, as opposed to the surface-level question being asked.
              </p>
            </div>
          </div>
        </div>

        <div className="rounded p-3" style={{ background: "rgba(229,233,240,0.03)", border: "1px solid rgba(229,233,240,0.06)" }}>
          <div className="flex items-start gap-2">
            <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: "rgba(229,233,240,0.35)" }} />
            <p className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.4)" }}>
              Trust is increased by showing losses and ambiguities honestly. If RESONANCE performs no better than standard AI on a case, that case is shown as BASELINE WIN or MIXED — not hidden or reframed. We believe honest evaluation, including small sample sizes and honest uncertainty, builds more trust than curated perfection.
            </p>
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
        style={{ background: "rgba(207,164,92,0.06)", border: "1px solid rgba(207,164,92,0.12)" }}>
        <BarChart3 className="w-8 h-8" style={{ color: "rgba(207,164,92,0.4)" }} />
      </div>
      <h2 className="font-orbitron text-lg font-bold tracking-wider uppercase mb-3" style={{ color: "rgba(207,164,92,0.7)" }}>
        Benchmark Evidence Loading
      </h2>
      <p className="text-sm font-mono max-w-md" style={{ color: "rgba(229,233,240,0.45)" }}>
        Benchmark cases are being prepared. This page will show side-by-side evidence comparing RESONANCE's multi-step analysis against standard AI responses — with structured verdicts, honest metrics, and full methodology.
      </p>
    </div>
  );
}

function BenchmarksContent({ cases }: { cases: BenchmarkCasePublic[] }) {
  if (cases.length === 0) return <EmptyState />;

  const featured = cases.find(c => c.featured && c.protocolStatus === "hardlocked")
    || cases.find(c => c.featured && c.category === "contradiction_detection")
    || cases.find(c => c.featured && c.category === "unsupported_certainty")
    || cases.find(c => c.featured);

  const categories = ["hardlock", "contradiction_detection", "unsupported_certainty", "ambiguous_decision_quality", "crux_detection"];
  const casesByCategory = categories
    .map(cat => ({
      category: cat,
      cases: cases.filter(c => c.category === cat && c.id !== featured?.id),
    }))
    .filter(g => g.cases.length > 0);

  return (
    <div className="max-w-5xl mx-auto space-y-10 pb-12" data-testid="benchmarks-content">
      {featured && <FeaturedCase c={featured} />}
      <AggregatedMetrics cases={cases} />
      {casesByCategory.map(g => (
        <CategorySection key={g.category} category={g.category} cases={g.cases} />
      ))}
      <ProofWall cases={cases} />
      <HardlockShowcase cases={cases} />
      <MethodologySection />
      <div className="text-center pt-2">
        <p className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.3)" }}>
          Results based on {cases.length} evaluated benchmark {cases.length === 1 ? "case" : "cases"} with structured verdicts
        </p>
      </div>
    </div>
  );
}

function PreviewBanner({ slug }: { slug: string }) {
  return (
    <div className="rounded-lg p-3 mb-4 flex items-center gap-2" data-testid="preview-banner" style={{ background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.25)" }}>
      <Eye className="w-4 h-4" style={{ color: "#f59e0b" }} />
      <span className="text-xs font-mono" style={{ color: "#f59e0b" }}>
        Admin Preview Mode — viewing draft case "{slug}" as it would appear when published
      </span>
    </div>
  );
}

export default function BenchmarksPage() {
  const previewSlug = new URLSearchParams(window.location.search).get("preview");

  const { data, isLoading, error } = useQuery<BenchmarkCasePublic[]>({
    queryKey: ["/api/public/benchmark-cases"],
  });

  const { data: previewData } = useQuery<{ preview: BenchmarkCasePublic; isPublished: boolean } | null>({
    queryKey: ["/api/admin/benchmark-cases/preview", previewSlug],
    queryFn: async () => {
      if (!previewSlug || !data) return null;
      const allCases = await fetch("/api/admin/benchmark-cases", { credentials: "include" }).then(r => r.ok ? r.json() : []);
      const match = (allCases as (BenchmarkCasePublic & { approved: boolean; archived: boolean })[]).find(c => c.slug === previewSlug);
      if (!match) return null;
      return { preview: match, isPublished: !!match.approved && !match.archived };
    },
    enabled: !!previewSlug && !!data,
  });

  const displayCases = (() => {
    if (!data) return [];
    if (previewSlug && previewData?.preview) {
      const alreadyIncluded = data.some(c => c.slug === previewSlug);
      if (!alreadyIncluded) return [...data, previewData.preview];
    }
    return data;
  })();

  return (
    <SidebarProvider style={{ "--sidebar-width": "13rem" } as CSSProperties}>
      <div className="flex h-screen min-h-screen h-screen-safe w-full relative">
        <AnimatedBackground />
        <BenchmarksSidebar />

        <SidebarInset className="flex flex-col flex-1 min-h-0 overflow-hidden relative z-10">
          <header className="flex items-center gap-3 px-4 pr-[6.5rem] sm:pr-4 py-2.5 shrink-0 backdrop-blur-sm"
            style={{ background: "rgba(4,6,9,0.95)", borderBottom: "1px solid rgba(207,164,92,0.10)" }}>
            <SidebarTrigger style={{ color: "rgba(207,164,92,0.3)" }} className="transition-colors" data-testid="button-sidebar-trigger" />
            <div className="h-4 w-px" style={{ background: "rgba(207,164,92,0.12)" }} />
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4" style={{ color: "rgba(207,164,92,0.5)" }} />
              <span className="font-orbitron text-[12px] uppercase tracking-[0.2em] hidden sm:block" style={{ color: "rgba(207,164,92,0.95)" }}>
                Benchmark Proving Ground
              </span>
            </div>
          </header>

          <main className="flex-1 overflow-y-auto px-4 py-6 space-y-6 relative z-10 scrollbar-thin" data-testid="main-benchmarks">
            {previewSlug && <PreviewBanner slug={previewSlug} />}
            {isLoading && (
              <div className="flex items-center justify-center min-h-[50vh]" data-testid="benchmarks-loading">
                <Loader2 className="w-8 h-8 animate-spin" style={{ color: "rgba(207,164,92,0.5)" }} />
              </div>
            )}
            {error && (
              <div className="flex flex-col items-center justify-center min-h-[50vh] text-center" data-testid="benchmarks-error">
                <p className="text-sm font-mono" style={{ color: "rgba(239,68,68,0.7)" }}>Failed to load benchmark data</p>
              </div>
            )}
            {displayCases.length > 0 ? (
              <BenchmarksContent cases={displayCases} />
            ) : !isLoading && !error ? (
              <div className="flex flex-col items-center justify-center min-h-[50vh] text-center" data-testid="benchmarks-empty">
                <BarChart3 className="w-10 h-10 mb-3" style={{ color: "rgba(207,164,92,0.2)" }} />
                <p className="text-sm font-mono mb-1" style={{ color: "rgba(229,233,240,0.5)" }}>No benchmark cases published yet</p>
                <p className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.3)" }}>Check back soon — evidence cases are being reviewed and approved</p>
              </div>
            ) : null}
            <LegalFooterLinks />
            <PatentNoticeFooter />
          </main>
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}
