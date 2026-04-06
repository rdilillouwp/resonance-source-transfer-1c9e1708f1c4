/**
 * CodexPublicShell — wraps legacy public pages in CodexShell.
 * Replaces PublicLayoutWrapper for remaining public routes.
 * DO NOT mutate legacy page components.
 */
import { ReactNode, useCallback } from "react";
import { useLocation } from "wouter";
import { CodexShell } from "../design-system";

export function CodexPublicShell({ children, hideSidebar }: { children: ReactNode; hideSidebar?: boolean }) {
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
    <CodexShell onLogout={handleLogout} topBarStatus="READY" hideSidebar={hideSidebar}>
      <div className="min-h-full">
        {children}
      </div>
    </CodexShell>
  );
}
