import type { Section } from "./types";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent,
  SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Activity, Terminal, KeyRound, History, LogOut, BarChart3, Layers, Settings } from "lucide-react";
import { PatentNoticeSidebar } from "@/components/patent-notice";
import { KeyboardShortcutsHint } from "@/components/home/keyboard-shortcuts-sheet";
import { RecentSessionsPopover } from "@/components/home/recent-sessions";

const CODEX_NAV: {
  key: string;
  icon: typeof Activity;
  label: string;
  tip: string;
  section?: Section;
  path?: string;
}[] = [
  { key: "overview",       icon: Activity,   label: "Overview",      tip: "Protocol overview and system status",             section: "runtime" },
  { key: "sessions",       icon: History,    label: "Sessions",      tip: "View your past analysis sessions",                path: "/session-history" },
  { key: "analytics",      icon: BarChart3,  label: "Analytics",     tip: "Convergence, tier breakdown, and insight metrics", path: "/session-analytics" },
  { key: "intelligence",   icon: Layers,     label: "Intelligence",  tip: "Side-by-side quality comparison and benchmarks",   path: "/benchmarks" },
  { key: "settings",       icon: Settings,   label: "Settings",      tip: "Profile and account settings",                    path: "/profile" },
];

function formatElapsed(createdAt: string): string {
  const diffMs = Date.now() - new Date(createdAt).getTime();
  const diffM = Math.floor(diffMs / 60000);
  if (diffM < 1) return "just now";
  if (diffM < 60) return `${diffM}m ago`;
  const diffH = Math.floor(diffM / 60);
  if (diffH < 24) return `${diffH}h ago`;
  return `${Math.floor(diffH / 24)}d ago`;
}

function SessionStatusStrip() {
  const { data } = useQuery<{
    sessions: Array<{
      id: number;
      status: string;
      completedCount: number;
      routePhaseCount: number;
      createdAt: string;
    }>;
  }>({
    queryKey: ["/api/public/session-history"],
    staleTime: 30000,
  });

  const latest = data?.sessions?.[0];
  if (!latest) return null;

  const pct = latest.routePhaseCount > 0 ? latest.completedCount / latest.routePhaseCount : 0;
  const r = 7;
  const circ = 2 * Math.PI * r;
  const dash = circ * (1 - Math.min(1, pct));
  const isHardlocked = latest.status === "hardlocked";

  return (
    <div
      className="flex items-center gap-2 px-1 py-2"
      style={{ borderTop: "1px solid rgba(207,164,92,0.07)" }}
      data-testid="sidebar-session-status-strip"
    >
      <svg width="18" height="18" viewBox="0 0 18 18" className="shrink-0">
        <circle
          cx="9" cy="9" r={r}
          fill="none"
          stroke="rgba(207,164,92,0.08)"
          strokeWidth="2"
        />
        <circle
          cx="9" cy="9" r={r}
          fill="none"
          stroke={isHardlocked ? "rgba(239,68,68,0.60)" : "rgba(207,164,92,0.65)"}
          strokeWidth="2"
          strokeDasharray={circ}
          strokeDashoffset={dash}
          strokeLinecap="round"
          style={{ transform: "rotate(-90deg)", transformOrigin: "9px 9px" }}
        />
      </svg>
      <div className="flex flex-col min-w-0 flex-1">
        <span
          className="font-mono text-[8px] tracking-[0.12em] uppercase truncate"
          style={{ color: "rgba(207,164,92,0.55)" }}
          data-testid="text-sidebar-tiers-complete"
        >
          {latest.completedCount}/{latest.routePhaseCount} tiers
        </span>
        <span
          className="font-mono text-[8px] tracking-[0.08em] truncate"
          style={{ color: "rgba(207,164,92,0.28)" }}
          data-testid="text-sidebar-elapsed"
        >
          {formatElapsed(latest.createdAt)}
        </span>
      </div>
      <span
        className={isHardlocked ? "codex-badge-hardlock text-[7px]" : "codex-badge-complete text-[7px]"}
        style={{ flexShrink: 0 }}
      >
        {isHardlocked ? "LOCK" : "DONE"}
      </span>
    </div>
  );
}

export function PublicSidebar({ activeSection, onSelect, onCogClick, onApiAccessClick, isAuthenticated, onLogout, onOpenShortcuts, accessToken, maxUses }: { activeSection: Section; onSelect: (s: Section) => void; onCogClick: () => void; onApiAccessClick: () => void; isAuthenticated: boolean; onLogout: () => void; onOpenShortcuts?: () => void; accessToken?: string | null; maxUses?: number | null }) {
  const [location, setLocation] = useLocation();

  function isNavActive(item: typeof CODEX_NAV[0]): boolean {
    if (item.section) return activeSection === item.section && location === "/";
    if (item.path) return location === item.path;
    return false;
  }

  function handleNavClick(item: typeof CODEX_NAV[0]) {
    if (item.section) {
      onSelect(item.section);
      if (location !== "/") setLocation("/");
    } else if (item.path) {
      setLocation(item.path);
    }
  }

  return (
    <Sidebar style={{ background: "#04060a", borderRight: "1px solid rgba(207,164,92,0.10)" }}>
      <SidebarHeader style={{
        borderBottom: "1px solid rgba(207,164,92,0.12)",
        padding: 0,
        background: "linear-gradient(180deg, #080b10 0%, #050810 100%)",
      }}>
        <button
          onClick={onCogClick}
          className="w-full group transition-all duration-300"
          style={{ padding: "14px 14px 12px" }}
          data-testid="button-cog-home"
          title="Return to home"
          aria-label="Return to Codex home"
        >
          <div className="flex items-center gap-3 w-full">
            <div className="shrink-0 w-8 h-8 rounded-sm flex items-center justify-center"
              style={{
                background: "rgba(207,164,92,0.06)",
                border: "1px solid rgba(207,164,92,0.18)",
                boxShadow: "0 0 12px rgba(207,164,92,0.04)",
              }}>
              <svg width="16" height="16" viewBox="0 0 22 22" fill="none">
                <circle cx="11" cy="11" r="6" fill="rgba(4,6,10,0.95)" stroke="rgba(207,164,92,0.5)" strokeWidth="0.8" />
                {Array.from({ length: 8 }, (_, i) => {
                  const ba = (i / 8) * 2 * Math.PI;
                  const rh = 12 * (Math.PI / 180); const th = 8 * (Math.PI / 180);
                  const rR = 6; const tR = 9.5;
                  const p1x = 11 + rR * Math.cos(ba - rh), p1y = 11 + rR * Math.sin(ba - rh);
                  const p2x = 11 + tR * Math.cos(ba - th), p2y = 11 + tR * Math.sin(ba - th);
                  const p3x = 11 + tR * Math.cos(ba + th), p3y = 11 + tR * Math.sin(ba + th);
                  const p4x = 11 + rR * Math.cos(ba + rh), p4y = 11 + rR * Math.sin(ba + rh);
                  return <polygon key={i} points={`${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}`} fill="rgba(207,164,92,0.65)" />;
                })}
                <circle cx="11" cy="11" r="2.5" fill="rgba(4,6,10,0.95)" stroke="rgba(207,164,92,0.55)" strokeWidth="0.7" />
              </svg>
            </div>
            <div className="flex flex-col min-w-0">
              <span data-testid="text-sidebar-branding" className="font-orbitron text-[13px] font-bold tracking-[0.16em] uppercase leading-tight" style={{ color: "rgba(207,164,92,0.92)", textShadow: "0 0 16px rgba(207,164,92,0.18)" }}>
                CODEX
              </span>
              <span className="text-[9px] font-mono tracking-[0.18em] uppercase mt-0.5" style={{ color: "rgba(207,164,92,0.38)" }}>
                DECISION ENGINE
              </span>
            </div>
          </div>
          <div data-testid="status-sidebar-online" className="flex items-center gap-1.5 mt-2.5 ml-0.5">
            <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "rgba(207,164,92,0.85)", boxShadow: "0 0 6px rgba(207,164,92,0.55)" }} />
            <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.22em]" style={{ color: "rgba(207,164,92,0.50)" }}>ONLINE</span>
          </div>
        </button>
      </SidebarHeader>

      <SidebarContent style={{ paddingTop: "10px" }}>
        <div className="mx-3.5 mb-1.5">
          <span className="block text-[9px] font-mono font-medium tracking-[0.22em] uppercase" style={{ color: "rgba(207,164,92,0.32)" }}>
            Navigation
          </span>
        </div>

        <SidebarGroup style={{ padding: "0 6px" }}>
          <SidebarGroupContent>
            <SidebarMenu>
              <TooltipProvider delayDuration={400}>
                {CODEX_NAV.map((item) => {
                  const active = isNavActive(item);
                  return (
                    <SidebarMenuItem key={item.key}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <SidebarMenuButton
                            isActive={active}
                            onClick={() => handleNavClick(item)}
                            data-testid={`nav-${item.key}`}
                            className="font-mono text-[11px] tracking-wider transition-all duration-200 rounded-sm my-0.5"
                            style={active ? {
                              borderLeft: "2px solid rgba(207,164,92,0.80)",
                              background: "linear-gradient(90deg, rgba(207,164,92,0.10) 0%, rgba(207,164,92,0.02) 100%)",
                              color: "rgba(207,164,92,0.92)",
                              paddingLeft: "10px",
                            } : {
                              borderLeft: "2px solid transparent",
                              color: "rgba(207,164,92,0.40)",
                              paddingLeft: "10px",
                            }}
                          >
                            <item.icon className="w-3.5 h-3.5 shrink-0" style={active ? { color: "rgba(207,164,92,0.85)" } : { color: "rgba(207,164,92,0.30)" }} />
                            <span className="uppercase tracking-[0.12em] text-[11px] font-semibold">{item.label}</span>
                          </SidebarMenuButton>
                        </TooltipTrigger>
                        <TooltipContent side="right" className="font-mono text-[11px] bg-[#080b10]" style={{ borderColor: "rgba(207,164,92,0.12)", color: "rgba(207,164,92,0.60)" }}>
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

      <SidebarFooter style={{ borderTop: "1px solid rgba(207,164,92,0.10)", padding: "10px 12px 12px" }}>
        <div className="flex flex-col gap-0.5">
          <SessionStatusStrip />

          <div className="flex items-center justify-between mb-1.5 mt-1">
            <span className="text-[9px] font-mono font-medium uppercase tracking-[0.22em]" style={{ color: "rgba(207,164,92,0.30)" }}>Status</span>
            <div className="flex items-center gap-1.5">
              <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "rgba(207,164,92,0.80)", boxShadow: "0 0 5px rgba(207,164,92,0.55)" }} />
              <span className="text-[9px] font-mono font-semibold" style={{ color: "rgba(207,164,92,0.55)" }}>Ready</span>
            </div>
          </div>
          <div className="h-px mb-1" style={{ background: "rgba(207,164,92,0.07)" }} />
          <button
            data-testid="button-request-api-access"
            onClick={onApiAccessClick}
            aria-label="Request API access"
            className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2 rounded-sm transition-colors duration-200"
            style={{ color: "rgba(207,164,92,0.45)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(207,164,92,0.80)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(207,164,92,0.45)")}
          >
            <Terminal className="w-3 h-3" />
            <span>API Access</span>
          </button>
          {onOpenShortcuts && (
            <KeyboardShortcutsHint onClick={onOpenShortcuts} />
          )}
          <RecentSessionsPopover accessToken={accessToken ?? null} maxUses={maxUses ?? null} />
          <button
            data-testid="link-admin-access"
            onClick={() => setLocation("/admin")}
            aria-label="Admin access panel"
            className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2 rounded-sm transition-colors duration-200"
            style={{ color: "rgba(207,164,92,0.45)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(207,164,92,0.80)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(207,164,92,0.45)")}
          >
            <KeyRound className="w-3 h-3" />
            <span>Admin Access</span>
          </button>
          {isAuthenticated && (
            <>
              <div className="h-px my-0.5" style={{ background: "rgba(207,164,92,0.07)" }} />
              <button
                data-testid="link-my-profile"
                onClick={() => setLocation("/profile")}
                aria-label="View your profile"
                className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2 rounded-sm transition-colors duration-200"
                style={{ color: "rgba(207,164,92,0.45)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(207,164,92,0.80)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(207,164,92,0.45)")}
              >
                <History className="w-3 h-3" />
                <span>Profile</span>
              </button>
              <button
                data-testid="button-logout"
                onClick={onLogout}
                aria-label="Log out of your session"
                className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2 rounded-sm transition-colors duration-200"
                style={{ color: "rgba(220,80,80,0.42)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(220,80,80,0.80)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(220,80,80,0.42)")}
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
