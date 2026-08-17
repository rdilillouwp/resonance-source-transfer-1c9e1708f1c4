import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ROUTE_INVENTORY,
  auditRouteInventory,
  findRouteInventoryEntry,
} from "../../server/lib/admin-access-control/route-inventory";

type DiscoveredRoute = { method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; path: string; source: string };

const ROUTE_SOURCES = [
  "server/index.ts",
  "server/routes.ts",
  "server/auth-routes.ts",
  "server/v1-routes.ts",
] as const;

function discoverLiteralApiRoutes(): DiscoveredRoute[] {
  const discovered: DiscoveredRoute[] = [];
  const routePattern = /\b(?:app|router)\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]/g;

  for (const source of ROUTE_SOURCES) {
    const text = readFileSync(resolve(process.cwd(), source), "utf8");
    for (const match of text.matchAll(routePattern)) {
      const path = match[2];
      if (!path.startsWith("/api/") && !path.startsWith("/v1/")) continue;
      discovered.push({
        method: match[1].toUpperCase() as DiscoveredRoute["method"],
        path,
        source,
      });
    }
  }

  return discovered;
}

describe("route inventory parity", () => {
  it("maps every literal API route declared by the core route registrars", () => {
    const missing = discoverLiteralApiRoutes().filter(
      route => findRouteInventoryEntry(route.method, route.path) === null,
    );

    expect(missing, JSON.stringify(missing, null, 2)).toEqual([]);
  });

  it("contains no duplicate method/path keys", () => {
    const counts = new Map<string, number>();
    for (const entry of ROUTE_INVENTORY) {
      const key = `${entry.method}:${entry.path}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect([...counts.entries()].filter(([, count]) => count > 1)).toEqual([]);
  });

  it("matches parameterized routes without depending on numeric identifiers", () => {
    expect(findRouteInventoryEntry("GET", "/api/admin/falsifiability/run/run-alpha")?.path)
      .toBe("/api/admin/falsifiability/run/:runId");
    expect(findRouteInventoryEntry("GET", "/api/sessions/session-alpha/public-response")?.path)
      .toBe("/api/sessions/:id/public-response");
  });


  it("keeps the runtime leak guard fail-closed for unmapped protected families", () => {
    const middlewareSource = readFileSync(
      resolve(process.cwd(), "server/lib/admin-access-control/middleware.ts"),
      "utf8",
    );
    expect(middlewareSource).toContain("INVENTORY_REQUIRED_PREFIXES");
    expect(middlewareSource).toContain("Unmapped protected route blocked");
    expect(middlewareSource).toContain("res.status(500)");
  });

  it("hard-fails an unmapped live API route in strict mode", () => {
    const fakeApp = {
      router: {
        stack: [
          { route: { path: "/api/unmapped/security-sensitive", methods: { get: true } } },
        ],
      },
    };
    const logger = { warn: () => undefined, error: () => undefined };

    expect(() => auditRouteInventory(fakeApp as never, { strict: true, logger }))
      .toThrow(/Route inventory parity check failed/);
  });
});
