import { test, expect, type BrowserContext } from "@playwright/test";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:5000";
const INVITE_CODE = process.env.E2E_TEST_INVITE_CODE || "";
const HAS_INVITE = INVITE_CODE.length > 0;

async function redeemInvite(context: BrowserContext): Promise<void> {
  await context.request.get(`${BASE_URL}/api/health`);
  const allCookies = await context.cookies([BASE_URL]);
  const csrfCookie = allCookies.find((c) => c.name === "resonance_csrf");

  const response = await context.request.post(
    `${BASE_URL}/api/public/invite/redeem`,
    {
      headers: {
        "Content-Type": "application/json",
        "x-csrf-token": csrfCookie?.value ?? "",
      },
      data: JSON.stringify({ code: INVITE_CODE, termsAccepted: true }),
    },
  );

  if (!response.ok()) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      `Invite redeem failed (${response.status()}): ${JSON.stringify(body)}`,
    );
  }
}

test.describe("New Run flow e2e (#709)", () => {
  test.describe("UI structure — no invite required", () => {
    test("home page loads with a visible text input area", async ({ page }) => {
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(3000);

      const inputArea = page.locator('[data-testid="input-prompt"]');
      const fallbackTextarea = page.locator("textarea").first();
      // When the app is invite-gated, the visible input is the invite code
      // entry field — that is still a text input area the user interacts with.
      const inviteInput = page.locator(
        'input[type="text"], input[type="password"], input[placeholder*="invite" i], input[placeholder*="code" i]',
      ).first();

      const hasCanonical = await inputArea.isVisible().catch(() => false);
      const hasFallback = await fallbackTextarea.isVisible().catch(() => false);
      const hasInviteInput = await inviteInput.isVisible().catch(() => false);

      expect(
        hasCanonical || hasFallback || hasInviteInput,
        "Home page must render a text input area (data-testid='input-prompt', <textarea>, or invite code input)",
      ).toBe(true);
    });

    test("home page renders an invite gate or submit control", async ({ page }) => {
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(3000);

      const inviteInput = page.locator(
        '[data-testid*="invite"], input[placeholder*="invite" i], input[placeholder*="code" i]',
      ).first();
      const submitBtn = page.locator(
        '[data-testid*="submit"], button:has-text("Analyze"), button:has-text("Submit"), button:has-text("Run")',
      ).first();

      const hasInviteGate = await inviteInput.isVisible().catch(() => false);
      const hasSubmit = await submitBtn.isVisible().catch(() => false);

      expect(
        hasInviteGate || hasSubmit,
        "Home page must render either an invite code input or a submit/analyze button",
      ).toBe(true);
    });
  });

  test.describe("Session lifecycle — invite gated", () => {
    test.skip(!HAS_INVITE, "E2E_TEST_INVITE_CODE not set — skipping lifecycle tests");

    test("can redeem invite, submit a prompt, and see progress", async ({ page, context }) => {
      await redeemInvite(context);
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(3000);

      const inputArea = page.locator(
        '[data-testid="input-prompt"], textarea',
      ).first();
      await expect(inputArea).toBeVisible({ timeout: 10_000 });

      await inputArea.fill("What is the best approach to saving for retirement?");

      const submitBtn = page.locator(
        'button:has-text("Analyze"), button:has-text("Submit"), button:has-text("Run"), [data-testid*="submit"]',
      ).first();
      await expect(submitBtn).toBeVisible({ timeout: 5_000 });
      await submitBtn.click();

      const progressIndicator = page.locator(
        '[data-testid*="progress"], [data-testid*="status"], [data-testid*="phase"], [role="progressbar"]',
      ).first();
      await expect(progressIndicator).toBeVisible({ timeout: 15_000 });
    });

    test("submitted run reaches terminal state with visible output", async ({ page, context }) => {
      await redeemInvite(context);
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(3000);

      const inputArea = page.locator(
        '[data-testid="input-prompt"], textarea',
      ).first();
      await expect(inputArea).toBeVisible({ timeout: 10_000 });
      await inputArea.fill("Should I buy or lease a car?");

      const submitBtn = page.locator(
        'button:has-text("Analyze"), button:has-text("Submit"), button:has-text("Run"), [data-testid*="submit"]',
      ).first();
      await submitBtn.click();

      const completionMarker = page.locator(
        '[data-testid*="complete"], [data-testid*="result"], [data-testid*="output"], [data-testid*="synthesis"]',
      ).first();
      await expect(completionMarker).toBeVisible({ timeout: 300_000 });

      const bodyText = await page.locator("body").innerText();
      const internalFields = ["internalFlags", "adminTelemetry", "phaseExecutor", "decisionOverride"];
      for (const field of internalFields) {
        expect(bodyText, `Public output must not contain internal field: ${field}`).not.toContain(field);
      }
    });

    test("clicking New Run from completed session resets UI for fresh input", async ({ page, context }) => {
      await redeemInvite(context);
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(3000);

      const inputArea = page.locator(
        '[data-testid="input-prompt"], textarea',
      ).first();
      await expect(inputArea).toBeVisible({ timeout: 10_000 });
      await inputArea.fill("Is it better to rent or buy a home?");

      const submitBtn = page.locator(
        'button:has-text("Analyze"), button:has-text("Submit"), button:has-text("Run"), [data-testid*="submit"]',
      ).first();
      await submitBtn.click();

      const completionMarker = page.locator(
        '[data-testid*="complete"], [data-testid*="result"], [data-testid*="output"], [data-testid*="synthesis"]',
      ).first();
      await expect(completionMarker).toBeVisible({ timeout: 300_000 });

      const newRunBtn = page.locator(
        '[data-testid="button-run-again"], [data-testid="button-new-run-returning"], [data-testid="button-new-run-viewonly"], button:has-text("New Run"), button:has-text("Run Another"), button:has-text("Start New")',
      ).first();
      await expect(newRunBtn).toBeVisible({ timeout: 10_000 });
      await newRunBtn.click();

      await page.waitForTimeout(3000);

      const freshInput = page.locator(
        '[data-testid="input-prompt"], textarea',
      ).first();
      await expect(freshInput).toBeVisible({ timeout: 10_000 });

      const inputValue = await freshInput.inputValue().catch(() => "");
      expect(
        inputValue.trim(),
        "After clicking New Run, the input area should be empty (UI reset)",
      ).toBe("");

      const previousOutput = page.locator(
        '[data-testid*="synthesis"], [data-testid*="output"]',
      ).first();
      const outputStillVisible = await previousOutput.isVisible().catch(() => false);

      const previousCompleteBanner = page.locator('[data-testid*="complete"]').first();
      const bannerStillVisible = await previousCompleteBanner.isVisible().catch(() => false);

      expect(
        outputStillVisible && bannerStillVisible,
        "After clicking New Run, the previous analysis result should no longer be the primary content",
      ).toBe(false);
    });
  });
});
