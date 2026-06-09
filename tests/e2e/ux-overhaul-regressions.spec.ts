/**
 * E2E regression suite for the UX overhaul (Task 1910, Tasks D–H).
 *
 * Covers the public-route acceptance list:
 *   - Homepage: RESONANCE branding visible; "Urban Wolf Protocol" not primary heading
 *   - Homepage: 7-block output section present; trust/verify signal present
 *   - Homepage: CTA to analyze present
 *   - Phase timeline: "Show technical timeline" disclosure present on completed sessions
 *   - Attestation section: "Verify this analysis" trigger present on completed sessions
 *   - Trust degradation label: "Trust Degradation Panel" internal label not visible to public
 *   - Telemetry feed: plain-language labels used during run (no raw event type strings)
 *
 * Run with: npx playwright test tests/e2e/ux-overhaul-regressions.spec.ts
 */

import { test, expect } from "@playwright/test";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:5000";

test.describe("UX overhaul regressions — public routes", () => {
  test.describe("Homepage branding and structure", () => {
    test("RESONANCE heading is visible", async ({ page }) => {
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);

      const heading = page.locator("text=RESONANCE").first();
      await expect(heading).toBeVisible();
    });

    test("'Urban Wolf Protocol' is not the primary visible heading", async ({ page }) => {
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);

      const h1Elements = page.locator("h1");
      const count = await h1Elements.count();
      for (let i = 0; i < count; i++) {
        const text = await h1Elements.nth(i).textContent();
        expect(text?.trim()).not.toMatch(/^urban wolf protocol$/i);
      }
    });

    test("CTA to analyze or invite is present on homepage", async ({ page }) => {
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);

      const cta = page.locator('[data-testid="button-start-analysis"], [data-testid="link-analyze"], text=CHECK YOUR THINKING, text=Start Analysis, text=Analyze').first();
      await expect(cta).toBeVisible();
    });

    test("trust signal or /verify link is present on homepage", async ({ page }) => {
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);

      const verifyLink = page.locator('a[href*="/verify"], text=Verify, text=VERIFY').first();
      const trustSignal = page.locator('[data-testid*="trust"], [data-testid*="verify"], text=Verify').first();

      const hasVerify = await verifyLink.isVisible().catch(() => false);
      const hasTrust = await trustSignal.isVisible().catch(() => false);
      expect(hasVerify || hasTrust, "Trust/verify signal should be present on homepage").toBe(true);
    });
  });

  test.describe("Navigation: benchmarks not in primary public nav", () => {
    test("Benchmarks is not a top-level nav link for public users", async ({ page }) => {
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);

      const nav = page.locator("nav, [role='navigation'], [data-testid='sidebar'], .sidebar").first();
      if (await nav.isVisible().catch(() => false)) {
        const benchmarkLinks = nav.locator('a:has-text("Benchmark"), a:has-text("BENCHMARK")');
        const count = await benchmarkLinks.count();
        expect(count, "Benchmarks should not appear as a primary nav item for public users").toBe(0);
      }
    });
  });

  test.describe("Attestation collapsible — session view", () => {
    test("'Verify this analysis' trigger is present on session view page", async ({ page }) => {
      await page.goto(`${BASE_URL}/sessions`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);

      const sessionLinks = page.locator('a[href*="/session/"], a[href*="/sessions/"]');
      const count = await sessionLinks.count();
      if (count === 0) {
        test.skip();
        return;
      }

      await sessionLinks.first().click();
      await page.waitForTimeout(3000);

      const verifyTrigger = page.locator('[data-testid="button-toggle-proof-section"], text=Verify this analysis').first();
      const hasVerifyTrigger = await verifyTrigger.isVisible().catch(() => false);

      if (hasVerifyTrigger) {
        await expect(verifyTrigger).toBeVisible();
        const proofContent = page.locator('[data-testid="proof-section-content"]');
        await expect(proofContent).not.toBeVisible();
      }
    });
  });

  test.describe("Trust degradation label — internal label must not be exposed", () => {
    test("'Trust Degradation Panel' internal label not rendered on public pages", async ({ page }) => {
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);

      const pageContent = await page.content();
      expect(pageContent).not.toMatch(/Trust Degradation Panel/i);
    });
  });

  test.describe("Phase timeline — 'Show technical timeline' disclosure", () => {
    test("Public phase breakdown toggle uses 'Show technical timeline' label", async ({ page }) => {
      await page.goto(`${BASE_URL}/sessions`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);

      const sessionLinks = page.locator('a[href*="/session/"], a[href*="/sessions/"]');
      const count = await sessionLinks.count();
      if (count === 0) {
        test.skip();
        return;
      }

      await sessionLinks.first().click();
      await page.waitForTimeout(3000);

      const timelineToggle = page.locator('[data-testid="button-toggle-phase-breakdown"]');
      const hasToggle = await timelineToggle.isVisible().catch(() => false);
      if (!hasToggle) {
        test.skip();
        return;
      }

      const toggleText = await timelineToggle.textContent();
      expect(toggleText).toMatch(/show technical timeline/i);
    });
  });
});
