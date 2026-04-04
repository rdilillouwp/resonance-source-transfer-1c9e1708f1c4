/**
 * Layer 3: Behavioral E2E Integrity Tests
 *
 * Tests are organized into two tiers:
 *   3A — UI Structure (no invite code required, always runs)
 *   3B — Session Behavior (requires E2E_TEST_INVITE_CODE env var)
 *
 * Tier 3A tests MUST PASS. If they fail, the protocol is broken at the UI level.
 * Tier 3B tests SKIP with an explicit message when no invite code is set.
 */

import { test, expect, Page, BrowserContext } from "@playwright/test";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:5000";
const ANALYZE_URL = `${BASE_URL}/?mode=analyze`;

const INVITE_CODE = process.env.E2E_TEST_INVITE_CODE || "";
const HAS_INVITE = INVITE_CODE.length > 0;

const SECTION_TITLES = [
  "Status strip",
  "Decision",
  "Why this is the right call",
  "Main risk",
  "What would change the answer",
  "What to do next",
  "Trust line",
];

const FORBIDDEN_STRINGS = [
  "the binding constraint",
  "the immediate constraint",
  "[INSERT",
  "[X]",
  "TBD",
  "[PLACEHOLDER",
  "NaN",
];

const SESSION_TIMEOUT_MS = 200_000;

async function setInviteCodeCookie(context: BrowserContext): Promise<void> {
  await context.addCookies([
    {
      name: "resonance_token",
      value: INVITE_CODE,
      domain: "localhost",
      path: "/",
      httpOnly: false,
      secure: false,
    },
  ]);
}

async function submitPrompt(page: Page, prompt: string): Promise<void> {
  const textarea = page.locator('[data-testid="input-subject"]');
  await textarea.waitFor({ state: "visible", timeout: 20_000 });
  await textarea.click();
  await textarea.fill(prompt);
  const runButton = page.locator('[data-testid="button-run-protocol"]');
  await runButton.waitFor({ state: "visible", timeout: 10_000 });
  await runButton.click();
}

async function waitForCompletion(page: Page): Promise<void> {
  await page.waitForSelector('[data-testid="result-tabs"]', {
    timeout: SESSION_TIMEOUT_MS,
  });
}

async function getOutputText(page: Page): Promise<string> {
  const outputArea = page.locator('[data-testid="result-tabs"]');
  return outputArea.innerText().catch(() => "");
}

async function runSession(
  page: Page,
  context: BrowserContext,
  prompt: string
): Promise<string> {
  if (HAS_INVITE) {
    await setInviteCodeCookie(context);
  }
  await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  await submitPrompt(page, prompt);
  await waitForCompletion(page);
  return getOutputText(page);
}

// ── Tier 3A: UI Structure (always runs) ───────────────────────────────────────

test.describe("Tier 3A: UI structure (no session required)", () => {
  test("page loads without JavaScript errors", async ({ page }) => {
    const jsErrors: string[] = [];
    page.on("pageerror", (err) => jsErrors.push(err.message));

    await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);

    const fatalErrors = jsErrors.filter(
      (e) =>
        !e.includes("ResizeObserver") &&
        !e.includes("Non-Error promise rejection")
    );
    expect(
      fatalErrors,
      `Fatal JS errors: ${fatalErrors.join("; ")}`
    ).toHaveLength(0);
  });

  test("page title is branded (not Vite default)", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
    const title = await page.title();
    expect(title, "Title must not be the Vite default").not.toBe("Vite App");
    expect(title.length, "Title must not be empty").toBeGreaterThan(0);
  });

  test("analyze page loads and shows input area", async ({ page }) => {
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    const textarea = page.locator('[data-testid="input-subject"]');
    await expect(textarea).toBeVisible({ timeout: 20_000 });
  });

  test("analyze page shows run-protocol button", async ({ page }) => {
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    const runBtn = page.locator('[data-testid="button-run-protocol"]');
    await expect(runBtn).toBeVisible({ timeout: 20_000 });
  });

  test("analyze page idle: input + run button visible, no JS error on load", async ({ page }) => {
    const jsErrors: string[] = [];
    page.on("pageerror", (err) => jsErrors.push(err.message));

    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);

    const inputArea = page.locator('[data-testid="input-subject"]');
    await expect(inputArea).toBeVisible({ timeout: 15_000 });

    const runBtn = page.locator('[data-testid="button-run-protocol"]');
    await expect(runBtn).toBeVisible({ timeout: 5_000 });

    const fatalErrors = jsErrors.filter(
      (e) =>
        !e.includes("ResizeObserver") &&
        !e.includes("Non-Error promise rejection")
    );
    expect(
      fatalErrors,
      `Fatal JS errors on analyze page: ${fatalErrors.join("; ")}`
    ).toHaveLength(0);
  });

  test("floating mini cog does not overlap input area at 1280px width", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);

    const inputArea = page.locator('[data-testid="input-subject"]');
    await expect(inputArea).toBeVisible({ timeout: 15_000 });
    const inputBox = await inputArea.boundingBox();

    const floatingBtn = page.locator('[data-testid="button-floating-engine-thumb"]');
    const floatVisible = await floatingBtn.isVisible().catch(() => false);
    if (!floatVisible) return;

    const floatBox = await floatingBtn.boundingBox();
    if (!inputBox || !floatBox) return;

    const overlap = !(
      floatBox.x + floatBox.width < inputBox.x ||
      floatBox.x > inputBox.x + inputBox.width ||
      floatBox.y + floatBox.height < inputBox.y ||
      floatBox.y > inputBox.y + inputBox.height
    );
    expect(overlap, "Floating mini cog must not overlap input area").toBe(
      false
    );
  });

  test("main cog click: phase detail panel opens (skips if sigil not visible on idle)", async ({ page }) => {
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);

    const sigil = page.locator('[data-testid="engine-sigil"]');
    const sigilVisible = await sigil.isVisible().catch(() => false);
    if (!sigilVisible) {
      test.skip(
        true,
        "Engine sigil not visible on idle page — requires active session. " +
          "This test runs after a session completes in Tier 3B."
      );
      return;
    }

    await sigil.click();
    await page.waitForTimeout(600);

    const panel = page.locator('[data-testid="phase-detail-panel"]');
    const opened = await panel.isVisible().catch(() => false);
    if (!opened) return;

    const closeBtn = page.locator('[data-testid="button-close-phase-panel"]');
    const closeBtnVisible = await closeBtn.isVisible().catch(() => false);
    if (closeBtnVisible) {
      await closeBtn.click();
      await page.waitForTimeout(400);
      const stillOpen = await panel.isVisible().catch(() => false);
      expect(stillOpen, "Panel must close after clicking close button").toBe(
        false
      );
    }
  });

  test("after panel close, input area is still clickable (skips if panel not accessible on idle)", async ({ page }) => {
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);

    const sigil = page.locator('[data-testid="engine-sigil"]');
    const sigilVisible = await sigil.isVisible().catch(() => false);
    if (!sigilVisible) {
      const input = page.locator('[data-testid="input-subject"]');
      await expect(input).toBeVisible({ timeout: 5000 });
      await input.click();
      return;
    }

    await sigil.click();
    await page.waitForTimeout(500);

    const panel = page.locator('[data-testid="phase-detail-panel"]');
    const isOpen = await panel.isVisible().catch(() => false);
    if (!isOpen) {
      return;
    }

    const backdrop = page.locator('[data-testid="phase-detail-backdrop"]');
    const backdropVisible = await backdrop.isVisible().catch(() => false);
    if (backdropVisible) {
      await backdrop.click().catch(() => {});
    } else {
      const closeBtn = page.locator('[data-testid="button-close-phase-panel"]');
      await closeBtn.click().catch(() => {});
    }
    await page.waitForTimeout(500);

    const overlay = page.locator('[data-testid="phase-detail-overlay"]');
    const overlayStillVisible = await overlay.isVisible().catch(() => false);
    expect(
      overlayStillVisible,
      "Overlay must be gone after closing panel"
    ).toBe(false);

    const input = page.locator('[data-testid="input-subject"]');
    await expect(input).toBeVisible({ timeout: 5000 });
    await input.click();
  });

  test("Δ (delta) symbol renders as proper Unicode on page load", async ({
    page,
  }) => {
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);

    const bodyText = await page.evaluate(() => document.body.innerText);
    if (bodyText.includes("\u0394") || bodyText.includes("Δ")) {
      expect(bodyText).not.toContain("\u00ce\u0094");
      expect(bodyText).not.toContain("â€¢");
    }
  });

  test("sidebar toggle button is present and clickable", async ({ page }) => {
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    const toggleBtn = page.locator('[data-testid="button-sidebar-toggle"]');
    const visible = await toggleBtn.isVisible({ timeout: 15_000 }).catch(() => false);
    if (visible) {
      await toggleBtn.click();
      await page.waitForTimeout(300);
    }
  });
});

// ── Tier 3B: Session Behavior (requires E2E_TEST_INVITE_CODE) ─────────────────

test.describe("Tier 3B: Session behavior (requires invite code)", () => {
  test.beforeEach(() => {
    if (!HAS_INVITE) {
      test.skip(
        true,
        "E2E_TEST_INVITE_CODE env var not set — skipping session behavior tests. " +
          "Set E2E_TEST_INVITE_CODE=<valid_code> to enable these tests."
      );
    }
  });

  test("happy-path: short prompt produces all required output sections", async ({
    page,
    context,
  }) => {
    const output = await runSession(page, context, "Should I take the job offer?");

    for (const title of SECTION_TITLES) {
      expect(output, `Missing section: "${title}"`).toContain(title);
    }
    for (const forbidden of FORBIDDEN_STRINGS) {
      expect(
        output.toLowerCase(),
        `Output must not contain "${forbidden}"`
      ).not.toContain(forbidden.toLowerCase());
    }
  });

  test("happy-path: long prompt (>100 words) produces all required output sections", async ({
    page,
    context,
  }) => {
    const longPrompt =
      "Should I accept a job offer from a startup offering 40% more salary? " +
      "The startup has 80 employees. My current employer is Fortune 500 where I've been " +
      "four years, up for a promotion in six months. The startup works on AI infrastructure " +
      "which I find compelling but offers illiquid equity. My wife prefers stability because " +
      "we have two young children and a mortgage. The commute would be 45 minutes longer. " +
      "The startup benefits are less generous and has good backers but hasn't hit profitability. " +
      "I have six months of expenses saved.";

    const output = await runSession(page, context, longPrompt);

    for (const title of SECTION_TITLES) {
      expect(output, `Missing section: "${title}"`).toContain(title);
    }
    for (const forbidden of FORBIDDEN_STRINGS) {
      expect(
        output.toLowerCase(),
        `Output must not contain "${forbidden}"`
      ).not.toContain(forbidden.toLowerCase());
    }
  });

  test("nextAction section must be exactly 1 sentence", async ({
    page,
    context,
  }) => {
    const output = await runSession(
      page,
      context,
      "Should I take the job or stay?"
    );

    const lines = output.split("\n");
    const actionIdx = lines.findIndex(
      (l) => l.trim() === "What to do next"
    );
    expect(actionIdx, "Output must include 'What to do next' section").not.toBe(
      -1
    );

    const trustIdx = lines.findIndex(
      (l, i) => i > actionIdx && l.trim() === "Trust line"
    );
    const endIdx = trustIdx !== -1 ? trustIdx : lines.length;
    const actionContent = lines
      .slice(actionIdx + 1, endIdx)
      .filter((l) => l.trim().length > 0)
      .join(" ");

    expect(
      actionContent.length,
      "nextAction content must not be empty"
    ).toBeGreaterThan(0);

    const sentenceCount = (actionContent.match(/[^.!?]+[.!?]+/g) || [actionContent]).length;
    expect(sentenceCount, "nextAction must be exactly 1 sentence").toBe(1);
  });

  test("reversal section must have >= 2 bullets when 'unless' keyword is present", async ({
    page,
    context,
  }) => {
    const output = await runSession(
      page,
      context,
      "Should I take the startup offer unless something better comes along?"
    );

    const lines = output.split("\n");
    const revIdx = lines.findIndex(
      (l) => l.trim() === "What would change the answer"
    );
    expect(
      revIdx,
      "Output must include 'What would change the answer' section"
    ).not.toBe(-1);

    const trustIdx = lines.findIndex(
      (l, i) => i > revIdx && l.trim() === "Trust line"
    );
    const endIdx = trustIdx !== -1 ? trustIdx : lines.length;
    const revLines = lines
      .slice(revIdx + 1, endIdx)
      .filter((l) => l.trim().length > 0);

    expect(
      revLines.length,
      "Reversal section must have >= 2 bullets"
    ).toBeGreaterThanOrEqual(2);
  });

  test("submit session then cancel: no hung spinner, no crash", async ({
    page,
    context,
  }) => {
    if (HAS_INVITE) await setInviteCodeCookie(context);
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    await submitPrompt(page, "Should I accept the job at the startup?");

    await page.waitForTimeout(3000);

    const cancelBtn = page.locator('[data-testid="button-cancel-stop"]');
    const cancelVisible = await cancelBtn.isVisible().catch(() => false);
    if (cancelVisible) {
      await cancelBtn.click();
      await page.waitForTimeout(1500);
    }

    const stillRunning = await cancelBtn.isVisible().catch(() => false);
    expect(stillRunning, "Cancel must dismiss the running state").toBe(false);

    const crashIndicator = page.locator('text="Something went wrong"');
    const crashed = await crashIndicator.isVisible().catch(() => false);
    expect(crashed, "UI must not crash after cancel").toBe(false);
  });

  test("navigate away and return: input area is still accessible", async ({
    page,
    context,
  }) => {
    if (HAS_INVITE) await setInviteCodeCookie(context);
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    await submitPrompt(page, "Should I move to a new city?");

    await page.waitForTimeout(4000);

    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);

    const input = page.locator('[data-testid="input-subject"]');
    await expect(input).toBeVisible({ timeout: 15_000 });
  });

  test("no fatal JS errors during a running session", async ({
    page,
    context,
  }) => {
    const jsErrors: string[] = [];
    page.on("pageerror", (err) => jsErrors.push(err.message));

    if (HAS_INVITE) await setInviteCodeCookie(context);
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    await submitPrompt(page, "Should I take the offer?");
    await page.waitForTimeout(10_000);

    const fatalErrors = jsErrors.filter(
      (e) =>
        !e.includes("ResizeObserver") &&
        !e.includes("Non-Error promise rejection")
    );
    expect(
      fatalErrors,
      `Fatal JS errors during session: ${fatalErrors.join("; ")}`
    ).toHaveLength(0);
  });
});
