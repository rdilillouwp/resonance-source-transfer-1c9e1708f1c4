import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

import { AppLayout } from "@/components/layout/app-layout";
import Dashboard from "@/pages/dashboard";
import Protocols from "@/pages/protocols";
import Sessions from "@/pages/sessions";
import SessionRunner from "@/pages/session-runner";
import AuditLogs from "@/pages/audit-logs";

function Router() {
  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={Dashboard}/>
        <Route path="/protocols" component={Protocols}/>
        <Route path="/sessions" component={Sessions}/>
        <Route path="/sessions/:id" component={SessionRunner}/>
        <Route path="/logs" component={AuditLogs}/>
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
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
