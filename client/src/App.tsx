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

import { AdminGuard } from "@/components/admin-guard";
import { CodexPublicShell } from "@/codex-v2/pages/CodexPublicShell";

const SessionView = lazy(() => import("@/pages/public/session-view"));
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
const ResetPasswordPage = lazy(() => import("@/pages/public/reset-password"));

// ── Codex v2 pages (new shell + layout) ─────────────────────────────────────
const CodexHome = lazy(() => import("@/codex-v2/pages/CodexHome"));
const CodexLogin = lazy(() => import("@/codex-v2/pages/CodexLogin"));
const CodexRegister = lazy(() => import("@/codex-v2/pages/CodexRegister"));
const CodexForgotPassword = lazy(() => import("@/codex-v2/pages/CodexForgotPassword"));
const CodexInvitePreview = lazy(() => import("@/codex-v2/pages/CodexInvitePreview"));
const CodexSessionHistory = lazy(() => import("@/codex-v2/pages/CodexSessionHistory"));
const CodexSessionAnalytics = lazy(() => import("@/codex-v2/pages/CodexSessionAnalytics"));
const CodexDashboard = lazy(() => import("@/codex-v2/pages/admin/CodexDashboard"));
const CodexSessionsHub = lazy(() => import("@/codex-v2/pages/admin/CodexSessionsHub"));
const CodexAdminPanel = lazy(() => import("@/codex-v2/pages/admin/CodexAdminPanel"));
const CodexSessionDetail = lazy(() => import("@/codex-v2/pages/CodexSessionDetail"));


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
          <Route path="/" component={CodexHome} />
          <Route path="/login">{() => <CodexPublicShell hideSidebar><CodexLogin /></CodexPublicShell>}</Route>
          <Route path="/register">{() => <CodexPublicShell hideSidebar><CodexRegister /></CodexPublicShell>}</Route>
          <Route path="/forgot-password">{() => <CodexPublicShell hideSidebar><CodexForgotPassword /></CodexPublicShell>}</Route>
          <Route path="/reset-password">{() => <CodexPublicShell><ResetPasswordPage /></CodexPublicShell>}</Route>
          <Route path="/reviews">{() => <CodexPublicShell><ReviewsPage /></CodexPublicShell>}</Route>
          <Route path="/benchmarks">{() => <CodexPublicShell><BenchmarksPage /></CodexPublicShell>}</Route>
          <Route path="/pricing">{() => <CodexPublicShell><PricingPage /></CodexPublicShell>}</Route>
          <Route path="/terms">{() => <CodexPublicShell><TermsPage /></CodexPublicShell>}</Route>
          <Route path="/privacy">{() => <CodexPublicShell><PrivacyPage /></CodexPublicShell>}</Route>
          <Route path="/ai-disclosure">{() => <CodexPublicShell><AIDisclosurePage /></CodexPublicShell>}</Route>
          <Route path="/profile">{() => <CodexPublicShell><ProfilePage /></CodexPublicShell>}</Route>
          <Route path="/memory">{() => <CodexPublicShell><MemoryPage /></CodexPublicShell>}</Route>
          <Route path="/session/:id/view" component={CodexSessionDetail} />
          <Route path="/session-history" component={CodexSessionHistory} />
          <Route path="/session-analytics" component={CodexSessionAnalytics} />
          <Route path="/verify">{() => <CodexPublicShell><VerifyPage /></CodexPublicShell>}</Route>
          <Route path="/evaluate/:token">{() => <CodexPublicShell><EvaluatePage /></CodexPublicShell>}</Route>
          <Route path="/invite/preview/:code" component={CodexInvitePreview} />
          <Route path="/refer/:slug" component={ReferralRedirect} />
          <Route path="/analyze">{() => <Redirect to="/" />}</Route>
          <Route path="/dashboard">{() => <Redirect to="/" />}</Route>
          <Route path="/execution">{() => <Redirect to="/" />}</Route>
          <Route path="/admin">{() => <AdminGuard><Suspense fallback={<PageLoadingFallback />}><CodexDashboard /></Suspense></AdminGuard>}</Route>
          <Route path="/admin/sessions">{() => <AdminGuard><Suspense fallback={<PageLoadingFallback />}><CodexSessionsHub /></Suspense></AdminGuard>}</Route>
          <Route path="/admin" nest>{() => <Suspense fallback={<PageLoadingFallback />}><CodexAdminPanel /></Suspense>}</Route>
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
