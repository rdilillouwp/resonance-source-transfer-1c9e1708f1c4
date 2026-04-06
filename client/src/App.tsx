import { Switch, Route, useLocation, useParams } from "wouter";
import { useState, useEffect, lazy, Suspense } from "react";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ErrorBoundary } from "@/components/error-boundary";
import { Skeleton } from "@/components/ui/skeleton";
import NotFound from "@/pages/not-found";
import { AuthProvider, useAuth } from "@/lib/auth";

import { AppLayout } from "@/components/layout/app-layout";
import { AdminGuard } from "@/components/admin-guard";
import { PublicLayoutWrapper } from "@/components/home/public-layout-wrapper";

const PublicHome = lazy(() => import("@/pages/public/home"));
const SessionView = lazy(() => import("@/pages/public/session-view"));
const SessionHistoryPage = lazy(() => import("@/pages/public/session-history"));
const SessionAnalyticsPage = lazy(() => import("@/pages/public/session-analytics"));
const ProfilePage = lazy(() => import("@/pages/public/profile"));
const PricingPage = lazy(() => import("@/pages/public/pricing"));
const TermsPage = lazy(() => import("@/pages/public/terms"));
const PrivacyPage = lazy(() => import("@/pages/public/privacy"));
const AIDisclosurePage = lazy(() => import("@/pages/public/ai-disclosure"));
const ReviewsPage = lazy(() => import("@/pages/public/reviews"));
const BenchmarksPage = lazy(() => import("@/pages/public/benchmarks"));
const MemoryPage = lazy(() => import("@/pages/public/memory"));
const EvaluatePage = lazy(() => import("@/pages/public/evaluate"));
const VerifyPage = lazy(() => import("@/pages/public/verify"));
const LoginPage = lazy(() => import("@/pages/public/login"));
const RegisterPage = lazy(() => import("@/pages/public/register"));
const ForgotPasswordPage = lazy(() => import("@/pages/public/forgot-password"));
const ResetPasswordPage = lazy(() => import("@/pages/public/reset-password"));
const InvitePreviewPage = lazy(() => import("@/pages/public/invite-preview"));

const Dashboard = lazy(() => import("@/pages/dashboard"));
const Sessions = lazy(() => import("@/pages/sessions"));
const SessionRunner = lazy(() => import("@/pages/session-runner"));
const AuditLogs = lazy(() => import("@/pages/audit-logs"));
const TestRun = lazy(() => import("@/pages/test-run"));
const adminChunk = () => import("@/pages/admin/chunk");
const OutputBundle = lazy(() => adminChunk().then(m => ({ default: m.OutputBundle })));
const IntelligenceHub = lazy(() => adminChunk().then(m => ({ default: m.IntelligenceHub })));
const BillingHub = lazy(() => adminChunk().then(m => ({ default: m.BillingHub })));
const RequestsHub = lazy(() => adminChunk().then(m => ({ default: m.RequestsHub })));
const SessionsHub = lazy(() => adminChunk().then(m => ({ default: m.SessionsHub })));
const InsightsHub = lazy(() => adminChunk().then(m => ({ default: m.InsightsHub })));
const SettingsHub = lazy(() => adminChunk().then(m => ({ default: m.SettingsHub })));
const DownloadsHub = lazy(() => adminChunk().then(m => ({ default: m.DownloadsHub })));
const AdminBenchmarks = lazy(() => adminChunk().then(m => ({ default: m.AdminBenchmarks })));
const OperationsDashboard = lazy(() => adminChunk().then(m => ({ default: m.OperationsDashboard })));
const LiveEvaluation = lazy(() => adminChunk().then(m => ({ default: m.LiveEvaluation })));

function WolfGearMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 22 22" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="6" fill="rgba(4,6,10,0.95)" stroke="rgba(207,164,92,0.50)" strokeWidth="0.8" />
      {Array.from({ length: 8 }, (_, i) => {
        const ba = (i / 8) * 2 * Math.PI;
        const rh = 12 * (Math.PI / 180), th = 8 * (Math.PI / 180), rR = 6, tR = 9.5;
        return (
          <polygon key={i} fill="rgba(207,164,92,0.65)"
            points={`${11+rR*Math.cos(ba-rh)},${11+rR*Math.sin(ba-rh)} ${11+tR*Math.cos(ba-th)},${11+tR*Math.sin(ba-th)} ${11+tR*Math.cos(ba+th)},${11+tR*Math.sin(ba+th)} ${11+rR*Math.cos(ba+rh)},${11+rR*Math.sin(ba+rh)}`}
          />
        );
      })}
      <circle cx="11" cy="11" r="2.5" fill="rgba(4,6,10,0.95)" stroke="rgba(207,164,92,0.55)" strokeWidth="0.7" />
    </svg>
  );
}

function PageLoadingFallback() {
  return (
    <div className="flex flex-col items-center gap-6 py-12 px-6" data-testid="page-loading-fallback">
      <div
        className="w-12 h-12 rounded-sm flex items-center justify-center animate-pulse"
        style={{
          background: "rgba(207,164,92,0.06)",
          border: "1px solid rgba(207,164,92,0.16)",
          boxShadow: "0 0 20px rgba(207,164,92,0.04)",
        }}
      >
        <WolfGearMark />
      </div>

      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center gap-3">
          <div className="space-y-2 flex-1">
            <Skeleton className="h-4 w-44 rounded-sm" style={{ border: "1px solid rgba(207,164,92,0.06)" }} />
            <Skeleton className="h-2.5 w-64 rounded-sm" style={{ border: "1px solid rgba(207,164,92,0.04)" }} />
          </div>
        </div>
        <div className="h-px" style={{ background: "rgba(207,164,92,0.07)" }} />
        <div className="grid grid-cols-3 gap-3">
          <Skeleton className="h-20 rounded-sm" style={{ border: "1px solid rgba(207,164,92,0.06)" }} />
          <Skeleton className="h-20 rounded-sm" style={{ border: "1px solid rgba(207,164,92,0.06)" }} />
          <Skeleton className="h-20 rounded-sm" style={{ border: "1px solid rgba(207,164,92,0.06)" }} />
        </div>
        <Skeleton className="h-48 rounded-sm" style={{ border: "1px solid rgba(207,164,92,0.06)" }} />
      </div>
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
              <Route path="/intelligence">{() => <IntelligenceHub />}</Route>
              <Route path="/downloads" component={DownloadsHub} />
              <Route path="/requests" component={RequestsHub} />
              <Route path="/billing" component={BillingHub} />
              <Route path="/settings" component={SettingsHub} />
              <Route path="/benchmarks" component={AdminBenchmarks} />
              <Route path="/operations" component={OperationsDashboard} />
              <Route path="/evaluation" component={LiveEvaluation} />
              <Route path="/invites">{() => <Redirect to="/requests#invites" />}</Route>
              <Route path="/usage">{() => <Redirect to="/billing#usage" />}</Route>
              <Route path="/test-run" component={TestRun} />

              <Route path="/audit-logs">{() => <Redirect to="/sessions#activity" />}</Route>
              <Route path="/analytics">{() => <Redirect to="/insights#analytics" />}</Route>
              <Route path="/forensic-audit">{() => <Redirect to="/insights#compare" />}</Route>
              <Route path="/protocols">{() => <Redirect to="/settings#rules" />}</Route>
              <Route path="/protocol-shield">{() => <Redirect to="/settings#protection" />}</Route>
              <Route path="/explain">{() => <Redirect to="/insights#summary" />}</Route>
              <Route component={NotFound} />
            </Switch>
          </Suspense>
        </ErrorBoundary>
      </AppLayout>
    </AdminGuard>
  );
}


function ReferralRedirect() {
  const { slug } = useParams<{ slug: string }>();
  const [, setLocation] = useLocation();
  useEffect(() => {
    if (slug) {
      fetch(`/api/public/referral/${encodeURIComponent(slug)}`)
        .then(res => {
          if (res.ok) {
            sessionStorage.setItem("referralSlug", slug);
          }
        })
        .catch(() => {})
        .finally(() => setLocation("/", { replace: true }));
    } else {
      setLocation("/", { replace: true });
    }
  }, [slug, setLocation]);
  return null;
}

function EmailVerificationBanner() {
  const { user } = useAuth();
  const [dismissed, setDismissed] = useState(false);
  if (!user || user.emailVerified || dismissed) return null;
  return (
    <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2 text-center text-sm text-amber-300" data-testid="banner-email-unverified">
      Your email is not verified. Please check your inbox or{" "}
      <a href="/profile" className="underline font-medium hover:text-amber-200">visit your profile</a>{" "}
      to resend the verification email.
      <button onClick={() => setDismissed(true)} className="ml-3 text-amber-400 hover:text-amber-200" data-testid="button-dismiss-email-banner">&times;</button>
    </div>
  );
}

function AppRouter() {
  return (
    <>
      <EmailVerificationBanner />
      <Suspense fallback={<PageLoadingFallback />}>
        <Switch>
          <Route path="/" component={PublicHome} />
          <Route path="/login" component={LoginPage} />
          <Route path="/register" component={RegisterPage} />
          <Route path="/forgot-password" component={ForgotPasswordPage} />
          <Route path="/reset-password" component={ResetPasswordPage} />
          <Route path="/reviews">{() => <PublicLayoutWrapper><ReviewsPage /></PublicLayoutWrapper>}</Route>
          <Route path="/benchmarks">{() => <PublicLayoutWrapper><BenchmarksPage /></PublicLayoutWrapper>}</Route>
          <Route path="/pricing">{() => <PublicLayoutWrapper><PricingPage /></PublicLayoutWrapper>}</Route>
          <Route path="/terms" component={TermsPage} />
          <Route path="/privacy" component={PrivacyPage} />
          <Route path="/ai-disclosure" component={AIDisclosurePage} />
          <Route path="/profile">{() => <PublicLayoutWrapper><ProfilePage /></PublicLayoutWrapper>}</Route>
          <Route path="/memory">{() => <PublicLayoutWrapper><MemoryPage /></PublicLayoutWrapper>}</Route>
          <Route path="/session/:id/view">{() => <PublicLayoutWrapper><SessionView /></PublicLayoutWrapper>}</Route>
          <Route path="/session-history">{() => <PublicLayoutWrapper><SessionHistoryPage /></PublicLayoutWrapper>}</Route>
          <Route path="/session-analytics">{() => <PublicLayoutWrapper><SessionAnalyticsPage /></PublicLayoutWrapper>}</Route>
          <Route path="/verify">{() => <PublicLayoutWrapper><VerifyPage /></PublicLayoutWrapper>}</Route>
          <Route path="/evaluate/:token" component={EvaluatePage} />
          <Route path="/invite/preview/:code" component={InvitePreviewPage} />
          <Route path="/refer/:slug" component={ReferralRedirect} />
          <Route path="/analyze">{() => <Redirect to="/" />}</Route>
          <Route path="/dashboard">{() => <Redirect to="/" />}</Route>
          <Route path="/execution">{() => <Redirect to="/" />}</Route>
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
      <AuthProvider>
        <TooltipProvider>
          <Toaster />
          <ErrorBoundary fallbackTitle="Application error" showHomeButton={true}>
            <AppRouter />
          </ErrorBoundary>
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
