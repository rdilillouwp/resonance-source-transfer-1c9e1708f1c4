# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: protocol.spec.ts >> Tier 3C: Output integrity (standard protocol contract) >> completed session: result panel renders without crash
- Location: tests/e2e/protocol.spec.ts:540:3

# Error details

```
TimeoutError: page.waitForSelector: Timeout 900000ms exceeded.
Call log:
  - waiting for locator('[data-testid="output-text-content"]') to be visible

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - region "Notifications (F8)":
    - list
  - generic [ref=e4]:
    - generic [ref=e5]:
      - generic [ref=e8]:
        - button "Return to Resonance home" [ref=e10] [cursor=pointer]:
          - generic [ref=e11]:
            - img [ref=e13]
            - generic [ref=e24]:
              - generic [ref=e25]: RESONANCE
              - generic [ref=e26]: AI Content Analysis
          - generic [ref=e29]: ONLINE
        - generic [ref=e30]:
          - generic [ref=e32]: NAVIGATION
          - list [ref=e35]:
            - listitem [ref=e36]:
              - button "Overview" [ref=e37] [cursor=pointer]:
                - img [ref=e38]
                - generic [ref=e40]: Overview
            - listitem [ref=e41]:
              - button "Analyze" [ref=e42] [cursor=pointer]:
                - img [ref=e43]
                - generic [ref=e45]: Analyze
            - listitem [ref=e46]:
              - button "Reviews" [ref=e47] [cursor=pointer]:
                - img [ref=e48]
                - generic [ref=e50]: Reviews
            - listitem [ref=e51]:
              - button "Benchmarks" [ref=e52] [cursor=pointer]:
                - img [ref=e53]
                - generic [ref=e55]: Benchmarks
        - generic [ref=e57]:
          - generic [ref=e58]:
            - generic [ref=e59]: Status
            - generic [ref=e62]: Ready
          - button "Request API access" [ref=e64] [cursor=pointer]:
            - img [ref=e65]
            - generic [ref=e67]: API Access
          - button "Keyboard shortcuts" [ref=e68] [cursor=pointer]:
            - img [ref=e69]
            - generic [ref=e71]: Shortcuts
            - generic [ref=e72]: "?"
          - button "Admin access panel" [ref=e73] [cursor=pointer]:
            - img [ref=e74]
            - generic [ref=e77]: Admin Access
          - paragraph [ref=e79]: Patent Pending - All Rights Reserved · Provisional Patent No. 63/804,085
      - main [ref=e80]:
        - generic [ref=e83]: All Systems Operational
        - generic [ref=e84]:
          - generic [ref=e85]:
            - button "Toggle Sidebar" [ref=e86] [cursor=pointer]:
              - img
              - generic [ref=e87]: Toggle Sidebar
            - generic [ref=e89]: Analyze
          - generic [ref=e91]: RESONANCE
        - main [ref=e93]:
          - generic [ref=e94]:
            - img [ref=e95]
            - generic [ref=e97]:
              - generic [ref=e98]: Analysis Failed
              - generic [ref=e99]: Analysis encountered an error but partial results are available below. Your credits have been refunded.
            - button "Try Again" [ref=e100] [cursor=pointer]
          - generic [ref=e101]:
            - button "Engine legend" [ref=e104]:
              - img [ref=e105]
            - 'generic "Resonance analysis engine. Status: FAILED. 14 of 14 steps completed." [ref=e108] [cursor=pointer]':
              - img [ref=e109]:
                - generic [ref=e112]:
                  - generic [ref=e119]: CATALOGUE
                  - generic [ref=e124]: DECOMPOSE
                  - generic [ref=e129]: SENTIMENT
                  - generic [ref=e134]: COMPLIANCE
                  - generic [ref=e137]: READING 4/4
                - generic [ref=e138]:
                  - generic [ref=e145]: VALIDATE
                  - generic [ref=e150]: HIERARCHY
                  - generic [ref=e155]: CONSTRUCT
                  - generic [ref=e160]: PLATFORM
                  - generic [ref=e165]: FORECAST
                  - generic [ref=e170]: VERIFY
                  - generic [ref=e173]: ANALYSIS 6/6
                - generic [ref=e174]:
                  - generic [ref=e181]: AFFILIATE
                  - generic [ref=e186]: BUNDLE
                  - generic [ref=e191]: MARKETING
                  - generic [ref=e196]: PLACEHOLDER
                  - generic [ref=e199]: STRUCTURE 4/4
                - generic [ref=e206]:
                  - generic [ref=e270]:
                    - generic: "1"
                  - generic [ref=e274]:
                    - generic: "2"
                  - generic [ref=e278]:
                    - generic: "3"
                  - generic [ref=e282]:
                    - generic: "4"
                  - generic [ref=e286]:
                    - generic: "5"
                  - generic [ref=e290]:
                    - generic: "6"
                  - generic [ref=e294]:
                    - generic: "7"
                  - generic [ref=e298]:
                    - generic: "8"
                  - generic [ref=e302]:
                    - generic: "9"
                  - generic [ref=e306]:
                    - generic: "10"
                  - generic [ref=e310]:
                    - generic: "11"
                  - generic [ref=e314]:
                    - generic: "12"
                  - generic [ref=e318]:
                    - generic: "13"
                  - generic [ref=e322]:
                    - generic: "14"
                - generic [ref=e370]:
                  - generic [ref=e372]: STEP 14 OF 14
                  - generic [ref=e373]: FAILED
              - toolbar "Analysis steps":
                - button "Analysis step 1, status complete" [ref=e374]
                - button "Analysis step 2, status complete" [ref=e375]
                - button "Analysis step 3, status complete" [ref=e376]
                - button "Analysis step 4, status complete" [ref=e377]
                - button "Analysis step 5, status complete" [ref=e378]
                - button "Analysis step 6, status complete" [ref=e379]
                - button "Analysis step 7, status complete" [ref=e380]
                - button "Analysis step 8, status complete" [ref=e381]
                - button "Analysis step 9, status complete" [ref=e382]
                - button "Analysis step 10, status complete" [ref=e383]
                - button "Analysis step 11, status complete" [ref=e384]
                - button "Analysis step 12, status complete" [ref=e385]
                - button "Analysis step 13, status complete" [ref=e386]
                - button "Analysis step 14, status complete" [ref=e387]
              - status [ref=e388]: "Step 14 of 14. Status: FAILED."
              - button "Open engine phase details" [ref=e389]:
                - img "Resonance Engine Core"
          - generic [ref=e390]:
            - button "Results" [ref=e391] [cursor=pointer]
            - button "Actions" [ref=e392] [cursor=pointer]
          - generic [ref=e395]:
            - generic [ref=e396]:
              - generic [ref=e397]:
                - generic [ref=e398]:
                  - generic [ref=e401]: Standard AI Response
                  - generic [ref=e402]: BASELINE
                - generic [ref=e403]: What a standard AI returns — shown here so you can compare.
              - generic [ref=e405]: Of course! Please provide the text you would like me to analyze for psychological patterns.
              - generic [ref=e406]:
                - generic [ref=e407]:
                  - generic [ref=e408]: Speed
                  - generic [ref=e409]: Fast
                - generic [ref=e410]:
                  - generic [ref=e411]: Structure
                  - generic [ref=e412]: None
                - generic [ref=e413]:
                  - generic [ref=e414]: Validation
                  - generic [ref=e415]: None
            - generic [ref=e416]:
              - generic [ref=e418]:
                - img [ref=e419]
                - generic [ref=e421]: Deep Analysis
              - generic [ref=e423]:
                - generic [ref=e424]:
                  - img [ref=e425]
                  - generic [ref=e427]: Final checks
                  - generic [ref=e428]: 14/14
                - generic [ref=e433]: 8m 21s elapsed
                - generic [ref=e434]:
                  - generic [ref=e435]: Deep analysis in progress
                  - generic [ref=e436]: RESONANCE validates, compares, and synthesizes rather than returning an instant draft.
                - generic [ref=e437]: This analysis is taking longer due to complexity, but it is still progressing.
              - generic [ref=e438]:
                - generic [ref=e439]:
                  - generic [ref=e440]: Validation
                  - generic [ref=e441]: Enforced
                - generic [ref=e442]:
                  - generic [ref=e443]: Output
                  - generic [ref=e444]: Unavailable
          - generic [ref=e445]:
            - link "Terms of Use" [ref=e446] [cursor=pointer]:
              - /url: /terms
            - generic [ref=e447]: ·
            - link "Privacy Policy" [ref=e448] [cursor=pointer]:
              - /url: /privacy
            - generic [ref=e449]: ·
            - link "AI & Data Disclosure" [ref=e450] [cursor=pointer]:
              - /url: /ai-disclosure
          - paragraph [ref=e452]: "Patent Pending - All Rights Reserved. The Urban Wolf Protocol: RESONANCE and all associated systems, architectures, and methods are protected under one or more pending patent applications, including Provisional Patent No. 63/804,085. Unauthorized reproduction, reverse engineering, or implementation of this system is strictly prohibited."
    - button "Open engine phase details" [ref=e453]:
      - 'generic "Resonance analysis engine. Status: FAILED. 14 of 14 steps completed." [ref=e455]':
        - img [ref=e456]:
          - generic [ref=e457]:
            - generic [ref=e464]: CATALOGUE
            - generic [ref=e469]: DECOMPOSE
            - generic [ref=e474]: SENTIMENT
            - generic [ref=e479]: COMPLIANCE
            - generic [ref=e482]: READING 4/4
          - generic [ref=e483]:
            - generic [ref=e490]: VALIDATE
            - generic [ref=e495]: HIERARCHY
            - generic [ref=e500]: CONSTRUCT
            - generic [ref=e505]: PLATFORM
            - generic [ref=e510]: FORECAST
            - generic [ref=e515]: VERIFY
            - generic [ref=e518]: ANALYSIS 6/6
          - generic [ref=e519]:
            - generic [ref=e526]: AFFILIATE
            - generic [ref=e531]: BUNDLE
            - generic [ref=e536]: MARKETING
            - generic [ref=e541]: PLACEHOLDER
            - generic [ref=e544]: STRUCTURE 4/4
          - generic [ref=e551]:
            - generic [ref=e615]:
              - generic: "1"
            - generic [ref=e619]:
              - generic: "2"
            - generic [ref=e623]:
              - generic: "3"
            - generic [ref=e627]:
              - generic: "4"
            - generic [ref=e631]:
              - generic: "5"
            - generic [ref=e635]:
              - generic: "6"
            - generic [ref=e639]:
              - generic: "7"
            - generic [ref=e643]:
              - generic: "8"
            - generic [ref=e647]:
              - generic: "9"
            - generic [ref=e651]:
              - generic: "10"
            - generic [ref=e655]:
              - generic: "11"
            - generic [ref=e659]:
              - generic: "12"
            - generic [ref=e663]:
              - generic: "13"
            - generic [ref=e667]:
              - generic: "14"
          - generic [ref=e715]:
            - generic [ref=e717]: STEP 14 OF 14
            - generic [ref=e718]: FAILED
        - status [ref=e719]: "Step 14 of 14. Status: FAILED."
        - img "Resonance Engine core indicator" [ref=e720]:
          - img "Resonance Engine Core"
      - generic:
        - generic:
          - generic: Step 0/14
          - generic: ·
          - generic: 08:21
  - generic:
    - img:
      - generic:
        - generic:
          - generic: E2E_TEST • E2E_TEST_RUN • Apr 5, 2026
```

# Test source

```ts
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
> 102 |   await page.waitForSelector('[data-testid="output-text-content"]', {
      |              ^ TimeoutError: page.waitForSelector: Timeout 900000ms exceeded.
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
```