import { test, expect, type BrowserContext } from "@playwright/test";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:5000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";

const ADMIN_NAV_ITEMS = [
  { label: "Overview", href: "/admin/" },
  { label: "Runs", href: "/admin/sessions" },
  { label: "People", href: "/admin/requests" },
  { label: "Reviews", href: "/admin/reviews" },
  { label: "Feedback", href: "/admin/feedback" },
  { label: "Quality", href: "/admin/evaluation" },
  { label: "Money", href: "/admin/billing" },
  { label: "Business", href: "/admin/ip-assessment" },
  { label: "System Health", href: "/admin/settings" },
  { label: "Advanced technical tools", href: "/admin/resolver-telemetry" },
] as const;

async function signInAsAdmin(context: BrowserContext): Promise<void> {
  await context.request.get(`${BASE_URL}/api/health`);
  const cookies = await context.cookies([BASE_URL]);
  const csrfCookie = cookies.find((cookie) => cookie.name === "resonance_csrf");

  const response = await context.request.post(`${BASE_URL}/api/auth/login`, {
    headers: {
      "Content-Type": "application/json",
      "x-csrf-token": csrfCookie?.value ?? "",
    },
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });

  expect(response.ok(), "Admin login must succeed for this e2e flow").toBe(true);
  const body = await response.json().catch(() => ({}));
  expect(body.requires2FA, "The configured e2e admin account must not require an unconfigured 2FA code").not.toBe(true);
}

test.describe("Admin sidebar navigation", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL and ADMIN_PASSWORD are required for the admin navigation flow",
  );

  test("every sidebar destination resolves inside the admin router", async ({ page, context }) => {
    await signInAsAdmin(context);
    await page.goto(`${BASE_URL}/admin`, { waitUntil: "domcontentloaded" });

    await expect(page.getByText("RESONANCE", { exact: true }).first()).toBeVisible({
      timeout: 20_000,
    });

    for (const item of ADMIN_NAV_ITEMS) {
      const link = page.getByRole("link", { name: item.label, exact: true });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute("href", item.href);
      await expect(link).not.toHaveAttribute("href", /\/admin\/admin(?:\/|$)/);

      await link.click();
      await page.waitForURL((url) => url.pathname === item.href, {
        timeout: 15_000,
      });
      await expect(
        page.getByRole("heading", { name: "This page doesn't exist" }),
      ).toHaveCount(0);
    }
  });

  test("Back to App escapes the nested admin router", async ({ page, context }) => {
    await signInAsAdmin(context);
    await page.goto(`${BASE_URL}/admin`, { waitUntil: "domcontentloaded" });

    const backToApp = page.getByRole("link", { name: "Back to App", exact: true });
    await expect(backToApp).toHaveAttribute("href", "/");

    const tokenInfoResponses: number[] = [];
    page.on("response", (response) => {
      if (new URL(response.url()).pathname === "/api/public/token-info") {
        tokenInfoResponses.push(response.status());
      }
    });

    await backToApp.click();
    await page.waitForURL((url) => url.pathname === "/", { timeout: 15_000 });
    await expect(page).not.toHaveURL(/\/admin(?:\/|$)/);
    await expect.poll(() => tokenInfoResponses.length).toBeGreaterThan(0);
    expect(tokenInfoResponses).toEqual(expect.arrayContaining([200]));
    expect(tokenInfoResponses.every((status) => status < 400)).toBe(true);
  });
});
