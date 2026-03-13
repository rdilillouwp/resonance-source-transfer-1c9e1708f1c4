import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

import { AppLayout } from "@/components/layout/app-layout";
import { AdminGuard } from "@/components/admin-guard";
import PublicHome from "@/pages/public/home";
import SessionView from "@/pages/public/session-view";
import Dashboard from "@/pages/dashboard";
import Protocols from "@/pages/protocols";
import Sessions from "@/pages/sessions";
import SessionRunner from "@/pages/session-runner";
import AuditLogs from "@/pages/audit-logs";
import TestRun from "@/pages/test-run";
import AdminInvites from "@/pages/admin/invites";
import AdminSettings from "@/pages/admin/settings";
import AdminUsage from "@/pages/admin/usage";
import SymbolIntelligence from "@/pages/admin/symbol-intelligence";
import OutputBundle from "@/pages/admin/output-bundle";
import EmergenceControl from "@/pages/admin/emergence";
import ApiRequests from "@/pages/admin/api-requests";
import BillingOrgs from "@/pages/admin/billing-orgs";
import BillingKeys from "@/pages/admin/billing-keys";
import BillingUsage from "@/pages/admin/billing-usage";
import BillingPricing from "@/pages/admin/billing-pricing";
import AdminAnalytics from "@/pages/admin/analytics";

function AdminPanel() {
  return (
    <AdminGuard>
      <AppLayout>
        <Switch>
          <Route path="/" component={Dashboard} />
          <Route path="/protocols" component={Protocols} />
          <Route path="/sessions" component={Sessions} />
          <Route path="/sessions/:id/bundle" component={OutputBundle} />
          <Route path="/sessions/:id" component={SessionRunner} />
          <Route path="/audit-logs" component={AuditLogs} />
          <Route path="/test-run" component={TestRun} />
          <Route path="/invites" component={AdminInvites} />
          <Route path="/usage" component={AdminUsage} />
          <Route path="/analytics" component={AdminAnalytics} />
          <Route path="/symbol-intelligence" component={SymbolIntelligence} />
          <Route path="/emergence" component={EmergenceControl} />
          <Route path="/api-requests" component={ApiRequests} />
          <Route path="/billing/orgs" component={BillingOrgs} />
          <Route path="/billing/keys" component={BillingKeys} />
          <Route path="/billing/usage" component={BillingUsage} />
          <Route path="/billing/pricing" component={BillingPricing} />
          <Route path="/settings" component={AdminSettings} />
          <Route component={NotFound} />
        </Switch>
      </AppLayout>
    </AdminGuard>
  );
}

function AppRouter() {
  return (
    <Switch>
      <Route path="/" component={PublicHome} />
      <Route path="/session/:id/view" component={SessionView} />
      <Route path="/admin" nest component={AdminPanel} />
      <Route component={NotFound} />
    </Switch>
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
