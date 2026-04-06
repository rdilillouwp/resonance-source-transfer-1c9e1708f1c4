import type { Section } from "./types";
import { useLocation } from "wouter";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent,
  SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Activity, Play, Star, Terminal, KeyRound, History, LogOut, BarChart3, BookOpen } from "lucide-react";
import { NAV_ITEMS_DATA } from "@shared/constants";
import { PatentNoticeSidebar } from "@/components/patent-notice";
import { KeyboardShortcutsHint } from "@/components/home/keyboard-shortcuts-sheet";
import { RecentSessionsPopover } from "@/components/home/recent-sessions";

const ICON_MAP: Record<string, typeof Activity> = {
  runtime: Activity,
  execution: Play,
  reviews: Star,
  benchmarks: BarChart3,
};

const EXTERNAL_NAV_KEYS = new Set(["reviews", "benchmarks"]);

export const NAV_ITEMS = NAV_ITEMS_DATA
  .filter(item => !EXTERNAL_NAV_KEYS.has(item.key))
  .map(item => ({
    key: item.key as Section,
    icon: ICON_MAP[item.key] || Activity,
    label: item.label,
    tip: item.tip,
  }));

const EXTERNAL_NAV_ITEMS = NAV_ITEMS_DATA
  .filter(item => EXTERNAL_NAV_KEYS.has(item.key))
  .map(item => ({
    key: item.key,
    icon: ICON_MAP[item.key] || Activity,
    label: item.label,
    tip: item.tip,
    path: item.path,
  }));

export function PublicSidebar({ activeSection, onSelect, onCogClick, onApiAccessClick, isAuthenticated, onLogout, onOpenShortcuts, accessToken, maxUses }: { activeSection: Section; onSelect: (s: Section) => void; onCogClick: () => void; onApiAccessClick: () => void; isAuthenticated: boolean; onLogout: () => void; onOpenShortcuts?: () => void; accessToken?: string | null; maxUses?: number | null }) {
  const [location, setLocation] = useLocation();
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
          aria-label="Return to Resonance home"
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
                RESONANCE
              </span>
              <span className="text-[9px] font-mono tracking-[0.18em] uppercase mt-0.5" style={{ color: "rgba(207,164,92,0.38)" }}>
                Decision Engine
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
                {NAV_ITEMS.map((item) => {
                  const isActive = activeSection === item.key;
                  return (
                    <SidebarMenuItem key={item.key}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <SidebarMenuButton
                            isActive={isActive}
                            onClick={() => onSelect(item.key)}
                            data-testid={`nav-${item.key}`}
                            className="font-mono text-[11px] tracking-wider transition-all duration-200 rounded-sm my-0.5"
                            style={isActive ? {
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
                            <item.icon className="w-3.5 h-3.5 shrink-0" style={isActive ? { color: "rgba(207,164,92,0.85)" } : { color: "rgba(207,164,92,0.30)" }} />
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
                {EXTERNAL_NAV_ITEMS.map((item) => (
                  <SidebarMenuItem key={item.key}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <SidebarMenuButton
                          isActive={false}
                          onClick={() => setLocation(item.path)}
                          data-testid={`nav-${item.key}`}
                          className="font-mono text-[11px] tracking-wider transition-all duration-200 rounded-sm my-0.5"
                          style={{
                            borderLeft: "2px solid transparent",
                            color: "rgba(207,164,92,0.38)",
                            paddingLeft: "10px",
                          }}
                        >
                          <item.icon className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(207,164,92,0.28)" }} />
                          <span className="uppercase tracking-[0.12em] text-[11px] font-semibold">{item.label}</span>
                        </SidebarMenuButton>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="font-mono text-[11px] bg-[#080b10]" style={{ borderColor: "rgba(207,164,92,0.12)", color: "rgba(207,164,92,0.60)" }}>
                        {item.tip}
                      </TooltipContent>
                    </Tooltip>
                  </SidebarMenuItem>
                ))}
                <SidebarMenuItem>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <SidebarMenuButton
                        isActive={location === "/session-history"}
                        onClick={() => setLocation("/session-history")}
                        data-testid="nav-history"
                        className="font-mono text-[11px] tracking-wider transition-all duration-250 rounded-sm my-0.5"
                        style={location === "/session-history" ? {
                          borderLeft: "2px solid rgba(207,164,92,0.70)",
                          color: "rgba(207,164,92,0.85)",
                          paddingLeft: "10px",
                          background: "rgba(207,164,92,0.06)",
                        } : {
                          borderLeft: "2px solid transparent",
                          color: "rgba(207,164,92,0.38)",
                          paddingLeft: "10px",
                        }}
                      >
                        <BookOpen className="w-3.5 h-3.5 shrink-0" style={{ color: location === "/session-history" ? "rgba(207,164,92,0.85)" : "rgba(207,164,92,0.28)" }} />
                        <span className="uppercase tracking-[0.12em] text-[11px] font-semibold">History</span>
                      </SidebarMenuButton>
                    </TooltipTrigger>
                    <TooltipContent side="right" className="font-mono text-[11px] bg-[#080b10]" style={{ borderColor: "rgba(207,164,92,0.12)", color: "rgba(207,164,92,0.60)" }}>
                      View your past analysis sessions
                    </TooltipContent>
                  </Tooltip>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <SidebarMenuButton
                        isActive={location === "/session-analytics"}
                        onClick={() => setLocation("/session-analytics")}
                        data-testid="nav-analytics"
                        className="font-mono text-[11px] tracking-wider transition-all duration-250 rounded-sm my-0.5"
                        style={location === "/session-analytics" ? {
                          borderLeft: "2px solid rgba(207,164,92,0.70)",
                          color: "rgba(207,164,92,0.85)",
                          paddingLeft: "10px",
                          background: "rgba(207,164,92,0.06)",
                        } : {
                          borderLeft: "2px solid transparent",
                          color: "rgba(207,164,92,0.38)",
                          paddingLeft: "10px",
                        }}
                      >
                        <BarChart3 className="w-3.5 h-3.5 shrink-0" style={{ color: location === "/session-analytics" ? "rgba(207,164,92,0.85)" : "rgba(207,164,92,0.28)" }} />
                        <span className="uppercase tracking-[0.12em] text-[11px] font-semibold">Analytics</span>
                      </SidebarMenuButton>
                    </TooltipTrigger>
                    <TooltipContent side="right" className="font-mono text-[11px] bg-[#080b10]" style={{ borderColor: "rgba(207,164,92,0.12)", color: "rgba(207,164,92,0.60)" }}>
                      Convergence, tier breakdown, and insight metrics
                    </TooltipContent>
                  </Tooltip>
                </SidebarMenuItem>
              </TooltipProvider>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter style={{ borderTop: "1px solid rgba(207,164,92,0.10)", padding: "10px 12px 12px" }}>
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between mb-1.5">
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
