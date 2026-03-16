import { Switch, Route, useLocation } from "wouter";
import { useState, useEffect } from "react";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

import { AppLayout } from "@/components/layout/app-layout";
import { AdminGuard } from "@/components/admin-guard";
import PublicHome from "@/pages/public/home";
import SessionView from "@/pages/public/session-view";
import ProfilePage from "@/pages/public/profile";
import PricingPage from "@/pages/public/pricing";
import TermsPage from "@/pages/public/terms";
import Dashboard from "@/pages/dashboard";
import Sessions from "@/pages/sessions";
import SessionRunner from "@/pages/session-runner";
import AuditLogs from "@/pages/audit-logs";
import TestRun from "@/pages/test-run";
import AdminInvites from "@/pages/admin/invites";
import AdminSettings from "@/pages/admin/settings";
import AdminUsage from "@/pages/admin/usage";
import OutputBundle from "@/pages/admin/output-bundle";
import AdminAnalytics from "@/pages/admin/analytics";
import IntelligenceHub from "@/pages/admin/intelligence-hub";
import BillingHub from "@/pages/admin/billing-hub";
import RequestsHub from "@/pages/admin/requests-hub";
import Protocols from "@/pages/protocols";
import ExplainIt from "@/pages/admin/explain-it";
import ForensicAudit from "@/pages/admin/forensic-audit";

function AdminPanel() {
  return (
    <AdminGuard>
      <AppLayout>
        <Switch>
          <Route path="/" component={Dashboard} />
          <Route path="/sessions" component={Sessions} />
          <Route path="/sessions/:id/bundle" component={OutputBundle} />
          <Route path="/sessions/:id" component={SessionRunner} />
          <Route path="/audit-logs" component={AuditLogs} />
          <Route path="/protocols" component={Protocols} />
          <Route path="/analytics" component={AdminAnalytics} />
          <Route path="/intelligence" component={IntelligenceHub} />
          <Route path="/explain" component={ExplainIt} />
          <Route path="/billing" component={BillingHub} />
          <Route path="/requests" component={RequestsHub} />
          <Route path="/forensic-audit" component={ForensicAudit} />
          <Route path="/invites" component={AdminInvites} />
          <Route path="/usage" component={AdminUsage} />
          <Route path="/test-run" component={TestRun} />
          <Route path="/settings" component={AdminSettings} />
          <Route component={NotFound} />
        </Switch>
      </AppLayout>
    </AdminGuard>
  );
}

function AdminFloatingNav() {
  const [location, setLocation] = useLocation();
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      try {
        const res = await fetch("/api/admin/check", { credentials: "include" });
        if (cancelled) return;
        if (res.ok) {
          const data = await res.json();
          setIsAdmin(!!data.authenticated);
        }
      } catch { }
    }
    check();
    const interval = setInterval(check, 5000);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  const isPublicPage = !location.startsWith("/admin");
  if (!isAdmin || !isPublicPage) return null;

  return (
    <button
      data-testid="button-admin-nav"
      onClick={() => setLocation("/admin")}
      className="fixed top-3 right-3 z-50 flex items-center gap-1.5 px-3 py-1.5 rounded-md font-mono text-[10px] tracking-wider uppercase transition-all hover:scale-105"
      style={{
        background: "rgba(0,229,255,0.12)",
        border: "1px solid rgba(0,229,255,0.25)",
        color: "rgba(0,229,255,0.75)",
        boxShadow: "0 0 12px rgba(0,229,255,0.08)",
        backdropFilter: "blur(8px)",
      }}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
      </svg>
      ADMIN
    </button>
  );
}

function AppRouter() {
  return (
    <>
      <AdminFloatingNav />
      <Switch>
        <Route path="/" component={PublicHome} />
        <Route path="/pricing" component={PricingPage} />
        <Route path="/terms" component={TermsPage} />
        <Route path="/profile" component={ProfilePage} />
        <Route path="/session/:id/view" component={SessionView} />
        <Route path="/admin" nest component={AdminPanel} />
        <Route component={NotFound} />
      </Switch>
    </>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <AppRouter />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
