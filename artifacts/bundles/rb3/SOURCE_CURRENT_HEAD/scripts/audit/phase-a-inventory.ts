interface RouteEntry {
  method: string;
  path: string;
  auth: "public-unauth" | "session-token" | "admin-token";
  line: number;
  file: string;
}

export function getRouteInventory(): RouteEntry[] {
  return [
    { method: "GET", path: "/api/sessions/:id/phases", auth: "admin-token", line: 508, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/auth", auth: "public-unauth", line: 523, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/logout", auth: "admin-token", line: 555, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/change-password", auth: "admin-token", line: 564, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/bans", auth: "admin-token", line: 591, file: "server/routes.ts" },
    { method: "DELETE", path: "/api/admin/bans/:ip", auth: "admin-token", line: 601, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/invites", auth: "admin-token", line: 614, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/invites", auth: "admin-token", line: 624, file: "server/routes.ts" },
    { method: "DELETE", path: "/api/admin/invites/:id", auth: "admin-token", line: 637, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/sessions/:id/content", auth: "admin-token", line: 650, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/log-sessions", auth: "admin-token", line: 670, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/log-sessions", auth: "admin-token", line: 680, file: "server/routes.ts" },
    { method: "DELETE", path: "/api/admin/log-sessions/:id", auth: "admin-token", line: 693, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/settings/pricing", auth: "admin-token", line: 704, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/settings/pricing", auth: "admin-token", line: 715, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/emergence/functions", auth: "admin-token", line: 729, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/emergence/functions/:efId", auth: "admin-token", line: 744, file: "server/routes.ts" },
    { method: "PATCH", path: "/api/admin/emergence/functions/:efId/status", auth: "admin-token", line: 755, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/emergence/functions/:efId/promote", auth: "admin-token", line: 781, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/emergence/stats", auth: "admin-token", line: 830, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/emergence/diagnostics", auth: "admin-token", line: 840, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/emergence/stress-test", auth: "admin-token", line: 945, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/emergence/stress-test/latest", auth: "admin-token", line: 978, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/emergence/stress-test/:runId", auth: "admin-token", line: 988, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/emergence/stress-test/:runId/stop", auth: "admin-token", line: 999, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/usage", auth: "admin-token", line: 1014, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/test-run", auth: "admin-token", line: 1087, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/test-run/:id", auth: "admin-token", line: 1160, file: "server/routes.ts" },
    { method: "POST", path: "/api/public/sessions/:id/stop", auth: "session-token", line: 1301, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/test-run/:id/stop", auth: "admin-token", line: 1337, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/sequential-run", auth: "admin-token", line: 1365, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/sequential-run/:id", auth: "admin-token", line: 1415, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/sequential-run/:id/telemetry", auth: "admin-token", line: 1494, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/sequential-run/:id/resume", auth: "admin-token", line: 1513, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/symbol-intelligence", auth: "admin-token", line: 1562, file: "server/routes.ts" },
    { method: "GET", path: "/api/admin/creator-insights", auth: "admin-token", line: 1590, file: "server/routes.ts" },
    { method: "POST", path: "/api/sessions/:id/generate-visual", auth: "session-token", line: 1601, file: "server/routes.ts" },
    { method: "GET", path: "/api/sessions/:id/ip-protection", auth: "session-token", line: 1661, file: "server/routes.ts" },
    { method: "GET", path: "/api/sessions/:id/output-bundle", auth: "session-token", line: 1777, file: "server/routes.ts" },
    { method: "POST", path: "/api/admin/sessions/:id/recompute-bundle", auth: "admin-token", line: 1807, file: "server/routes.ts" },
    { method: "GET", path: "/api/sessions/:id/output-bundle/export", auth: "session-token", line: 1826, file: "server/routes.ts" },
    { method: "POST", path: "/api/public/invite/redeem", auth: "public-unauth", line: 1932, file: "server/routes.ts" },
    { method: "GET", path: "/api/public/reviews", auth: "public-unauth", line: 1977, file: "server/routes.ts" },
    { method: "POST", path: "/api/public/feedback", auth: "session-token", line: 1987, file: "server/routes.ts" },
    { method: "POST", path: "/api/public/check-results", auth: "session-token", line: 2002, file: "server/routes.ts" },
    { method: "GET", path: "/api/public/sessions/:id/phases", auth: "session-token", line: 2046, file: "server/routes.ts" },
    { method: "POST", path: "/api/public/run", auth: "session-token", line: 2070, file: "server/routes.ts" },
    { method: "GET", path: "/api/public/status/:id", auth: "session-token", line: 2256, file: "server/routes.ts" },
    { method: "GET", path: "/api/system/status", auth: "admin-token", line: 2434, file: "server/routes.ts" },
  ];
}

export function printInventoryTable(): void {
  const routes = getRouteInventory();
  console.log("\n=== Phase A: Route × Auth Classification ===\n");
  console.log("| Method  | Path                                              | Auth           | File:Line            |");
  console.log("|---------|---------------------------------------------------|----------------|----------------------|");
  for (const r of routes) {
    const method = r.method.padEnd(7);
    const path = r.path.padEnd(49);
    const auth = r.auth.padEnd(14);
    console.log(`| ${method} | ${path} | ${auth} | ${r.file}:${r.line} |`);
  }
  console.log(`\nTotal routes: ${routes.length}`);
  console.log(`  Public (unauth): ${routes.filter(r => r.auth === "public-unauth").length}`);
  console.log(`  Session-token:   ${routes.filter(r => r.auth === "session-token").length}`);
  console.log(`  Admin-token:     ${routes.filter(r => r.auth === "admin-token").length}`);
}
