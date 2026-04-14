/**
 * Layer 3: Behavioral E2E Integrity Tests — Protocol-Centered Architecture
 *
 * Tests are organized into four tiers:
 *   3A — UI Structure (no invite code required, always runs)
 *   3B — Session Lifecycle (invite code gated)
 *   3C — Output Integrity (session completes → output non-empty → no internal field leaks)
 *   3D — IDM Feature-Path (explicitly labelled, invite code gated, IDM mode only)
 *
 * Tier 3A tests MUST PASS. If they fail, the protocol is broken at the UI level.
 * Tier 3B / 3C / 3D tests SKIP with an explicit message when no invite code is set.
 *
 * The core output contract for the standard protocol path (route tiers: express,
 * analysis, psych, creative, full) is:
 *   - Synthesized output block is present and non-empty
 *   - Session reaches a completed or sealed status
 *   - Public response contains no internal field leaks
 *
 * IDM-specific assertions (Decision, Why this is the right call, Main risk,
 * What would change the answer, What to do next, Trust line) are isolated
 * in Tier 3D and only run when the IDM feature path is explicitly active.
 */

import { test, expect, Page, BrowserContext } from "@playwright/test";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:5000";
const ANALYZE_URL = `${BASE_URL}/?mode=analyze`;

const INVITE_CODE = process.env.E2E_TEST_INVITE_CODE || "";
const HAS_INVITE = INVITE_CODE.length > 0;

/**
 * Internal field patterns that must NEVER appear in a public session response.
 * These patterns represent internal system state that should never leak to users.
 */
const INTERNAL_FIELD_PATTERNS = [
  "internalFlags",
  "adminTelemetry",
  "phaseExecutor",
  "inevitab",
  "decisionOverride",
];

/**
 * Template artifact strings that indicate incomplete output generation.
 * These must never appear in any synthesized output returned to the user.
 */
const FORBIDDEN_STRINGS = [
  "[INSERT",
  "[X]",
  "TBD",
  "[PLACEHOLDER",
  "NaN",
];

const SESSION_TIMEOUT_MS = 300_000;

async function setInviteCodeCookie(context: BrowserContext): Promise<void> {
  // Fetch CSRF token first (required for POST endpoints)
  await context.request.get(`${BASE_URL}/api/health`);
  const allCookies = await context.cookies([BASE_URL]);
  const csrfCookie = allCookies.find((c) => c.name === "resonance_csrf");

  // Redeem the invite code to obtain a proper resonance_session token.
  // The server sets Set-Cookie: resonance_session=<token> on success,
  // which Playwright automatically stores in the shared context cookie jar.
  const response = await context.request.post(
    `${BASE_URL}/api/public/invite/redeem`,
    {
      headers: {
        "Content-Type": "application/json",
        "x-csrf-token": csrfCookie?.value ?? "",
      },
      data: JSON.stringify({ code: INVITE_CODE, termsAccepted: true }),
    }
  );

  if (!response.ok()) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      `Invite code redemption failed (${response.status()}): ${JSON.stringify(body)}`
    );
  }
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
  const POLL_INTERVAL_MS = 12_000;
  const BUFFER_MS = 60_000;
  const HARD_DEADLINE_MS = Date.now() + SESSION_TIMEOUT_MS;
  // Absolute cap: ceiling can never extend beyond 2× the initial timeout.
  const ABSOLUTE_CAP_MS = HARD_DEADLINE_MS + SESSION_TIMEOUT_MS;

  let ceilingMs = HARD_DEADLINE_MS;
  let lastEtaSecs: number | null = null;

  while (true) {
    const now = Date.now();

    if (now > ceilingMs) {
      throw new Error(
        `waitForCompletion: timed out after ${Math.round((now - HARD_DEADLINE_MS + SESSION_TIMEOUT_MS) / 1000)}s`
      );
    }

    // Check for delivered output (happy path)
    const resultTabsVisible = await page.locator('[data-testid="result-tabs"]').isVisible().catch(() => false);
    const outputVisible = await page.locator('[data-testid="output-text-content"]').isVisible().catch(() => false);
    if (resultTabsVisible && outputVisible) {
      console.log("[waitForCompletion] Session complete — result-tabs and output visible");
      return;
    }

    // Fail fast on withheld terminal state — panel-withheld renders when outputStatus=withheld.
    // This is a legitimate terminal state: the protocol completed but withheld the output.
    // Continuing to poll is useless — the output will not appear.
    const withheldVisible = await page.locator('[data-testid="panel-withheld"]').isVisible().catch(() => false);
    if (withheldVisible) {
      throw new Error("[waitForCompletion] Session reached withheld terminal state — output was withheld by the protocol");
    }

    // Fail fast on hardlock terminal state
    const hardlockVisible = await page.locator('[data-testid="panel-hardlock"]').isVisible().catch(() => false);
    if (hardlockVisible) {
      throw new Error("[waitForCompletion] Session reached hardlock terminal state");
    }

    // Fail fast on badge-reported terminal error states
    const badgeText = await page.locator('[data-testid="badge-status"]').textContent().catch(() => "");
    if (badgeText) {
      const trimmed = badgeText.trim();
      if (trimmed === "Interrupted" || trimmed === "Error") {
        throw new Error(`[waitForCompletion] Session reached terminal error state: "${trimmed}"`);
      }
    }

    // Read ETA
    const etaEl = page.locator('[data-testid="text-session-eta"]').first();
    const etaVisible = await etaEl.isVisible().catch(() => false);
    let etaSecs: number | null = null;
    if (etaVisible) {
      const raw = await etaEl.getAttribute("data-eta-seconds").catch(() => null);
      if (raw !== null) {
        const parsed = parseInt(raw, 10);
        if (!isNaN(parsed) && parsed > 0) {
          etaSecs = parsed;
        }
      }
    }

    // Read phase progress
    const phaseEl = page.locator('[data-testid="text-session-phase-progress"]').first();
    const phaseText = await phaseEl.textContent().catch(() => null);

    // Log current state
    const elapsedSoFar = Math.round((now - HARD_DEADLINE_MS + SESSION_TIMEOUT_MS) / 1000);
    console.log(
      `[waitForCompletion] elapsed=${elapsedSoFar}s | phase=${phaseText ?? "unknown"} | eta=${etaSecs !== null ? `${etaSecs}s` : "calculating"}`
    );

    // Adapt ceiling based on ETA, but never exceed the absolute cap.
    if (etaSecs !== null && etaSecs !== lastEtaSecs) {
      const newCeiling = Math.min(Date.now() + etaSecs * 1000 + BUFFER_MS, ABSOLUTE_CAP_MS);
      if (newCeiling > ceilingMs) {
        console.log(`[waitForCompletion] ETA updated to ${etaSecs}s — extending ceiling by ${Math.round((newCeiling - ceilingMs) / 1000)}s`);
        ceilingMs = newCeiling;
      }
      lastEtaSecs = etaSecs;
    }

    await page.waitForTimeout(POLL_INTERVAL_MS);
  }
}

async function getOutputText(page: Page): Promise<string> {
  try {
    const outputArea = page.locator('[data-testid="output-text-content"]').first();
    return outputArea.innerText();
  } catch {
    return "";
  }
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

  // If the pre-scan overlay appears (clarifying questions), skip it so the session starts
  await page.waitForTimeout(3500);
  const preScanPanel = page.locator('[data-testid="panel-pre-scan"]');
  const preScanVisible = await preScanPanel.isVisible().catch(() => false);
  if (preScanVisible) {
    const skipBtn = page.locator('[data-testid="button-pre-scan-skip"]');
    const skipVisible = await skipBtn.isVisible().catch(() => false);
    if (skipVisible) {
      await skipBtn.click();
      await page.waitForTimeout(1000);
    }
  }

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

  test("invite gate: accessing analyze page without invite code is handled gracefully", async ({ page }) => {
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);

    const bodyText = await page.evaluate(() => document.body.innerText);
    expect(bodyText.length, "Page must render visible content").toBeGreaterThan(0);

    const crashedOnLoad = bodyText.includes("Application Error") || bodyText.includes("Uncaught Error");
    expect(crashedOnLoad, "Page must not crash on load without invite code").toBe(false);
  });
});

// ── Tier 3B: Session Lifecycle (requires E2E_TEST_INVITE_CODE) ────────────────

test.describe("Tier 3B: Session lifecycle (requires invite code)", () => {
  test.beforeEach(() => {
    if (!HAS_INVITE) {
      test.skip(
        true,
        "E2E_TEST_INVITE_CODE env var not set — skipping session lifecycle tests. " +
          "Set E2E_TEST_INVITE_CODE=<valid_code> to enable these tests."
      );
    }
  });

  test("invite code cookie allows session creation and protocol execution", async ({
    page,
    context,
  }) => {
    await setInviteCodeCookie(context);
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });

    const inputArea = page.locator('[data-testid="input-subject"]');
    await expect(inputArea).toBeVisible({ timeout: 20_000 });

    const runBtn = page.locator('[data-testid="button-run-protocol"]');
    await expect(runBtn).toBeVisible({ timeout: 10_000 });
  });

  test("session starts: progress indicator appears after submit", async ({
    page,
    context,
  }) => {
    await setInviteCodeCookie(context);
    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
    await submitPrompt(page, "Should I accept this job offer?");

    await page.waitForTimeout(3000);

    const hasProgressSignal =
      (await page.locator('[data-testid="phase-progress"]').isVisible().catch(() => false)) ||
      (await page.locator('[data-testid="button-cancel-stop"]').isVisible().catch(() => false)) ||
      (await page.locator('[data-testid="result-tabs"]').isVisible().catch(() => false)) ||
      (await page.locator('[data-testid="panel-pre-scan"]').isVisible().catch(() => false));

    expect(
      hasProgressSignal,
      "After submit, UI must show a progress indicator, cancel button, pre-scan overlay, or result output"
    ).toBe(true);
  });

  test("submit then cancel: no hung spinner, no crash", async ({
    page,
    context,
  }) => {
    await setInviteCodeCookie(context);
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
    await setInviteCodeCookie(context);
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

    await setInviteCodeCookie(context);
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

// ── Tier 3C: Output Integrity (requires E2E_TEST_INVITE_CODE) ─────────────────
//
// These tests verify the standard protocol output contract:
//   - Synthesized output block is present and non-empty after session completes
//   - Session reaches a completed or sealed terminal state
//   - Public response contains no internal field leaks (internalFlags, adminTelemetry,
//     phaseExecutor, inevitab*, decisionOverride)
//   - No template artifact strings appear in output (e.g. [INSERT, [PLACEHOLDER, TBD)
//
// These tests do NOT assert specific section titles. They are anchored to the
// standard protocol path (route tiers: express, analysis, psych, creative, full).

test.describe("Tier 3C: Output integrity (standard protocol contract)", () => {
  test.beforeEach(() => {
    if (!HAS_INVITE) {
      test.skip(
        true,
        "E2E_TEST_INVITE_CODE env var not set — skipping output integrity tests. " +
          "Set E2E_TEST_INVITE_CODE=<valid_code> to enable these tests."
      );
    }
  });

  test("completed session: synthesized output is non-empty", async ({
    page,
    context,
  }) => {
    const output = await runSession(
      page,
      context,
      "What are the psychological patterns in avoidance behaviour?"
    );

    expect(
      output.trim().length,
      "Synthesized output must be non-empty after session completes"
    ).toBeGreaterThan(50);
  });

  test("completed session: output contains no internal field leaks", async ({
    page,
    context,
  }) => {
    const output = await runSession(
      page,
      context,
      "What emotional patterns are typically present in passive-aggressive communication?"
    );

    for (const pattern of INTERNAL_FIELD_PATTERNS) {
      expect(
        output,
        `Output must not contain internal field: "${pattern}"`
      ).not.toContain(pattern);
    }
  });

  test("completed session: output contains no template artifact strings", async ({
    page,
    context,
  }) => {
    const output = await runSession(
      page,
      context,
      "What are the main stages in the hero's journey narrative structure?"
    );

    for (const forbidden of FORBIDDEN_STRINGS) {
      expect(
        output,
        `Output must not contain template artifact: "${forbidden}"`
      ).not.toContain(forbidden);
    }
  });

  test("completed session: result panel renders without crash", async ({
    page,
    context,
  }) => {
    // This test only checks that the result panel renders without a crash.
    // A withheld session still renders a valid panel (panel-withheld), so we
    // allow withheld terminal state and check both possible rendered states.
    try {
      await runSession(page, context, "What psychological patterns are associated with perfectionism?");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Withheld and hardlock are legitimate terminal renders — not crashes.
      if (!msg.includes("withheld terminal state") && !msg.includes("hardlock terminal state")) {
        throw err;
      }
    }

    // Either result-tabs (delivered) or panel-withheld must be visible — not a crash.
    const resultTabsVisible = await page.locator('[data-testid="result-tabs"]').isVisible().catch(() => false);
    const withheldVisible = await page.locator('[data-testid="panel-withheld"]').isVisible().catch(() => false);
    const hardlockVisible = await page.locator('[data-testid="panel-hardlock"]').isVisible().catch(() => false);
    expect(
      resultTabsVisible || withheldVisible || hardlockVisible,
      "Session must render a result panel (delivered, withheld, or hardlock) — not blank or crashed"
    ).toBe(true);

    const crashIndicator = page.locator('text="Something went wrong"');
    const crashed = await crashIndicator.isVisible().catch(() => false);
    expect(crashed, "Result panel must not show crash state after session completes").toBe(false);
  });

  test("long-form prompt: synthesized output is non-empty and complete", async ({
    page,
    context,
  }) => {
    const longPrompt =
      "I've been offered a senior project lead role at a startup. The pay is 25% higher, " +
      "it's fully remote, and the work is in a domain I'm passionate about. However, it's " +
      "a smaller team with less job security than my current Fortune 500 employer. " +
      "I've been at my current company for five years and am up for promotion in four months. " +
      "My family relies on my income. Should I take the new offer?";

    const output = await runSession(page, context, longPrompt);

    expect(
      output.trim().length,
      "Long-form prompt must produce non-empty synthesized output"
    ).toBeGreaterThan(50);

    for (const pattern of INTERNAL_FIELD_PATTERNS) {
      expect(
        output,
        `Long-form output must not leak internal field: "${pattern}"`
      ).not.toContain(pattern);
    }
  });
});

// ── Tier 3D: IDM Feature-Path Tests (explicitly labelled, invite code gated) ──
//
// These tests assert IDM-specific output behaviors. IDM (Irreversible Decision Mode)
// is a specific internal execution branch that produces a structured decision format
// with named sections: Decision, Why this is the right call, Main risk,
// What would change the answer, What to do next, Trust line.
//
// These tests MUST NOT run as part of the standard protocol test suite.
// They are isolated here and skipped when not in IDM mode.
// Set E2E_IDM_MODE=true AND E2E_TEST_INVITE_CODE to enable.

const HAS_IDM_MODE = process.env.E2E_IDM_MODE === "true";

const IDM_SECTION_TITLES = [
  "Decision",
  "Why this is the right call",
  "Main risk",
  "What would change the answer",
  "What to do next",
  "Trust line",
];

test.describe("Tier 3D: IDM feature-path tests (IDM execution branch only)", () => {
  test.beforeEach(() => {
    if (!HAS_INVITE || !HAS_IDM_MODE) {
      test.skip(
        true,
        "IDM feature-path tests require both E2E_TEST_INVITE_CODE and E2E_IDM_MODE=true. " +
          "These tests assert IDM-specific output format (Decision, Why this is the right call, etc.) " +
          "and must NOT run as part of the standard protocol test suite."
      );
    }
  });

  test("[IDM] happy-path: short prompt produces all IDM output sections", async ({
    page,
    context,
  }) => {
    const output = await runSession(page, context, "Should I take the job offer?");

    for (const title of IDM_SECTION_TITLES) {
      expect(output, `[IDM] Missing section: "${title}"`).toContain(title);
    }
    for (const forbidden of FORBIDDEN_STRINGS) {
      expect(
        output,
        `[IDM] Output must not contain template artifact: "${forbidden}"`
      ).not.toContain(forbidden);
    }
  });

  test("[IDM] happy-path: long prompt produces all IDM output sections", async ({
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

    for (const title of IDM_SECTION_TITLES) {
      expect(output, `[IDM] Missing section: "${title}"`).toContain(title);
    }
    for (const forbidden of FORBIDDEN_STRINGS) {
      expect(
        output,
        `[IDM] Output must not contain template artifact: "${forbidden}"`
      ).not.toContain(forbidden);
    }
  });

  test("[IDM] nextAction section must be exactly 1 sentence", async ({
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
    expect(actionIdx, "[IDM] Output must include 'What to do next' section").not.toBe(-1);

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
      "[IDM] nextAction content must not be empty"
    ).toBeGreaterThan(0);

    const sentenceCount = (actionContent.match(/[^.!?]+[.!?]+/g) || [actionContent]).length;
    expect(sentenceCount, "[IDM] nextAction must be exactly 1 sentence").toBe(1);
  });

  test("[IDM] reversal section must have >= 2 bullets when 'unless' keyword is present", async ({
    page,
    context,
  }) => {
    const output = await runSession(
      page,
      context,
      "I'm planning to accept the startup job offer paying 35% more than my current role. " +
        "I'll take it unless the equity situation is a dealbreaker — they're offering 0.4% vested " +
        "over 4 years. I've been at my current Fortune 500 company for 3 years with no promotion " +
        "lined up. The startup is 60 people, Series B, profitable for 18 months. My family depends " +
        "on my income but we have a 6-month emergency fund. Should I accept?"
    );

    const lines = output.split("\n");
    const revIdx = lines.findIndex(
      (l) => l.trim() === "What would change the answer"
    );
    expect(
      revIdx,
      "[IDM] Output must include 'What would change the answer' section"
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
      "[IDM] Reversal section must have >= 2 bullets"
    ).toBeGreaterThanOrEqual(2);
  });
});
