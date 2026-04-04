# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: protocol.spec.ts >> Tier 3A: UI structure (no session required) >> after panel close, input area is still clickable (skips if panel not accessible on idle)
- Location: tests/e2e/protocol.spec.ts:271:3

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
  189 |     await page.waitForTimeout(2000);
  190 | 
  191 |     const inputArea = page.locator('[data-testid="input-subject"]');
  192 |     await expect(inputArea).toBeVisible({ timeout: 15_000 });
  193 | 
  194 |     const runBtn = page.locator('[data-testid="button-run-protocol"]');
  195 |     await expect(runBtn).toBeVisible({ timeout: 5_000 });
  196 | 
  197 |     const fatalErrors = jsErrors.filter(
  198 |       (e) =>
  199 |         !e.includes("ResizeObserver") &&
  200 |         !e.includes("Non-Error promise rejection")
  201 |     );
  202 |     expect(
  203 |       fatalErrors,
  204 |       `Fatal JS errors on analyze page: ${fatalErrors.join("; ")}`
  205 |     ).toHaveLength(0);
  206 |   });
  207 | 
  208 |   test("floating mini cog does not overlap input area at 1280px width", async ({
  209 |     page,
  210 |   }) => {
  211 |     await page.setViewportSize({ width: 1280, height: 800 });
  212 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  213 |     await page.waitForTimeout(1000);
  214 | 
  215 |     const inputArea = page.locator('[data-testid="input-subject"]');
  216 |     await expect(inputArea).toBeVisible({ timeout: 15_000 });
  217 |     const inputBox = await inputArea.boundingBox();
  218 | 
  219 |     const floatingBtn = page.locator('[data-testid="button-floating-engine-thumb"]');
  220 |     const floatVisible = await floatingBtn.isVisible().catch(() => false);
  221 |     if (!floatVisible) return;
  222 | 
  223 |     const floatBox = await floatingBtn.boundingBox();
  224 |     if (!inputBox || !floatBox) return;
  225 | 
  226 |     const overlap = !(
  227 |       floatBox.x + floatBox.width < inputBox.x ||
  228 |       floatBox.x > inputBox.x + inputBox.width ||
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
> 272 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
      |                ^ Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:5000/?mode=analyze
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
  329 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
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
```