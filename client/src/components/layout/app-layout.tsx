import wolfMaskPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";
import { Link, useLocation } from "wouter";
import { useState, useEffect, useRef } from "react";
import { Activity, Terminal, LogOut, Settings, ChevronRight, MoreHorizontal, X, TrendingUp, ArrowLeft, CreditCard, Inbox, Info, Brain, Download, Trophy, Gauge, FlaskConical, Flag, ShieldCheck, ShieldOff, MailWarning, ScrollText, Radio } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { AdminSearch } from "@/components/admin-search";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  SidebarHeader,
  SidebarFooter,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PatentNoticeSidebar } from "@/components/patent-notice";
import { SmtpDisabledBanner } from "@/components/smtp-disabled-banner";
import { useKeyboardOpen } from "@/hooks/use-keyboard-open";
import type { LucideIcon } from "lucide-react";

interface NavItem {
  title: string;
  subtitle: string;
  url: string;
  icon: LucideIcon;
  exact?: boolean;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const navGroups: NavGroup[] = [
  {
    label: "OVERVIEW",
    items: [
      { title: "Dashboard", subtitle: "System health and recent activity", url: "/", icon: Activity, exact: true },
    ],
  },
  {
    label: "OPERATIONS",
    items: [
      { title: "Sessions", subtitle: "All runs and activity log", url: "/sessions", icon: Terminal },
      { title: "Cost & Speed", subtitle: "Token costs, latency, and savings", url: "/operations", icon: Gauge },
      { title: "Resolver Telemetry", subtitle: "Final-answer resolver counters and source distribution", url: "/resolver-telemetry", icon: Radio },
    ],
  },
  {
    label: "ANALYSIS",
    items: [
      { title: "Analytics", subtitle: "Usage trends and comparisons", url: "/insights", icon: TrendingUp },
      { title: "Intelligence", subtitle: "Patterns, symbols, and evidence", url: "/intelligence", icon: Brain },
      { title: "Downloads", subtitle: "Reports and exports", url: "/downloads", icon: Download },
      { title: "Benchmarks", subtitle: "Curated comparison scoring", url: "/benchmarks", icon: Trophy },
      { title: "Live Evaluation", subtitle: "17-persona system evaluation runner", url: "/evaluation", icon: FlaskConical },
      { title: "IP Assessment", subtitle: "IP valuation and acquisition analysis", url: "/ip-assessment", icon: ShieldCheck },
      { title: "ADES Monitor", subtitle: "Withhold patterns and repeat-abuse alerts", url: "/ades-monitor", icon: ShieldOff },
      { title: "Patent Panel", subtitle: "Patent documents and change impact log", url: "/patent", icon: ScrollText },
    ],
  },
  {
    label: "ADMIN",
    items: [
      { title: "People & Access", subtitle: "Who has access and who's requesting it", url: "/requests", icon: Inbox },
      { title: "Issue Reports", subtitle: "User-submitted issues and investigation queue", url: "/reports", icon: Flag },
      { title: "Billing", subtitle: "Credits, API keys, and costs", url: "/billing", icon: CreditCard },
      { title: "Settings", subtitle: "Configuration, run rules, and protection", url: "/settings", icon: Settings },
    ],
  },
];

const allNavItems: NavItem[] = navGroups.flatMap(g => g.items);

const hiddenNavItems: NavItem[] = [
  { title: "Session Runner", subtitle: "Run details", url: "/sessions/", icon: Terminal },
];

const allNavItemsWithHidden: NavItem[] = [...allNavItems, ...hiddenNavItems];

function handleAdminLogout() {
  const match = document.cookie.match(/(?:^|;\s*)resonance_csrf=([^;]*)/);
  const csrf = match ? decodeURIComponent(match[1]) : undefined;
  fetch("/api/admin/logout", { method: "POST", headers: csrf ? { "x-csrf-token": csrf } : {}, credentials: "include" }).finally(() => {
    window.location.href = "/";
  });
}

const DEEP_ROUTE_PATTERNS: { pattern: RegExp; build: (m: RegExpMatchArray) => { label: string; path: string }[] }[] = [
  {
    pattern: /^\/sessions\/(\d+)\/bundle$/,
    build: (m) => [
      { label: "Sessions", path: "/sessions" },
      { label: `Run #${m[1]}`, path: `/sessions/${m[1]}` },
      { label: "Output Bundle", path: m.input! },
    ],
  },
  {
    pattern: /^\/sessions\/(\d+)$/,
    build: (m) => [
      { label: "Sessions", path: "/sessions" },
      { label: `Run #${m[1]}`, path: m.input! },
    ],
  },
  {
    pattern: /^\/test-run$/,
    build: () => [
      { label: "Sessions", path: "/sessions" },
      { label: "Test Run", path: "/test-run" },
    ],
  },
  {
    pattern: /^\/insights(#\w+)?$/,
    build: () => [{ label: "Analytics", path: "/insights" }],
  },
  {
    pattern: /^\/intelligence(#\w+)?$/,
    build: () => [{ label: "Intelligence", path: "/intelligence" }],
  },
  {
    pattern: /^\/requests(#\w+)?$/,
    build: () => [{ label: "People & Access", path: "/requests" }],
  },
  {
    pattern: /^\/billing(#\w+)?$/,
    build: () => [{ label: "Billing", path: "/billing" }],
  },
  {
    pattern: /^\/settings(#\w+)?$/,
    build: () => [{ label: "Settings", path: "/settings" }],
  },
];

function getBreadcrumb(location: string): { label: string; path: string }[] {
  const crumbs: { label: string; path: string }[] = [{ label: "Admin", path: "/" }];

  for (const route of DEEP_ROUTE_PATTERNS) {
    const m = location.match(route.pattern);
    if (m) {
      crumbs.push(...route.build(m));
      return crumbs;
    }
  }

  const item = allNavItemsWithHidden.find(i => i.exact ? location === i.url : location.startsWith(i.url));
  if (item && !item.exact) {
    crumbs.push({ label: item.title, path: item.url });
    const segments = location.replace(item.url, "").split("/").filter(Boolean);
    if (segments.length > 0) {
      const label = segments.map(s => /^\d+$/.test(s) ? `#${s}` : s.replace(/-/g, " ")).join(" / ");
      crumbs.push({ label, path: location });
    }
  } else if (item && item.exact && location !== "/") {
    crumbs.push({ label: item.title, path: item.url });
  }
  return crumbs;
}

export function AppSidebar() {
  const [location] = useLocation();

  return (
    <Sidebar variant="inset" className="border-r"
      style={{ borderColor: "rgba(0,229,255,0.14)", background: "#071014" }}>
      <SidebarHeader className="p-0 border-b" style={{ borderColor: "rgba(0,229,255,0.12)" }}>
        <div className="flex flex-col items-center gap-2 px-4 py-4"
          style={{ background: "linear-gradient(180deg, #0c1018 0%, #071014 100%)" }}>
          <a
            href="/"
            className="relative shrink-0 cursor-pointer transition-opacity hover:opacity-80"
            data-testid="link-wolf-icon-home"
            title="Back to home"
            aria-label="Back to home"
            style={{
              width: 56,
              height: 56,
              borderRadius: "50%",
              overflow: "hidden",
              border: "1.5px solid rgba(0,229,255,0.38)",
              boxShadow: "0 0 16px rgba(0,229,255,0.14), inset 0 0 10px rgba(0,0,0,0.65)",
              display: "block",
            }}>
            <img
              src={wolfMaskPath}
              alt="Urban Wolf Protocol"
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "center 25%",
                filter: "brightness(0.80) saturate(0.90)",
              }}
            />
            <div style={{
              position: "absolute", inset: 0, borderRadius: "50%",
              background: "radial-gradient(circle at 50% 50%, transparent 42%, rgba(6,10,15,0.60) 100%)",
              pointerEvents: "none",
            }} />
          </a>
          <div className="flex flex-col items-center min-w-0">
            <span className="font-orbitron text-xs font-bold tracking-[0.16em] leading-tight"
              style={{ color: "rgba(0,229,255,0.96)", textShadow: "0 0 14px rgba(0,229,255,0.28)" }}>
              URBAN WOLF
            </span>
            <span className="font-mono text-[10px] tracking-[0.22em] uppercase leading-tight mt-0.5"
              style={{ color: "rgba(0,229,255,0.42)" }}>
              PROTOCOL · RESONANCE
            </span>
          </div>
        </div>
        <div style={{
          height: "1px",
          background: "linear-gradient(90deg, transparent 0%, rgba(0,229,255,0.18) 20%, rgba(0,229,255,0.32) 50%, rgba(0,229,255,0.18) 80%, transparent 100%)",
        }} />
      </SidebarHeader>

      <SidebarContent style={{ background: "#071014" }}>
        {navGroups.map((group, gi) => (
          <SidebarGroup key={group.label}>
            {gi > 0 && (
              <div className="mx-4 mb-1" style={{
                height: "1px",
                background: "linear-gradient(90deg, transparent 0%, rgba(0,229,255,0.12) 30%, rgba(0,229,255,0.20) 50%, rgba(0,229,255,0.12) 70%, transparent 100%)",
              }} />
            )}
            <SidebarGroupLabel
              className={`font-mono px-4 ${gi === 0 ? "mt-4" : "mt-2"} mb-1`}
              style={{ color: "rgba(0,229,255,0.35)", letterSpacing: "0.22em", fontSize: "12px", textTransform: "uppercase" }}>
              {group.label}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const isActive = item.exact
                    ? location === item.url
                    : location.startsWith(item.url);
                  return (
                    <SidebarMenuItem key={item.title}>
                      <SidebarMenuButton asChild tooltip={item.title} isActive={isActive}>
                        <Link href={item.url}
                          className="flex items-center gap-3 py-2 px-3 transition-all relative"
                          style={{
                            borderLeft: isActive ? "2px solid rgba(0,229,255,0.70)" : "2px solid transparent",
                            background: isActive ? "linear-gradient(90deg, rgba(0,229,255,0.07) 0%, transparent 100%)" : "transparent",
                            color: isActive ? "rgba(0,229,255,0.92)" : "rgba(229,233,240,0.60)",
                          }}>
                          <item.icon className="w-4 h-4 shrink-0 transition-colors"
                            style={{ color: isActive ? "rgba(0,229,255,0.88)" : "rgba(0,229,255,0.40)" }} />
                          <div className="flex flex-col min-w-0">
                            <span className="font-medium text-sm">{item.title}</span>
                            {item.subtitle && <span className="block text-xs font-mono text-white/55 leading-tight truncate">{item.subtitle}</span>}
                          </div>
                          {isActive && (
                            <div style={{
                              position: "absolute",
                              left: 0, top: 0, bottom: 0,
                              width: "2px",
                              background: "rgba(0,229,255,0.70)",
                              boxShadow: "0 0 8px rgba(0,229,255,0.50)",
                            }} />
                          )}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="p-3 border-t" style={{ borderColor: "rgba(0,229,255,0.10)", background: "#071014" }}>
        <div className="flex items-center justify-between px-1">
          <div className="font-mono tracking-[0.18em] text-xs"
            style={{ color: "rgba(0,229,255,0.32)" }}>
            OPERATOR MODE
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              className="h-7 px-2 gap-1.5 text-xs font-mono tracking-wide uppercase"
              style={{ color: "rgba(0,229,255,0.45)" }}
              onClick={() => { window.location.href = "/"; }}
              title="Back to Site"
              data-testid="button-back-to-site"
            >
              <ArrowLeft className="w-3 h-3" />
              Site
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              style={{ color: "rgba(0,229,255,0.48)" }}
              onClick={handleAdminLogout}
              title="Sign out"
              data-testid="button-admin-logout"
            >
              <LogOut className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
        <PatentNoticeSidebar />
      </SidebarFooter>
    </Sidebar>
  );
}

const mobileNavItems = [
  { title: "Home", subtitle: "Dashboard", url: "/", icon: Activity, exact: true },
  { title: "Sessions", subtitle: "All runs", url: "/sessions", icon: Terminal },
  { title: "Analytics", subtitle: "Trends", url: "/insights", icon: TrendingUp },
  { title: "Intel", subtitle: "Patterns", url: "/intelligence", icon: Brain },
];

const moreNavItems = allNavItemsWithHidden.filter(
  i => !mobileNavItems.some(m => m.url === i.url)
);

function MobileBottomNav() {
  const [location] = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const keyboardOpen = useKeyboardOpen();

  return (
    <>
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-[60]" onClick={() => setMoreOpen(false)}>
          <div className="absolute inset-0 bg-black/60" />
          <div className="absolute bottom-14 left-0 right-0 rounded-t-xl p-3 space-y-1 overflow-y-auto"
            style={{
              background: "linear-gradient(180deg, #0e1420 0%, #080c12 100%)",
              borderTop: "1px solid rgba(0,229,255,0.18)",
              maxHeight: "calc(100dvh - 4rem)",
            }}
            onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-3 pb-2">
              <span className="font-mono text-xs tracking-[0.18em] uppercase" style={{ color: "rgba(0,229,255,0.45)" }}>
                MORE PAGES
              </span>
              <button onClick={() => setMoreOpen(false)} className="p-1 rounded" style={{ color: "rgba(0,229,255,0.50)" }}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <a
              href="/"
              onClick={() => setMoreOpen(false)}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors"
              data-testid="mobile-more-back-to-site"
              style={{
                color: "rgba(0,229,255,0.75)",
                background: "rgba(0,229,255,0.06)",
                borderBottom: "1px solid rgba(0,229,255,0.10)",
                marginBottom: "4px",
              }}>
              <ArrowLeft className="w-4 h-4" style={{ color: "rgba(0,229,255,0.55)" }} />
              <span className="text-sm font-medium">Back to Site</span>
            </a>
            {moreNavItems.map(item => {
              const isActive = item.exact ? location === item.url : location.startsWith(item.url);
              return (
                <Link key={item.url} href={item.url}
                  onClick={() => setMoreOpen(false)}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors"
                  data-testid={`mobile-more-${item.title.toLowerCase().replace(/\s+/g, "-")}`}
                  style={{
                    color: isActive ? "rgba(0,229,255,0.92)" : "rgba(229,233,240,0.65)",
                    background: isActive ? "rgba(0,229,255,0.08)" : "transparent",
                  }}>
                  <item.icon className="w-4 h-4" style={{ color: isActive ? "rgba(0,229,255,0.80)" : "rgba(0,229,255,0.35)" }} />
                  <div className="flex flex-col min-w-0">
                    <span className="text-sm font-medium">{item.title}</span>
                    <span className="text-xs font-mono leading-tight mt-0.5"
                      style={{ color: isActive ? "rgba(0,229,255,0.50)" : "rgba(229,233,240,0.28)" }}>
                      {item.subtitle}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 border-t transition-transform duration-200"
        data-keyboard-hidden={keyboardOpen || undefined}
        aria-hidden={keyboardOpen || undefined}
        style={{
          background: "linear-gradient(180deg, #0c1018 0%, #080c12 100%)",
          borderColor: "rgba(0,229,255,0.14)",
          boxShadow: "0 -2px 16px rgba(0,0,0,0.60)",
          ...(keyboardOpen ? { transform: "translateY(100%)" } : {}),
        }}>
        <div className="flex items-center justify-around h-14 px-1">
          {mobileNavItems.map(item => {
            const isActive = item.exact ? location === item.url : location.startsWith(item.url);
            return (
              <Link key={item.url} href={item.url}
                className="flex flex-col items-center justify-center gap-0 px-1.5 py-1 rounded-md transition-colors"
                style={{
                  color: isActive ? "rgba(0,229,255,0.92)" : "rgba(229,233,240,0.65)",
                  background: isActive ? "rgba(0,229,255,0.06)" : "transparent",
                }}>
                <item.icon className="w-3.5 h-3.5" />
                <span className="text-[10px] sm:text-[12px] font-mono tracking-wide uppercase leading-tight mt-0.5 truncate max-w-[60px] sm:max-w-none text-center">{item.title}</span>
                <span className="text-[9px] sm:text-xs font-mono leading-tight truncate max-w-[60px] sm:max-w-none text-center"
                  style={{ color: isActive ? "rgba(0,229,255,0.45)" : "rgba(229,233,240,0.22)" }}>
                  {item.subtitle}
                </span>
              </Link>
            );
          })}
          <button
            onClick={() => setMoreOpen(o => !o)}
            className="flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-md transition-colors"
            data-testid="button-mobile-more"
            style={{
              color: moreOpen ? "rgba(0,229,255,0.92)" : "rgba(229,233,240,0.65)",
              background: moreOpen ? "rgba(0,229,255,0.06)" : "transparent",
            }}>
            <MoreHorizontal className="w-4 h-4" />
            <span className="text-xs font-mono tracking-wide uppercase">More</span>
          </button>
        </div>
      </nav>
    </>
  );
}

function useIOSScrollToTop(mainRef: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (!isIOS) return;

    const spacer = document.createElement("div");
    spacer.style.height = "1px";
    spacer.style.width = "1px";
    spacer.style.position = "absolute";
    spacer.style.top = "100vh";
    spacer.style.pointerEvents = "none";
    spacer.style.visibility = "hidden";
    document.body.appendChild(spacer);

    const prevHtmlOverflow = document.documentElement.style.overflowY;
    const prevBodyOverflow = document.body.style.overflowY;
    document.documentElement.style.overflowY = "auto";
    document.body.style.overflowY = "auto";

    const handleScroll = () => {
      if (window.scrollY === 0 && mainRef.current && mainRef.current.scrollTop > 0) {
        mainRef.current.scrollTo({ top: 0, behavior: "smooth" });
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      spacer.remove();
      document.documentElement.style.overflowY = prevHtmlOverflow;
      document.body.style.overflowY = prevBodyOverflow;
    };
  }, [mainRef]);
}

interface HealthResponse {
  status?: string;
  services?: { smtp?: { configured?: boolean; status?: string; impact?: string | null } };
}

function AdminHealthBadge() {
  const { data } = useQuery<HealthResponse>({
    queryKey: ["/v1/health"],
    queryFn: async () => {
      const res = await fetch("/v1/health");
      if (!res.ok) throw new Error("health check failed");
      return res.json();
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
    retry: false,
  });

  const smtp = data?.services?.smtp;
  const smtpDown = smtp?.configured === false;
  const overallDegraded = data?.status === "degraded" || smtpDown;

  const dotColor = overallDegraded ? "#f59e0b" : "#22c55e";
  const dotGlow = overallDegraded ? "rgba(245,158,11,0.65)" : "rgba(34,197,94,0.55)";
  const label = overallDegraded ? "DEGRADED" : "SYSTEM ACTIVE";

  return (
    <div className="flex items-center gap-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="flex items-center gap-2 cursor-help" data-testid="status-system-active">
            <div className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ background: dotColor, boxShadow: `0 0 6px ${dotGlow}` }} />
            <span className="hidden sm:inline font-mono text-xs tracking-[0.18em] whitespace-nowrap"
              style={{ color: overallDegraded ? "rgba(245,158,11,0.95)" : undefined }}>
              {smtpDown ? (
                <span className="inline-flex items-center gap-1">
                  <MailWarning className="w-3 h-3" />
                  {label}
                </span>
              ) : label}
            </span>
            <Info className="w-3 h-3 shrink-0" style={{ color: "rgba(0,229,255,0.30)" }} />
          </div>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-[min(320px,90vw)] text-xs"
          style={{ background: "#1a1a2e", border: "1px solid rgba(0,229,255,0.20)", color: "rgba(229,233,240,0.85)" }}>
          {overallDegraded ? (
            <>
              <p className="font-medium mb-1" style={{ color: "rgba(245,158,11,0.95)" }} data-testid="text-admin-health-tooltip-title">
                System Degraded
              </p>
              {smtpDown && (
                <p style={{ color: "rgba(229,233,240,0.75)" }} data-testid="text-admin-health-smtp-impact">
                  SMTP is not configured. {smtp?.impact ?? "Completion, start, stuck-session, and clarification emails will not be sent."} Per-skip rows are logged as <code>email_send_skipped</code> in audit logs.
                </p>
              )}
            </>
          ) : (
            <>
              <p className="font-medium mb-1" style={{ color: "rgba(0,229,255,0.90)" }}>All Checks Running</p>
              <p style={{ color: "rgba(229,233,240,0.65)" }}>All quality checks are running at the highest level. Sessions are actively monitored and will be stopped automatically if rules are violated.</p>
            </>
          )}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const breadcrumbs = getBreadcrumb(location);
  const mainRef = useRef<HTMLElement>(null);
  useIOSScrollToTop(mainRef);
  const style = {
    "--sidebar-width": "17rem",
    "--sidebar-width-icon": "4rem",
  } as React.CSSProperties;

  return (
    <TooltipProvider>
      <SidebarProvider style={style} defaultOpen={true}>
        <div className="flex h-screen min-h-screen h-screen-safe w-full selection:bg-primary/30"
          style={{ background: "#060d14" }}>
          <AppSidebar />
          <div className="flex flex-col flex-1 w-full min-w-0">
            <header className="flex h-14 shrink-0 items-center gap-2 px-4 z-10"
              style={{
                background: "linear-gradient(180deg, #0a0e14 0%, #071014 100%)",
                borderBottom: "1px solid rgba(0,229,255,0.16)",
                boxShadow: "0 1px 0 rgba(0,229,255,0.05), 0 2px 14px rgba(0,0,0,0.55)",
              }}>
              <SidebarTrigger className="hover-elevate active-elevate md:hidden"
                style={{ color: "rgba(0,229,255,0.52)" }} />
              <div className="hidden md:flex items-center gap-1.5 ml-2" data-testid="breadcrumb-nav">
                {breadcrumbs.map((crumb, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    {i > 0 && <ChevronRight className="w-3 h-3" style={{ color: "rgba(0,229,255,0.25)" }} />}
                    {i < breadcrumbs.length - 1 ? (
                      <Link href={crumb.path}
                        className="font-mono text-xs tracking-[0.12em] uppercase transition-colors hover:underline"
                        style={{ color: "rgba(0,229,255,0.45)" }}>
                        {crumb.label}
                      </Link>
                    ) : (
                      <span className="font-mono text-xs tracking-[0.12em] uppercase"
                        style={{ color: "rgba(0,229,255,0.75)" }}>
                        {crumb.label}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex-1" />
              <AdminSearch />
              <AdminHealthBadge />
            </header>
            <SmtpDisabledBanner />
            <main ref={mainRef} className="flex-1 overflow-auto p-4 md:p-6 lg:p-8 pb-20 md:pb-8 relative">
              <div className="absolute inset-0 scrollwork-bg pointer-events-none" style={{ opacity: 0.55 }} />
              <div className="max-w-7xl mx-auto relative z-10">
                {children}
              </div>
            </main>
          </div>
          <MobileBottomNav />
        </div>
      </SidebarProvider>
    </TooltipProvider>
  );
}
