import { Switch, Route, useLocation } from "wouter";
import { useState, useEffect, lazy, Suspense } from "react";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ErrorBoundary } from "@/components/error-boundary";
import { Skeleton } from "@/components/ui/skeleton";
import NotFound from "@/pages/not-found";

import { AppLayout } from "@/components/layout/app-layout";
import { AdminGuard } from "@/components/admin-guard";

const PublicHome = lazy(() => import("@/pages/public/home"));
const SessionView = lazy(() => import("@/pages/public/session-view"));
const ProfilePage = lazy(() => import("@/pages/public/profile"));
const PricingPage = lazy(() => import("@/pages/public/pricing"));
const TermsPage = lazy(() => import("@/pages/public/terms"));
const ReviewsPage = lazy(() => import("@/pages/public/reviews"));

const Dashboard = lazy(() => import("@/pages/dashboard"));
const Sessions = lazy(() => import("@/pages/sessions"));
const SessionRunner = lazy(() => import("@/pages/session-runner"));
const AuditLogs = lazy(() => import("@/pages/audit-logs"));
const TestRun = lazy(() => import("@/pages/test-run"));
const adminChunk = () => import("@/pages/admin/chunk");
const AdminInvites = lazy(() => adminChunk().then(m => ({ default: m.AdminInvites })));
const AdminSettings = lazy(() => adminChunk().then(m => ({ default: m.AdminSettings })));
const AdminUsage = lazy(() => adminChunk().then(m => ({ default: m.AdminUsage })));
const OutputBundle = lazy(() => adminChunk().then(m => ({ default: m.OutputBundle })));
const AdminAnalytics = lazy(() => adminChunk().then(m => ({ default: m.AdminAnalytics })));
const IntelligenceHub = lazy(() => adminChunk().then(m => ({ default: m.IntelligenceHub })));
const BillingHub = lazy(() => adminChunk().then(m => ({ default: m.BillingHub })));
const RequestsHub = lazy(() => adminChunk().then(m => ({ default: m.RequestsHub })));
const Protocols = lazy(() => adminChunk().then(m => ({ default: m.Protocols })));
const ExplainIt = lazy(() => adminChunk().then(m => ({ default: m.ExplainIt })));
const ForensicAudit = lazy(() => adminChunk().then(m => ({ default: m.ForensicAudit })));
const ProtocolShield = lazy(() => adminChunk().then(m => ({ default: m.ProtocolShield })));
const SessionsHub = lazy(() => adminChunk().then(m => ({ default: m.SessionsHub })));
const InsightsHub = lazy(() => adminChunk().then(m => ({ default: m.InsightsHub })));
const SettingsHub = lazy(() => adminChunk().then(m => ({ default: m.SettingsHub })));
const DownloadsHub = lazy(() => adminChunk().then(m => ({ default: m.DownloadsHub })));

function PageLoadingFallback() {
  return (
    <div className="space-y-6 p-6 animate-pulse" data-testid="page-loading-fallback">
      <div className="flex items-center gap-3">
        <Skeleton className="h-10 w-10 rounded-lg" />
        <div className="space-y-2">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-3 w-64" />
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}

function Redirect({ to }: { to: string }) {
  const [, setLocation] = useLocation();
  useEffect(() => { setLocation(to, { replace: true }); }, [to, setLocation]);
  return null;
}

function AdminPanel() {
  return (
    <AdminGuard>
      <AppLayout>
        <ErrorBoundary fallbackTitle="Admin panel error" showHomeButton={true}>
          <Suspense fallback={<PageLoadingFallback />}>
            <Switch>
              <Route path="/" component={Dashboard} />
              <Route path="/sessions/:id/bundle" component={OutputBundle} />
              <Route path="/sessions/:id" component={SessionRunner} />
              <Route path="/sessions" component={SessionsHub} />
              <Route path="/insights" component={InsightsHub} />
              <Route path="/intelligence" component={IntelligenceHub} />
              <Route path="/downloads" component={DownloadsHub} />
              <Route path="/requests" component={RequestsHub} />
              <Route path="/billing" component={BillingHub} />
              <Route path="/settings" component={SettingsHub} />
              <Route path="/invites" component={AdminInvites} />
              <Route path="/usage" component={AdminUsage} />
              <Route path="/test-run" component={TestRun} />

              <Route path="/audit-logs">{() => <Redirect to="/sessions#activity" />}</Route>
              <Route path="/analytics">{() => <Redirect to="/insights#analytics" />}</Route>
              <Route path="/forensic-audit">{() => <Redirect to="/insights#compare" />}</Route>
              <Route path="/protocols">{() => <Redirect to="/settings#rules" />}</Route>
              <Route path="/protocol-shield">{() => <Redirect to="/settings#protection" />}</Route>
              <Route path="/explain">{() => <Redirect to="/sessions" />}</Route>
              <Route component={NotFound} />
            </Switch>
          </Suspense>
        </ErrorBoundary>
      </AppLayout>
    </AdminGuard>
  );
}

function AdminFloatingNav() {
  const [location, setLocation] = useLocation();
  const [isAdmin, setIsAdmin] = useState(false);
  const [profileInfo, setProfileInfo] = useState<{ code: string; remainingUses: number; maxUses: number } | null>(null);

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

  useEffect(() => {
    if (isAdmin || !isPublicPage) return;
    let cancelled = false;
    async function fetchProfile() {
      try {
        const code = localStorage.getItem("resonance_original_code");
        if (!code) {
          setProfileInfo(null);
          return;
        }
        const res = await fetch("/api/public/profile", { credentials: "include" });
        if (cancelled) return;
        if (!res.ok) {
          setProfileInfo(null);
          return;
        }
        const data = await res.json();
        if (!cancelled) {
          setProfileInfo({ code: data.code, remainingUses: data.remainingUses, maxUses: data.maxUses });
        }
      } catch { }
    }
    fetchProfile();
    const interval = setInterval(fetchProfile, 5000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [isAdmin, isPublicPage, location]);
  if (!isPublicPage) return null;

  if (isAdmin) {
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

  if (profileInfo) {
    return (
      <div
        data-testid="badge-profile-info"
        className="fixed top-3 right-3 z-50 flex items-center gap-1.5 px-3 py-1.5 rounded-md font-mono text-[10px] tracking-wider uppercase"
        style={{
          background: "rgba(0,229,255,0.12)",
          border: "1px solid rgba(0,229,255,0.25)",
          color: "rgba(0,229,255,0.75)",
          boxShadow: "0 0 12px rgba(0,229,255,0.08)",
          backdropFilter: "blur(8px)",
        }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="7" r="4"/>
          <path d="M5.5 21a6.5 6.5 0 0 1 13 0"/>
        </svg>
        {profileInfo.code} · {profileInfo.remainingUses}/{profileInfo.maxUses}
      </div>
    );
  }

  return null;
}

function AppRouter() {
  return (
    <>
      <AdminFloatingNav />
      <Suspense fallback={<PageLoadingFallback />}>
        <Switch>
          <Route path="/" component={PublicHome} />
          <Route path="/reviews" component={ReviewsPage} />
          <Route path="/pricing" component={PricingPage} />
          <Route path="/terms" component={TermsPage} />
          <Route path="/profile" component={ProfilePage} />
          <Route path="/session/:id/view" component={SessionView} />
          <Route path="/admin" nest component={AdminPanel} />
          <Route component={NotFound} />
        </Switch>
      </Suspense>
    </>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <ErrorBoundary fallbackTitle="Application error" showHomeButton={true}>
          <AppRouter />
        </ErrorBoundary>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
