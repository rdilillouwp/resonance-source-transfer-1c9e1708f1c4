import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

import { AppLayout } from "@/components/layout/app-layout";
import { AdminGuard } from "@/components/admin-guard";
import PublicHome from "@/pages/public/home";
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

function AdminPanel() {
  return (
    <AdminGuard>
      <AppLayout>
        <Switch>
          <Route path="/admin" component={Dashboard} />
          <Route path="/admin/protocols" component={Protocols} />
          <Route path="/admin/sessions" component={Sessions} />
          <Route path="/admin/sessions/:id" component={SessionRunner} />
          <Route path="/admin/audit-logs" component={AuditLogs} />
          <Route path="/admin/test-run" component={TestRun} />
          <Route path="/admin/invites" component={AdminInvites} />
          <Route path="/admin/usage" component={AdminUsage} />
          <Route path="/admin/symbol-intelligence" component={SymbolIntelligence} />
          <Route path="/admin/settings" component={AdminSettings} />
          <Route component={NotFound} />
        </Switch>
      </AppLayout>
    </AdminGuard>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={PublicHome} />
      <Route path="/admin" component={AdminPanel} />
      <Route path="/admin/:rest*" component={AdminPanel} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Router />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
