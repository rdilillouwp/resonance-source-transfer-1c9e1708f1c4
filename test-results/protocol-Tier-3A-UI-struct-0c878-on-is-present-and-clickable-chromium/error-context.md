# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: protocol.spec.ts >> Tier 3A: UI structure (no session required) >> sidebar toggle button is present and clickable
- Location: tests/e2e/protocol.spec.ts:328:3

# Error details

```
Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:5000/?mode=analyze
Call log:
  - navigating to "http://localhost:5000/?mode=analyze", waiting until "domcontentloaded"

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - generic [ref=e6]:
    - heading "This site can’t be reached" [level=1] [ref=e7]
    - paragraph [ref=e8]:
      - strong [ref=e9]: localhost
      - text: refused to connect.
    - generic [ref=e10]:
      - paragraph [ref=e11]: "Try:"
      - list [ref=e12]:
        - listitem [ref=e13]: Checking the connection
        - listitem [ref=e14]:
          - link "Checking the proxy and the firewall" [ref=e15] [cursor=pointer]:
            - /url: "#buttons"
    - generic [ref=e16]: ERR_CONNECTION_REFUSED
  - generic [ref=e17]:
    - button "Reload" [ref=e19] [cursor=pointer]
    - button "Details" [ref=e20] [cursor=pointer]
```

# Test source

```ts
  229 |       floatBox.y + floatBox.height < inputBox.y ||
  230 |       floatBox.y > inputBox.y + inputBox.height
  231 |     );
  232 |     expect(overlap, "Floating mini cog must not overlap input area").toBe(
  233 |       false
  234 |     );
  235 |   });
  236 | 
  237 |   test("main cog click: phase detail panel opens (skips if sigil not visible on idle)", async ({ page }) => {
  238 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  239 |     await page.waitForTimeout(2000);
  240 | 
  241 |     const sigil = page.locator('[data-testid="engine-sigil"]');
  242 |     const sigilVisible = await sigil.isVisible().catch(() => false);
  243 |     if (!sigilVisible) {
  244 |       test.skip(
  245 |         true,
  246 |         "Engine sigil not visible on idle page — requires active session. " +
  247 |           "This test runs after a session completes in Tier 3B."
  248 |       );
  249 |       return;
  250 |     }
  251 | 
  252 |     await sigil.click();
  253 |     await page.waitForTimeout(600);
  254 | 
  255 |     const panel = page.locator('[data-testid="phase-detail-panel"]');
  256 |     const opened = await panel.isVisible().catch(() => false);
  257 |     if (!opened) return;
  258 | 
  259 |     const closeBtn = page.locator('[data-testid="button-close-phase-panel"]');
  260 |     const closeBtnVisible = await closeBtn.isVisible().catch(() => false);
  261 |     if (closeBtnVisible) {
  262 |       await closeBtn.click();
  263 |       await page.waitForTimeout(400);
  264 |       const stillOpen = await panel.isVisible().catch(() => false);
  265 |       expect(stillOpen, "Panel must close after clicking close button").toBe(
  266 |         false
  267 |       );
  268 |     }
  269 |   });
  270 | 
  271 |   test("after panel close, input area is still clickable (skips if panel not accessible on idle)", async ({ page }) => {
  272 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  273 |     await page.waitForTimeout(2000);
  274 | 
  275 |     const sigil = page.locator('[data-testid="engine-sigil"]');
  276 |     const sigilVisible = await sigil.isVisible().catch(() => false);
  277 |     if (!sigilVisible) {
  278 |       const input = page.locator('[data-testid="input-subject"]');
  279 |       await expect(input).toBeVisible({ timeout: 5000 });
  280 |       await input.click();
  281 |       return;
  282 |     }
  283 | 
  284 |     await sigil.click();
  285 |     await page.waitForTimeout(500);
  286 | 
  287 |     const panel = page.locator('[data-testid="phase-detail-panel"]');
  288 |     const isOpen = await panel.isVisible().catch(() => false);
  289 |     if (!isOpen) {
  290 |       return;
  291 |     }
  292 | 
  293 |     const backdrop = page.locator('[data-testid="phase-detail-backdrop"]');
  294 |     const backdropVisible = await backdrop.isVisible().catch(() => false);
  295 |     if (backdropVisible) {
  296 |       await backdrop.click().catch(() => {});
  297 |     } else {
  298 |       const closeBtn = page.locator('[data-testid="button-close-phase-panel"]');
  299 |       await closeBtn.click().catch(() => {});
  300 |     }
  301 |     await page.waitForTimeout(500);
  302 | 
  303 |     const overlay = page.locator('[data-testid="phase-detail-overlay"]');
  304 |     const overlayStillVisible = await overlay.isVisible().catch(() => false);
  305 |     expect(
  306 |       overlayStillVisible,
  307 |       "Overlay must be gone after closing panel"
  308 |     ).toBe(false);
  309 | 
  310 |     const input = page.locator('[data-testid="input-subject"]');
  311 |     await expect(input).toBeVisible({ timeout: 5000 });
  312 |     await input.click();
  313 |   });
  314 | 
  315 |   test("Δ (delta) symbol renders as proper Unicode on page load", async ({
  316 |     page,
  317 |   }) => {
  318 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  319 |     await page.waitForTimeout(2000);
  320 | 
  321 |     const bodyText = await page.evaluate(() => document.body.innerText);
  322 |     if (bodyText.includes("\u0394") || bodyText.includes("Δ")) {
  323 |       expect(bodyText).not.toContain("\u00ce\u0094");
  324 |       expect(bodyText).not.toContain("â€¢");
  325 |     }
  326 |   });
  327 | 
  328 |   test("sidebar toggle button is present and clickable", async ({ page }) => {
> 329 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
      |                ^ Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:5000/?mode=analyze
  330 |     const toggleBtn = page.locator('[data-testid="button-sidebar-toggle"]');
  331 |     const visible = await toggleBtn.isVisible({ timeout: 15_000 }).catch(() => false);
  332 |     if (visible) {
  333 |       await toggleBtn.click();
  334 |       await page.waitForTimeout(300);
  335 |     }
  336 |   });
  337 | 
  338 |   test("invite gate: accessing analyze page without invite code is handled gracefully", async ({ page }) => {
  339 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  340 |     await page.waitForTimeout(2000);
  341 | 
  342 |     const bodyText = await page.evaluate(() => document.body.innerText);
  343 |     expect(bodyText.length, "Page must render visible content").toBeGreaterThan(0);
  344 | 
  345 |     const crashedOnLoad = bodyText.includes("Application Error") || bodyText.includes("Uncaught Error");
  346 |     expect(crashedOnLoad, "Page must not crash on load without invite code").toBe(false);
  347 |   });
  348 | });
  349 | 
  350 | // ── Tier 3B: Session Lifecycle (requires E2E_TEST_INVITE_CODE) ────────────────
  351 | 
  352 | test.describe("Tier 3B: Session lifecycle (requires invite code)", () => {
  353 |   test.beforeEach(() => {
  354 |     if (!HAS_INVITE) {
  355 |       test.skip(
  356 |         true,
  357 |         "E2E_TEST_INVITE_CODE env var not set — skipping session lifecycle tests. " +
  358 |           "Set E2E_TEST_INVITE_CODE=<valid_code> to enable these tests."
  359 |       );
  360 |     }
  361 |   });
  362 | 
  363 |   test("invite code cookie allows session creation and protocol execution", async ({
  364 |     page,
  365 |     context,
  366 |   }) => {
  367 |     await setInviteCodeCookie(context);
  368 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  369 | 
  370 |     const inputArea = page.locator('[data-testid="input-subject"]');
  371 |     await expect(inputArea).toBeVisible({ timeout: 20_000 });
  372 | 
  373 |     const runBtn = page.locator('[data-testid="button-run-protocol"]');
  374 |     await expect(runBtn).toBeVisible({ timeout: 10_000 });
  375 |   });
  376 | 
  377 |   test("session starts: progress indicator appears after submit", async ({
  378 |     page,
  379 |     context,
  380 |   }) => {
  381 |     await setInviteCodeCookie(context);
  382 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  383 |     await submitPrompt(page, "Should I accept this job offer?");
  384 | 
  385 |     await page.waitForTimeout(3000);
  386 | 
  387 |     const hasProgressSignal =
  388 |       (await page.locator('[data-testid="phase-progress"]').isVisible().catch(() => false)) ||
  389 |       (await page.locator('[data-testid="button-cancel-stop"]').isVisible().catch(() => false)) ||
  390 |       (await page.locator('[data-testid="result-tabs"]').isVisible().catch(() => false)) ||
  391 |       (await page.locator('[data-testid="panel-pre-scan"]').isVisible().catch(() => false));
  392 | 
  393 |     expect(
  394 |       hasProgressSignal,
  395 |       "After submit, UI must show a progress indicator, cancel button, pre-scan overlay, or result output"
  396 |     ).toBe(true);
  397 |   });
  398 | 
  399 |   test("submit then cancel: no hung spinner, no crash", async ({
  400 |     page,
  401 |     context,
  402 |   }) => {
  403 |     await setInviteCodeCookie(context);
  404 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  405 |     await submitPrompt(page, "Should I accept the job at the startup?");
  406 | 
  407 |     await page.waitForTimeout(3000);
  408 | 
  409 |     const cancelBtn = page.locator('[data-testid="button-cancel-stop"]');
  410 |     const cancelVisible = await cancelBtn.isVisible().catch(() => false);
  411 |     if (cancelVisible) {
  412 |       await cancelBtn.click();
  413 |       await page.waitForTimeout(1500);
  414 |     }
  415 | 
  416 |     const stillRunning = await cancelBtn.isVisible().catch(() => false);
  417 |     expect(stillRunning, "Cancel must dismiss the running state").toBe(false);
  418 | 
  419 |     const crashIndicator = page.locator('text="Something went wrong"');
  420 |     const crashed = await crashIndicator.isVisible().catch(() => false);
  421 |     expect(crashed, "UI must not crash after cancel").toBe(false);
  422 |   });
  423 | 
  424 |   test("navigate away and return: input area is still accessible", async ({
  425 |     page,
  426 |     context,
  427 |   }) => {
  428 |     await setInviteCodeCookie(context);
  429 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
```