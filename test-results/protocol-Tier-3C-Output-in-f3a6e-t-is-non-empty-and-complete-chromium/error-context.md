# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: protocol.spec.ts >> Tier 3C: Output integrity (standard protocol contract) >> long-form prompt: synthesized output is non-empty and complete
- Location: tests/e2e/protocol.spec.ts:554:3

# Error details

```
TimeoutError: locator.waitFor: Timeout 20000ms exceeded.
Call log:
  - waiting for locator('[data-testid="input-subject"]') to be visible

```

# Test source

```ts
  1   | /**
  2   |  * Layer 3: Behavioral E2E Integrity Tests — Protocol-Centered Architecture
  3   |  *
  4   |  * Tests are organized into four tiers:
  5   |  *   3A — UI Structure (no invite code required, always runs)
  6   |  *   3B — Session Lifecycle (invite code gated)
  7   |  *   3C — Output Integrity (session completes → output non-empty → no internal field leaks)
  8   |  *   3D — IDM Feature-Path (explicitly labelled, invite code gated, IDM mode only)
  9   |  *
  10  |  * Tier 3A tests MUST PASS. If they fail, the protocol is broken at the UI level.
  11  |  * Tier 3B / 3C / 3D tests SKIP with an explicit message when no invite code is set.
  12  |  *
  13  |  * The core output contract for the standard protocol path (route tiers: express,
  14  |  * analysis, psych, creative, full) is:
  15  |  *   - Synthesized output block is present and non-empty
  16  |  *   - Session reaches a completed or sealed status
  17  |  *   - Public response contains no internal field leaks
  18  |  *
  19  |  * IDM-specific assertions (Decision, Why this is the right call, Main risk,
  20  |  * What would change the answer, What to do next, Trust line) are isolated
  21  |  * in Tier 3D and only run when the IDM feature path is explicitly active.
  22  |  */
  23  | 
  24  | import { test, expect, Page, BrowserContext } from "@playwright/test";
  25  | 
  26  | const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:5000";
  27  | const ANALYZE_URL = `${BASE_URL}/?mode=analyze`;
  28  | 
  29  | const INVITE_CODE = process.env.E2E_TEST_INVITE_CODE || "";
  30  | const HAS_INVITE = INVITE_CODE.length > 0;
  31  | 
  32  | /**
  33  |  * Internal field patterns that must NEVER appear in a public session response.
  34  |  * These patterns represent internal system state that should never leak to users.
  35  |  */
  36  | const INTERNAL_FIELD_PATTERNS = [
  37  |   "internalFlags",
  38  |   "adminTelemetry",
  39  |   "phaseExecutor",
  40  |   "inevitab",
  41  |   "decisionOverride",
  42  | ];
  43  | 
  44  | /**
  45  |  * Template artifact strings that indicate incomplete output generation.
  46  |  * These must never appear in any synthesized output returned to the user.
  47  |  */
  48  | const FORBIDDEN_STRINGS = [
  49  |   "[INSERT",
  50  |   "[X]",
  51  |   "TBD",
  52  |   "[PLACEHOLDER",
  53  |   "NaN",
  54  | ];
  55  | 
  56  | const SESSION_TIMEOUT_MS = 900_000;
  57  | 
  58  | async function setInviteCodeCookie(context: BrowserContext): Promise<void> {
  59  |   // Fetch CSRF token first (required for POST endpoints)
  60  |   await context.request.get(`${BASE_URL}/api/health`);
  61  |   const allCookies = await context.cookies([BASE_URL]);
  62  |   const csrfCookie = allCookies.find((c) => c.name === "resonance_csrf");
  63  | 
  64  |   // Redeem the invite code to obtain a proper resonance_session token.
  65  |   // The server sets Set-Cookie: resonance_session=<token> on success,
  66  |   // which Playwright automatically stores in the shared context cookie jar.
  67  |   const response = await context.request.post(
  68  |     `${BASE_URL}/api/public/invite/redeem`,
  69  |     {
  70  |       headers: {
  71  |         "Content-Type": "application/json",
  72  |         "x-csrf-token": csrfCookie?.value ?? "",
  73  |       },
  74  |       data: JSON.stringify({ code: INVITE_CODE, termsAccepted: true }),
  75  |     }
  76  |   );
  77  | 
  78  |   if (!response.ok()) {
  79  |     const body = await response.json().catch(() => ({}));
  80  |     throw new Error(
  81  |       `Invite code redemption failed (${response.status()}): ${JSON.stringify(body)}`
  82  |     );
  83  |   }
  84  | }
  85  | 
  86  | async function submitPrompt(page: Page, prompt: string): Promise<void> {
  87  |   const textarea = page.locator('[data-testid="input-subject"]');
> 88  |   await textarea.waitFor({ state: "visible", timeout: 20_000 });
      |                  ^ TimeoutError: locator.waitFor: Timeout 20000ms exceeded.
  89  |   await textarea.click();
  90  |   await textarea.fill(prompt);
  91  |   const runButton = page.locator('[data-testid="button-run-protocol"]');
  92  |   await runButton.waitFor({ state: "visible", timeout: 10_000 });
  93  |   await runButton.click();
  94  | }
  95  | 
  96  | async function waitForCompletion(page: Page): Promise<void> {
  97  |   // Wait for result-tabs to appear (session is active), then wait for actual output
  98  |   await page.waitForSelector('[data-testid="result-tabs"]', {
  99  |     timeout: SESSION_TIMEOUT_MS,
  100 |   });
  101 |   // Also wait for the actual output content to be rendered
  102 |   await page.waitForSelector('[data-testid="output-text-content"]', {
  103 |     timeout: SESSION_TIMEOUT_MS,
  104 |   });
  105 | }
  106 | 
  107 | async function getOutputText(page: Page): Promise<string> {
  108 |   try {
  109 |     const outputArea = page.locator('[data-testid="output-text-content"]').first();
  110 |     return outputArea.innerText();
  111 |   } catch {
  112 |     return "";
  113 |   }
  114 | }
  115 | 
  116 | async function runSession(
  117 |   page: Page,
  118 |   context: BrowserContext,
  119 |   prompt: string
  120 | ): Promise<string> {
  121 |   if (HAS_INVITE) {
  122 |     await setInviteCodeCookie(context);
  123 |   }
  124 |   await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  125 |   await submitPrompt(page, prompt);
  126 | 
  127 |   // If the pre-scan overlay appears (clarifying questions), skip it so the session starts
  128 |   await page.waitForTimeout(3500);
  129 |   const preScanPanel = page.locator('[data-testid="panel-pre-scan"]');
  130 |   const preScanVisible = await preScanPanel.isVisible().catch(() => false);
  131 |   if (preScanVisible) {
  132 |     const skipBtn = page.locator('[data-testid="button-pre-scan-skip"]');
  133 |     const skipVisible = await skipBtn.isVisible().catch(() => false);
  134 |     if (skipVisible) {
  135 |       await skipBtn.click();
  136 |       await page.waitForTimeout(1000);
  137 |     }
  138 |   }
  139 | 
  140 |   await waitForCompletion(page);
  141 |   return getOutputText(page);
  142 | }
  143 | 
  144 | // ── Tier 3A: UI Structure (always runs) ───────────────────────────────────────
  145 | 
  146 | test.describe("Tier 3A: UI structure (no session required)", () => {
  147 |   test("page loads without JavaScript errors", async ({ page }) => {
  148 |     const jsErrors: string[] = [];
  149 |     page.on("pageerror", (err) => jsErrors.push(err.message));
  150 | 
  151 |     await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
  152 |     await page.waitForTimeout(3000);
  153 | 
  154 |     const fatalErrors = jsErrors.filter(
  155 |       (e) =>
  156 |         !e.includes("ResizeObserver") &&
  157 |         !e.includes("Non-Error promise rejection")
  158 |     );
  159 |     expect(
  160 |       fatalErrors,
  161 |       `Fatal JS errors: ${fatalErrors.join("; ")}`
  162 |     ).toHaveLength(0);
  163 |   });
  164 | 
  165 |   test("page title is branded (not Vite default)", async ({ page }) => {
  166 |     await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
  167 |     const title = await page.title();
  168 |     expect(title, "Title must not be the Vite default").not.toBe("Vite App");
  169 |     expect(title.length, "Title must not be empty").toBeGreaterThan(0);
  170 |   });
  171 | 
  172 |   test("analyze page loads and shows input area", async ({ page }) => {
  173 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  174 |     const textarea = page.locator('[data-testid="input-subject"]');
  175 |     await expect(textarea).toBeVisible({ timeout: 20_000 });
  176 |   });
  177 | 
  178 |   test("analyze page shows run-protocol button", async ({ page }) => {
  179 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  180 |     const runBtn = page.locator('[data-testid="button-run-protocol"]');
  181 |     await expect(runBtn).toBeVisible({ timeout: 20_000 });
  182 |   });
  183 | 
  184 |   test("analyze page idle: input + run button visible, no JS error on load", async ({ page }) => {
  185 |     const jsErrors: string[] = [];
  186 |     page.on("pageerror", (err) => jsErrors.push(err.message));
  187 | 
  188 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
```