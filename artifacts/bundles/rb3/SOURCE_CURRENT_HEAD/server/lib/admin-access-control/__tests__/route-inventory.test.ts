import { ROUTE_INVENTORY, getRoutePolicy, getUnmappedRoutes } from "../route-inventory";

describe("Route Inventory", () => {
  test("every inventory entry has required fields", () => {
    for (const entry of ROUTE_INVENTORY) {
      expect(entry.method).toBeTruthy();
      expect(entry.path).toBeTruthy();
      expect(entry.policy).toBeTruthy();
      expect(["admin-only", "public-serialized", "public-open", "api-key-auth"]).toContain(entry.policy);
    }
  });

  test("all admin routes are classified as admin-only", () => {
    const adminRoutes = ROUTE_INVENTORY.filter(r => r.path.includes("/api/admin/"));
    for (const route of adminRoutes) {
      expect(route.policy).toBe("admin-only");
    }
  });

  test("getRoutePolicy returns correct policy for known routes", () => {
    expect(getRoutePolicy("GET", "/api/admin/sessions/failure-reasons")).toBe("admin-only");
    expect(getRoutePolicy("GET", "/api/sessions/123/output-bundle")).toBe("public-serialized");
    expect(getRoutePolicy("GET", "/api/runtime-stats")).toBe("public-open");
  });

  test("getUnmappedRoutes returns empty for known routes", () => {
    const known = [
      { method: "GET", path: "/api/admin/check" },
      { method: "GET", path: "/api/runtime-stats" },
    ];
    const unmapped = getUnmappedRoutes(known);
    expect(unmapped).toHaveLength(0);
  });

  test("getUnmappedRoutes detects unknown routes", () => {
    const unknown = [
      { method: "GET", path: "/api/admin/check" },
      { method: "GET", path: "/api/secret/unknown-endpoint" },
    ];
    const unmapped = getUnmappedRoutes(unknown);
    expect(unmapped).toHaveLength(1);
    expect(unmapped[0].path).toBe("/api/secret/unknown-endpoint");
  });

  test("no duplicate entries in inventory", () => {
    const keys = ROUTE_INVENTORY.map(r => `${r.method}:${r.path}`);
    const uniqueKeys = new Set(keys);
    expect(keys.length).toBe(uniqueKeys.size);
  });

  test("public-serialized routes returning session data exist", () => {
    const publicWithData = ROUTE_INVENTORY.filter(r => r.policy === "public-serialized" && r.returnsSessionData);
    expect(publicWithData.length).toBeGreaterThan(0);
  });

  test("inventory covers minimum expected route count", () => {
    expect(ROUTE_INVENTORY.length).toBeGreaterThanOrEqual(150);
  });

  test("admin-only routes do not start with /api/public/", () => {
    const badRoutes = ROUTE_INVENTORY.filter(
      r => r.policy === "admin-only" && r.path.startsWith("/api/public/")
    );
    expect(badRoutes).toHaveLength(0);
  });

  test("public-serialized routes that return session data are identified", () => {
    const criticalPublicRoutes = [
      { method: "GET", path: "/api/sessions/:id/output-bundle" },
      { method: "GET", path: "/api/public/sessions/:id/auto-run-status" },
      { method: "GET", path: "/api/public/session-history" },
    ];
    for (const route of criticalPublicRoutes) {
      const entry = ROUTE_INVENTORY.find(r => r.method === route.method && r.path === route.path);
      expect(entry).toBeDefined();
      expect(entry?.policy).toBe("public-serialized");
      expect(entry?.returnsSessionData).toBe(true);
    }
  });

  test("admin trace fields are not in PUBLIC_DECISION_DTO_FIELDS", () => {
    const { PUBLIC_DECISION_DTO_FIELDS, ADMIN_ONLY_FIELDS } = require("../public-dto");
    const overlap = PUBLIC_DECISION_DTO_FIELDS.filter((f: string) => ADMIN_ONLY_FIELDS.includes(f));
    expect(overlap).toHaveLength(0);
  });
});
