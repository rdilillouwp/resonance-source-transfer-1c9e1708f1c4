import * as fs from "fs";
import * as path from "path";
import { ROUTE_INVENTORY, getRoutePolicy } from "../route-inventory";

function extractRoutesFromSource(filePath: string): Array<{ method: string; path: string; line: number }> {
  const routes: Array<{ method: string; path: string; line: number }> = [];
  if (!fs.existsSync(filePath)) return routes;

  const content = fs.readFileSync(filePath, "utf-8");
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const linePattern = /app\.(get|post|put|patch|delete)\s*\(\s*["'`](\/[^"'`]+)["'`]/gi;
    let match;
    while ((match = linePattern.exec(line)) !== null) {
      routes.push({
        method: match[1].toUpperCase(),
        path: match[2],
        line: i + 1,
      });
    }
  }

  return routes;
}

function inventoryLookup(method: string, routePath: string): string | null {
  const entry = ROUTE_INVENTORY.find(r => r.method === method && r.path === routePath);
  return entry?.policy ?? null;
}

describe("Route Extraction vs Inventory", () => {
  const sourceFiles = [
    path.resolve(__dirname, "../../../routes.ts"),
    path.resolve(__dirname, "../../../auth-routes.ts"),
    path.resolve(__dirname, "../../../v1-routes.ts"),
  ];

  const allExtractedRoutes: Array<{ method: string; path: string; line: number; file: string }> = [];

  beforeAll(() => {
    for (const file of sourceFiles) {
      const routes = extractRoutesFromSource(file);
      for (const route of routes) {
        allExtractedRoutes.push({ ...route, file: path.basename(file) });
      }
    }
  });

  test("extracts routes from source files", () => {
    expect(allExtractedRoutes.length).toBeGreaterThan(50);
  });

  test("all API routes from source are mapped in inventory", () => {
    const unmapped: Array<{ method: string; path: string; file: string; line: number }> = [];

    for (const route of allExtractedRoutes) {
      if (!route.path.startsWith("/api/") && !route.path.startsWith("/v1/")) continue;

      const policy = inventoryLookup(route.method, route.path);

      if (policy === null) {
        unmapped.push(route);
      }
    }

    if (unmapped.length > 0) {
      const details = unmapped
        .map(r => `  ${r.method} ${r.path} (${r.file}:${r.line})`)
        .join("\n");
      fail(`Found ${unmapped.length} unmapped routes:\n${details}\n\nAdd these to ROUTE_INVENTORY in route-inventory.ts`);
    }
  });

  test("admin routes under /api/admin/ are classified admin-only", () => {
    const adminRoutes = allExtractedRoutes.filter(r => r.path.startsWith("/api/admin/"));
    for (const route of adminRoutes) {
      const policy = inventoryLookup(route.method, route.path);
      if (policy !== null) {
        expect(policy).toBe("admin-only");
      }
    }
  });

  test("public routes under /api/public/ are not classified admin-only", () => {
    const publicRoutes = allExtractedRoutes.filter(r => r.path.startsWith("/api/public/"));
    for (const route of publicRoutes) {
      const policy = inventoryLookup(route.method, route.path);
      if (policy !== null) {
        expect(policy).not.toBe("admin-only");
      }
    }
  });
});
