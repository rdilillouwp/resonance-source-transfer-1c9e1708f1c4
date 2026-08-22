import { describe, expect, it } from "vitest";
import {
  ADMIN_PUBLIC_ROOT_LINK,
  adminNavGroups,
  isAdminNavItemActive,
} from "../../client/src/components/layout/app-layout";

describe("admin sidebar navigation", () => {
  it("uses child-relative destinations for the nested admin router", () => {
    const items = adminNavGroups.flatMap((group) => group.items);

    expect(items.map(({ title, url }) => ({ title, url }))).toEqual([
      { title: "Overview", url: "/" },
      { title: "Runs", url: "/sessions" },
      { title: "People", url: "/requests" },
      { title: "Reviews", url: "/reviews" },
      { title: "Feedback", url: "/feedback" },
      { title: "Quality", url: "/evaluation" },
      { title: "Money", url: "/billing" },
      { title: "Business", url: "/ip-assessment" },
      { title: "System Health", url: "/settings" },
      { title: "Advanced technical tools", url: "/resolver-telemetry" },
    ]);

    expect(items.every(({ url }) => !url.startsWith("/admin"))).toBe(true);
  });

  it("keeps the public root link outside the nested admin base", () => {
    expect(ADMIN_PUBLIC_ROOT_LINK).toBe("~/");
  });

  it("matches nested admin pages without matching similarly named routes", () => {
    const runs = adminNavGroups[0].items.find((item) => item.title === "Runs");
    const overview = adminNavGroups[0].items.find((item) => item.title === "Overview");

    expect(runs).toBeDefined();
    expect(overview).toBeDefined();
    expect(isAdminNavItemActive("/sessions", runs!)).toBe(true);
    expect(isAdminNavItemActive("/sessions/123", runs!)).toBe(true);
    expect(isAdminNavItemActive("/sessions-export", runs!)).toBe(false);
    expect(isAdminNavItemActive("/", overview!)).toBe(true);
    expect(isAdminNavItemActive("/overview", overview!)).toBe(false);
  });
});
