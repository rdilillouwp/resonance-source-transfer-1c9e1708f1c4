/**
 * CodexAdminPanel — v2 wrapper for all legacy admin sub-routes.
 * Replaces AppLayout+AdminGuard for admin routes under /admin/*.
 * Uses CodexShell; page content is provided by existing legacy components.
 * DO NOT mutate existing admin pages.
 */
import { lazy, Suspense, useCallback, useEffect } from "react"; // useCallback used in handleLogout
import { Switch, Route, useLocation } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminGuard } from "@/components/admin-guard";
import { CodexShell } from "../../design-system";
import NotFound from "@/pages/not-found";

const GOLD = "rgba(207,164,92,";

function LoadingFallback() {
  return (
    <div className="p-6 space-y-4">
      <Skeleton className="h-8 w-48 rounded-sm" style={{ border: `1px solid ${GOLD}0.06)` }} />
      <div className="grid grid-cols-3 gap-3">
        <Skeleton className="h-24 rounded-sm" style={{ border: `1px solid ${GOLD}0.06)` }} />
        <Skeleton className="h-24 rounded-sm" style={{ border: `1px solid ${GOLD}0.06)` }} />
        <Skeleton className="h-24 rounded-sm" style={{ border: `1px solid ${GOLD}0.06)` }} />
      </div>
      <Skeleton className="h-64 rounded-sm" style={{ border: `1px solid ${GOLD}0.06)` }} />
    </div>
  );
}

const adminChunk = () => import("@/pages/admin/chunk");
const OutputBundle = lazy(() => adminChunk().then(m => ({ default: m.OutputBundle })));
const IntelligenceHub = lazy(() => adminChunk().then(m => ({ default: m.IntelligenceHub })));
const BillingHub = lazy(() => adminChunk().then(m => ({ default: m.BillingHub })));
const RequestsHub = lazy(() => adminChunk().then(m => ({ default: m.RequestsHub })));
const LegacySessionsHub = lazy(() => adminChunk().then(m => ({ default: m.SessionsHub })));
const InsightsHub = lazy(() => adminChunk().then(m => ({ default: m.InsightsHub })));
const SettingsHub = lazy(() => adminChunk().then(m => ({ default: m.SettingsHub })));
const DownloadsHub = lazy(() => adminChunk().then(m => ({ default: m.DownloadsHub })));
const AdminBenchmarks = lazy(() => adminChunk().then(m => ({ default: m.AdminBenchmarks })));
const OperationsDashboard = lazy(() => adminChunk().then(m => ({ default: m.OperationsDashboard })));
const LiveEvaluation = lazy(() => adminChunk().then(m => ({ default: m.LiveEvaluation })));

const SessionRunner = lazy(() => import("@/pages/session-runner"));
const TestRun = lazy(() => import("@/pages/test-run"));

function Redirect({ to }: { to: string }) {
  const [, setLocation] = useLocation();
  useEffect(() => { setLocation(to, { replace: true }); }, [to, setLocation]);
  return null;
}

export default function CodexAdminPanel() {
  const [, setLocation] = useLocation();

  const handleLogout = useCallback(async () => {
    try {
      const csrfMatch = document.cookie.match(/(?:^|;\s*)resonance_csrf=([^;]*)/);
      const csrfToken = csrfMatch ? decodeURIComponent(csrfMatch[1]) : "";
      await fetch("/api/public/logout", {
        method: "POST",
        headers: { "x-csrf-token": csrfToken },
        credentials: "include",
      });
    } catch {}
    setLocation("/login");
  }, [setLocation]);

  return (
    <AdminGuard>
      <CodexShell isAdmin onLogout={handleLogout} topBarStatus="READY">
        <Suspense fallback={<LoadingFallback />}>
          <Switch>
            <Route path="/sessions/:id/bundle" component={OutputBundle} />
            <Route path="/sessions/:id" component={SessionRunner} />
            <Route path="/sessions" component={LegacySessionsHub} />
            <Route path="/insights" component={InsightsHub} />
            <Route path="/intelligence">{() => <IntelligenceHub />}</Route>
            <Route path="/downloads" component={DownloadsHub} />
            <Route path="/requests" component={RequestsHub} />
            <Route path="/billing" component={BillingHub} />
            <Route path="/settings" component={SettingsHub} />
            <Route path="/benchmarks" component={AdminBenchmarks} />
            <Route path="/operations" component={OperationsDashboard} />
            <Route path="/evaluation" component={LiveEvaluation} />
            <Route path="/test-run" component={TestRun} />
            <Route path="/invites">{() => <Redirect to="/admin/requests#invites" />}</Route>
            <Route path="/usage">{() => <Redirect to="/admin/billing#usage" />}</Route>
            <Route path="/audit-logs">{() => <Redirect to="/admin/sessions#activity" />}</Route>
            <Route path="/analytics">{() => <Redirect to="/admin/insights#analytics" />}</Route>
            <Route path="/forensic-audit">{() => <Redirect to="/admin/insights#compare" />}</Route>
            <Route path="/protocols">{() => <Redirect to="/admin/settings#rules" />}</Route>
            <Route path="/protocol-shield">{() => <Redirect to="/admin/settings#protection" />}</Route>
            <Route path="/explain">{() => <Redirect to="/admin/insights#summary" />}</Route>
            <Route component={NotFound} />
          </Switch>
        </Suspense>
      </CodexShell>
    </AdminGuard>
  );
}
