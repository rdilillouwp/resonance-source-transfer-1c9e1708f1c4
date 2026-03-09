import { Link, useLocation } from "wouter";
import { Shield, Activity, List, Terminal, LogOut, Zap, Key, Settings, DollarSign, Globe, Layers, Cpu } from "lucide-react";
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
    <Sidebar variant="inset" className="border-r border-border/50">
      <SidebarHeader className="p-4 flex items-center justify-start gap-3 border-b border-border/50">
        <div className="w-8 h-8 rounded-lg bg-primary/20 border border-primary/50 flex items-center justify-center text-primary shadow-[0_0_15px_rgba(59,130,246,0.3)]">
          <Shield className="w-4 h-4" />
        </div>
        <div className="flex flex-col">
          <span className="font-bold tracking-wider text-sm">RESONANCE</span>
          <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest leading-none">Control Panel</span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel className="text-xs font-mono text-muted-foreground mt-4 mb-2">OPERATIONS</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => {
                const isActive = item.exact
                  ? location === item.url
                  : location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton asChild tooltip={item.title} isActive={isActive}>
                      <Link href={item.url} className="flex items-center gap-3 py-2 transition-all">
                        <item.icon className="w-4 h-4" />
                        <span className="font-medium">{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="p-3 border-t border-border/30">
        <div className="flex items-center justify-between px-2">
          <div className="text-[10px] font-mono text-muted-foreground/50">OPERATOR MODE</div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground/60 hover:text-foreground"
              onClick={() => window.open("/", "_blank")}
              title="View user site"
              data-testid="button-view-user-site"
            >
              <Globe className="w-3.5 h-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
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

export function AppLayout({ children }: { children: React.ReactNode }) {
  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "4rem",
  } as React.CSSProperties;

  return (
    <SidebarProvider style={style}>
      <div className="flex h-screen w-full bg-background overflow-hidden selection:bg-primary/30">
        <AppSidebar />
        <div className="flex flex-col flex-1 w-full min-w-0">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border/50 bg-background/50 backdrop-blur-md px-4 z-10">
            <SidebarTrigger className="hover-elevate active-elevate" />
            <div className="flex-1" />
            <div className="flex items-center gap-2 text-[10px] font-mono text-muted-foreground/50">
              <div className="w-1.5 h-1.5 rounded-full bg-green-500" />
              <span>S0: ENFORCED</span>
            </div>
          </header>
          <main className="flex-1 overflow-auto p-4 md:p-6 lg:p-8 relative">
            <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808008_1px,transparent_1px),linear-gradient(to_bottom,#80808008_1px,transparent_1px)] bg-[size:24px_24px] pointer-events-none" />
            <div className="max-w-7xl mx-auto relative z-10">
              {children}
            </div>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
