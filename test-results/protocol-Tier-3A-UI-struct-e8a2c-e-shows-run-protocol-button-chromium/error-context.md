# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: protocol.spec.ts >> Tier 3A: UI structure (no session required) >> analyze page shows run-protocol button
- Location: tests/e2e/protocol.spec.ts:178:3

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
  79  |     const body = await response.json().catch(() => ({}));
  80  |     throw new Error(
  81  |       `Invite code redemption failed (${response.status()}): ${JSON.stringify(body)}`
  82  |     );
  83  |   }
  84  | }
  85  | 
  86  | async function submitPrompt(page: Page, prompt: string): Promise<void> {
  87  |   const textarea = page.locator('[data-testid="input-subject"]');
  88  |   await textarea.waitFor({ state: "visible", timeout: 20_000 });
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
> 179 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
      |                ^ Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:5000/?mode=analyze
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
  272 |     await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded" });
  273 |     await page.waitForTimeout(2000);
  274 | 
  275 |     const sigil = page.locator('[data-testid="engine-sigil"]');
  276 |     const sigilVisible = await sigil.isVisible().catch(() => false);
  277 |     if (!sigilVisible) {
  278 |       const input = page.locator('[data-testid="input-subject"]');
  279 |       await expect(input).toBeVisible({ timeout: 5000 });
```