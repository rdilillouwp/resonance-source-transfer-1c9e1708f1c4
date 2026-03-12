import wolfMaskPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";
import { Link, useLocation } from "wouter";
import { Activity, List, Terminal, LogOut, Zap, Key, Settings, DollarSign, Globe, Layers, Cpu, Shield } from "lucide-react";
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

const navItems = [
  { title: "Dashboard", url: "/", icon: Activity, exact: true },
  { title: "Protocols", url: "/protocols", icon: List },
  { title: "Sessions", url: "/sessions", icon: Terminal },
  { title: "Audit Logs", url: "/audit-logs", icon: Shield },
  { title: "Usage", url: "/usage", icon: DollarSign },
  { title: "Symbol Intelligence", url: "/symbol-intelligence", icon: Layers },
  { title: "Emergence Control", url: "/emergence", icon: Cpu },
  { title: "Runtime Test", url: "/test-run", icon: Zap },
  { title: "Invites", url: "/invites", icon: Key },
  { title: "Settings", url: "/settings", icon: Settings },
];

function handleAdminLogout() {
  localStorage.removeItem("resonance_admin_auth");
  window.location.href = "/";
}

export function AppSidebar() {
  const [location] = useLocation();

  return (
    <Sidebar variant="inset" className="border-r"
      style={{ borderColor: "rgba(207,164,92,0.14)", background: "#070b10" }}>
      <SidebarHeader className="p-0 border-b" style={{ borderColor: "rgba(207,164,92,0.12)" }}>
        <div className="flex items-center gap-3 px-4 py-3"
          style={{ background: "linear-gradient(180deg, #0c1018 0%, #07090e 100%)" }}>
          {/* Wolf mask emblem */}
          <div className="relative shrink-0"
            style={{
              width: 40,
              height: 40,
              borderRadius: "50%",
              overflow: "hidden",
              border: "1.5px solid rgba(207,164,92,0.38)",
              boxShadow: "0 0 16px rgba(207,164,92,0.14), inset 0 0 10px rgba(0,0,0,0.65)",
            }}>
            <img
              src={wolfMaskPath}
              alt="Urban Wolf Protocol"
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "center 18%",
                filter: "brightness(0.80) saturate(0.90)",
              }}
            />
            <div style={{
              position: "absolute", inset: 0, borderRadius: "50%",
              background: "radial-gradient(circle at 50% 50%, transparent 42%, rgba(6,10,15,0.60) 100%)",
              pointerEvents: "none",
            }} />
          </div>
          {/* Header text */}
          <div className="flex flex-col min-w-0">
            <span className="font-orbitron text-[11px] font-bold tracking-[0.16em] leading-tight"
              style={{ color: "rgba(207,164,92,0.96)", textShadow: "0 0 14px rgba(207,164,92,0.28)" }}>
              URBAN WOLF
            </span>
            <span className="font-mono text-[7.5px] tracking-[0.22em] uppercase leading-tight mt-0.5"
              style={{ color: "rgba(207,164,92,0.42)" }}>
              PROTOCOL · RESONANCE
            </span>
          </div>
        </div>
        {/* Ornate accent line */}
        <div style={{
          height: "1px",
          background: "linear-gradient(90deg, transparent 0%, rgba(207,164,92,0.18) 20%, rgba(207,164,92,0.32) 50%, rgba(207,164,92,0.18) 80%, transparent 100%)",
        }} />
      </SidebarHeader>

      <SidebarContent style={{ background: "#070b10" }}>
        <SidebarGroup>
          <SidebarGroupLabel
            className="font-mono mt-4 mb-1 px-4"
            style={{ color: "rgba(207,164,92,0.35)", letterSpacing: "0.22em", fontSize: "9px", textTransform: "uppercase" }}>
            OPERATIONS
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => {
                const isActive = item.exact
                  ? location === item.url
                  : location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton asChild tooltip={item.title} isActive={isActive}>
                      <Link href={item.url}
                        className="flex items-center gap-3 py-2 px-3 transition-all relative"
                        style={{
                          borderLeft: isActive ? "2px solid rgba(207,164,92,0.70)" : "2px solid transparent",
                          background: isActive ? "linear-gradient(90deg, rgba(207,164,92,0.07) 0%, transparent 100%)" : "transparent",
                          color: isActive ? "rgba(207,164,92,0.92)" : "rgba(229,233,240,0.60)",
                        }}>
                        <item.icon className="w-4 h-4 shrink-0 transition-colors"
                          style={{ color: isActive ? "rgba(207,164,92,0.88)" : "rgba(207,164,92,0.40)" }} />
                        <span className="font-medium text-sm">{item.title}</span>
                        {isActive && (
                          <div style={{
                            position: "absolute",
                            left: 0, top: 0, bottom: 0,
                            width: "2px",
                            background: "rgba(207,164,92,0.70)",
                            boxShadow: "0 0 8px rgba(207,164,92,0.50)",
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
      </SidebarContent>

      <SidebarFooter className="p-3 border-t" style={{ borderColor: "rgba(207,164,92,0.10)", background: "#070b10" }}>
        <div className="flex items-center justify-between px-1">
          <div className="font-mono tracking-[0.18em] text-[8px]"
            style={{ color: "rgba(207,164,92,0.32)" }}>
            OPERATOR MODE
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              style={{ color: "rgba(207,164,92,0.38)" }}
              onClick={() => window.open("/", "_blank")}
              title="View user site"
              data-testid="button-view-user-site"
            >
              <Globe className="w-3.5 h-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              style={{ color: "rgba(207,164,92,0.48)" }}
              onClick={handleAdminLogout}
              title="Sign out"
              data-testid="button-admin-logout"
            >
              <LogOut className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}

const mobileNavItems = [
  { title: "Home", url: "/", icon: Activity, exact: true },
  { title: "Sessions", url: "/sessions", icon: Terminal },
  { title: "Audit", url: "/audit-logs", icon: Shield },
  { title: "Usage", url: "/usage", icon: DollarSign },
  { title: "Settings", url: "/settings", icon: Settings },
];

function MobileBottomNav() {
  const [location] = useLocation();
  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 border-t"
      style={{
        background: "linear-gradient(180deg, #0c1018 0%, #080c12 100%)",
        borderColor: "rgba(207,164,92,0.14)",
        boxShadow: "0 -2px 16px rgba(0,0,0,0.60)",
      }}>
      <div className="flex items-center justify-around h-14 px-1">
        {mobileNavItems.map(item => {
          const isActive = item.exact ? location === item.url : location.startsWith(item.url);
          return (
            <Link key={item.url} href={item.url}
              className="flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-md transition-colors"
              style={{
                color: isActive ? "rgba(207,164,92,0.92)" : "rgba(229,233,240,0.40)",
                background: isActive ? "rgba(207,164,92,0.06)" : "transparent",
              }}>
              <item.icon className="w-4 h-4" />
              <span className="text-[8px] font-mono tracking-wide uppercase">{item.title}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "4rem",
  } as React.CSSProperties;

  return (
    <SidebarProvider style={style} defaultOpen={true}>
      <div className="flex h-screen w-full overflow-hidden selection:bg-primary/30"
        style={{ background: "#060a0f" }}>
        <AppSidebar />
        <div className="flex flex-col flex-1 w-full min-w-0">
          <header className="flex h-14 shrink-0 items-center gap-2 px-4 z-10"
            style={{
              background: "linear-gradient(180deg, #0a0e14 0%, #070b10 100%)",
              borderBottom: "1px solid rgba(207,164,92,0.16)",
              boxShadow: "0 1px 0 rgba(207,164,92,0.05), 0 2px 14px rgba(0,0,0,0.55)",
            }}>
            <SidebarTrigger className="hover-elevate active-elevate md:hidden"
              style={{ color: "rgba(207,164,92,0.52)" }} />
            <div className="flex-1" />
            <div className="flex items-center gap-2">
              <div className="w-1.5 h-1.5 rounded-full"
                style={{ background: "#f97316", boxShadow: "0 0 6px rgba(249,115,22,0.75)" }} />
              <span className="font-mono text-[9px] tracking-[0.18em] amber-ember">
                S0: ENFORCED
              </span>
            </div>
          </header>
          <main className="flex-1 overflow-auto p-4 md:p-6 lg:p-8 pb-20 md:pb-8 relative">
            <div className="absolute inset-0 scrollwork-bg pointer-events-none" style={{ opacity: 0.55 }} />
            <div className="max-w-7xl mx-auto relative z-10">
              {children}
            </div>
          </main>
        </div>
        <MobileBottomNav />
      </div>
    </SidebarProvider>
  );
}
