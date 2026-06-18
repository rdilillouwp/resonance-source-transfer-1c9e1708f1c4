import type { Section } from "./types";
import { useLocation } from "wouter";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent,
  SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Activity, Play, Star, Terminal, KeyRound, History, LogOut, BarChart3, Tag, LineChart, Brain, ShieldCheck, HelpCircle } from "lucide-react";
import { NAV_ITEMS_DATA } from "@shared/constants";
import { PatentNoticeSidebar } from "@/components/patent-notice";
import { KeyboardShortcutsHint } from "@/components/home/keyboard-shortcuts-sheet";
import { RecentSessionsPopover } from "@/components/home/recent-sessions";

const ICON_MAP: Record<string, typeof Activity> = {
  runtime: Activity,
  execution: Play,
  reviews: Star,
  benchmarks: BarChart3,
  pricing: Tag,
  faq: HelpCircle,
};

const EXTERNAL_NAV_KEYS = new Set(["reviews", "pricing", "faq"]);
const HIDDEN_NAV_KEYS = new Set(["benchmarks"]);

export const NAV_ITEMS = NAV_ITEMS_DATA
  .filter(item => !EXTERNAL_NAV_KEYS.has(item.key) && !HIDDEN_NAV_KEYS.has(item.key))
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
  const [, setLocation] = useLocation();
  return (
    <Sidebar style={{ background: "#060910", borderRight: "1px solid rgba(0,229,255,0.08)" }} className="overflow-hidden">
      <SidebarHeader style={{
        borderBottom: "1px solid rgba(0,229,255,0.15)",
        padding: 0,
        background: "linear-gradient(180deg, #0a1018 0%, #070c14 100%)",
      }}>
        <button
          onClick={onCogClick}
          className="w-full group transition-all duration-300"
          style={{ padding: "16px 16px 14px" }}
          data-testid="button-cog-home"
          title="Return to home"
          aria-label="Return to Resonance home"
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
                Verification layer for AI answers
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
                  const isActive = activeSection === item.key;
                  return (
                    <SidebarMenuItem key={item.key}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <SidebarMenuButton
                            isActive={isActive}
                            onClick={() => onSelect(item.key)}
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
                {EXTERNAL_NAV_ITEMS.map((item) => (
                  <SidebarMenuItem key={item.key}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <SidebarMenuButton
                          isActive={false}
                          onClick={() => setLocation(item.path)}
                          data-testid={`nav-${item.key}`}
                          className="font-mono text-[11px] tracking-wider transition-all duration-250 rounded-sm my-0.5"
                          style={{
                            borderLeft: "2px solid transparent",
                            color: "rgba(229,233,240,0.55)",
                            paddingLeft: "10px",
                          }}
                        >
                          <item.icon className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(0,229,255,0.45)" }} />
                          <span className="uppercase tracking-[0.1em] text-[11px] font-semibold">{item.label}</span>
                        </SidebarMenuButton>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="font-mono text-[11px] border-cyan-500/10 bg-[#0a0f18] text-cyan-200/60">
                        {item.tip}
                      </TooltipContent>
                    </Tooltip>
                  </SidebarMenuItem>
                ))}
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
            onClick={onApiAccessClick}
            aria-label="Request API access"
            className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
            style={{ color: "rgba(0,229,255,0.55)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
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
            className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
            style={{ color: "rgba(0,229,255,0.55)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
          >
            <KeyRound className="w-3 h-3" />
            <span>Admin Access</span>
          </button>
          <button
            data-testid="link-verify"
            onClick={() => setLocation("/verify")}
            aria-label="Verify a session certificate"
            className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
            style={{ color: "rgba(0,229,255,0.55)" }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
          >
            <ShieldCheck className="w-3 h-3" />
            <span>Verify</span>
          </button>
          {isAuthenticated && (
            <>
              <div className="h-px" style={{ background: "rgba(0,229,255,0.08)" }} />
              <button
                data-testid="link-my-profile"
                onClick={() => setLocation("/profile")}
                aria-label="View your profile"
                className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
                style={{ color: "rgba(0,229,255,0.55)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
              >
                <History className="w-3 h-3" />
                <span>Profile</span>
              </button>
              <button
                data-testid="link-history"
                onClick={() => setLocation("/history")}
                aria-label="View your session history"
                className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
                style={{ color: "rgba(0,229,255,0.55)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
              >
                <History className="w-3 h-3" />
                <span>History</span>
              </button>
              <button
                data-testid="link-analytics"
                onClick={() => setLocation("/analytics")}
                aria-label="View your analytics"
                className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
                style={{ color: "rgba(0,229,255,0.55)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
              >
                <LineChart className="w-3 h-3" />
                <span>Analytics</span>
              </button>
              <button
                data-testid="link-memory"
                onClick={() => setLocation("/memory")}
                aria-label="Manage your memory context"
                className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-2.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
                style={{ color: "rgba(0,229,255,0.55)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
              >
                <Brain className="w-3 h-3" />
                <span>Memory</span>
              </button>
              <button
                data-testid="button-logout"
                onClick={onLogout}
                aria-label="Log out of your session"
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
