# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: deployment.spec.ts >> stale bundle detection >> index.html references a JS bundle with content hash
- Location: tests/e2e/deployment.spec.ts:66:3

# Error details

```
Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:5000/
Call log:
  - navigating to "http://localhost:5000/", waiting until "domcontentloaded"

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
  1   | import { test, expect } from "@playwright/test";
  2   | import fs from "fs";
  3   | import path from "path";
  4   | 
  5   | const PROD_URL = process.env.PRODUCTION_URL || process.env.PLAYWRIGHT_BASE_URL || "http://localhost:5000";
  6   | const DIST_DIR = path.resolve(process.cwd(), "dist");
  7   | 
  8   | const IS_PRODUCTION_RUN =
  9   |   !!process.env.PRODUCTION_URL ||
  10  |   process.env.ENFORCE_BUNDLE_INTEGRITY === "true";
  11  | 
  12  | // ── Layer 4: Deployment Integrity ─────────────────────────────────────────────
  13  | 
  14  | test.describe("stale bundle detection", () => {
  15  |   test("page title is the branded app name (not Vite default)", async ({ page }) => {
  16  |     await page.goto(PROD_URL, { waitUntil: "domcontentloaded" });
  17  |     const title = await page.title();
  18  | 
  19  |     const viteDefaults = ["Vite + React", "Vite App", "React App"];
  20  |     for (const d of viteDefaults) {
  21  |       expect(title, `Page title must not be the Vite default "${d}"`).not.toBe(d);
  22  |     }
  23  |     expect(title.length, "Page title must not be empty").toBeGreaterThan(0);
  24  |   });
  25  | 
  26  |   test("Δ (delta) symbol renders as Unicode character, not hex escape or missing glyph", async ({ page }) => {
  27  |     await page.goto(PROD_URL, { waitUntil: "domcontentloaded" });
  28  |     const bodyText = await page.locator("body").innerText().catch(() => "");
  29  |     const htmlSource = await page.content();
  30  | 
  31  |     if (htmlSource.includes("Δ") || htmlSource.includes("\\u0394") || htmlSource.includes("&#916;")) {
  32  |       expect(
  33  |         htmlSource.includes("Δ") || bodyText.includes("Δ"),
  34  |         "Delta symbol must render as literal Δ, not as an escape sequence"
  35  |       ).toBe(true);
  36  |       expect(htmlSource, "Delta must not appear as hex escape \\u0394").not.toContain("\\u0394");
  37  |     }
  38  |   });
  39  | 
  40  |   test("no JS console.error fires on initial page load", async ({ page }) => {
  41  |     const consoleErrors: string[] = [];
  42  |     page.on("console", msg => {
  43  |       if (msg.type() === "error") {
  44  |         const text = msg.text();
  45  |         if (
  46  |           !text.includes("favicon") &&
  47  |           !text.includes("ERR_NETWORK_CHANGED") &&
  48  |           !text.includes("ResizeObserver") &&
  49  |           !text.includes("Non-Error promise rejection") &&
  50  |           !text.includes("Failed to load resource")
  51  |         ) {
  52  |           consoleErrors.push(text);
  53  |         }
  54  |       }
  55  |     });
  56  | 
  57  |     await page.goto(PROD_URL, { waitUntil: "networkidle" }).catch(() => {});
  58  |     await page.waitForTimeout(2000);
  59  | 
  60  |     expect(
  61  |       consoleErrors,
  62  |       `No JS console errors should fire on initial page load. Got: ${consoleErrors.join("; ")}`
  63  |     ).toHaveLength(0);
  64  |   });
  65  | 
  66  |   test("index.html references a JS bundle with content hash", async ({ page }) => {
> 67  |     const response = await page.goto(PROD_URL, { waitUntil: "domcontentloaded" });
      |                                 ^ Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:5000/
  68  |     expect(response?.ok(), "Page must load successfully").toBe(true);
  69  | 
  70  |     const html = await page.content();
  71  | 
  72  |     const hasAnyScript =
  73  |       /<script[^>]+src=[^>]+>/i.test(html) ||
  74  |       /\/src\/main\.tsx/.test(html) ||
  75  |       /\/assets\/[^"']+\.(js|mjs|ts|tsx)/.test(html);
  76  | 
  77  |     expect(
  78  |       hasAnyScript,
  79  |       "index.html must reference at least one JS/TS bundle source"
  80  |     ).toBe(true);
  81  | 
  82  |     const scriptHashPattern = /\/assets\/[^"']+\.[a-f0-9]{8,}\.(js|mjs)/i;
  83  |     const hasContentHash = scriptHashPattern.test(html);
  84  | 
  85  |     if (IS_PRODUCTION_RUN) {
  86  |       expect(
  87  |         hasContentHash,
  88  |         "PRODUCTION: index.html must reference a content-hashed JS bundle (e.g. /assets/index.AbCd1234.js). " +
  89  |           "A missing hash indicates the dev server is being served instead of the production build."
  90  |       ).toBe(true);
  91  |     } else if (!hasContentHash) {
  92  |       console.warn(
  93  |         "[DEPLOYMENT] WARNING: served bundle has no content hash — dev build detected. " +
  94  |           "Production deployments MUST use hashed bundles. " +
  95  |           "Set ENFORCE_BUNDLE_INTEGRITY=true to make this a hard failure."
  96  |       );
  97  |     }
  98  |   });
  99  | 
  100 |   test("served bundle hash matches build output in dist/ (stale bundle detection)", async ({ page }) => {
  101 |     const hasDist = fs.existsSync(DIST_DIR);
  102 |     if (!hasDist) {
  103 |       test.skip(true, "dist/ directory not found — run build first");
  104 |       return;
  105 |     }
  106 | 
  107 |     const publicDir = path.join(DIST_DIR, "public");
  108 |     const distPublicExists = fs.existsSync(publicDir);
  109 |     const scanDir = distPublicExists ? publicDir : DIST_DIR;
  110 | 
  111 |     const distFiles = fs.readdirSync(scanDir, { recursive: true }) as string[];
  112 |     const distJsBundles = distFiles.filter(f =>
  113 |       typeof f === "string" && /assets\/[^/]+\.[a-f0-9]{8,}\.(js|mjs)$/.test(f)
  114 |     );
  115 | 
  116 |     if (distJsBundles.length === 0) {
  117 |       test.skip(true, "No hashed JS bundles found in dist/ — cannot verify parity");
  118 |       return;
  119 |     }
  120 | 
  121 |     const response = await page.goto(PROD_URL, { waitUntil: "domcontentloaded" });
  122 |     const html = await page.content();
  123 | 
  124 |     const scriptHashPattern = /\/assets\/([^"']+\.[a-f0-9]{8,}\.(js|mjs))/gi;
  125 |     const matches: string[] = [];
  126 |     let match;
  127 |     while ((match = scriptHashPattern.exec(html)) !== null) {
  128 |       matches.push(match[1]);
  129 |     }
  130 | 
  131 |     if (matches.length === 0) {
  132 |       test.skip(true, "No hashed bundle references found in served HTML");
  133 |       return;
  134 |     }
  135 | 
  136 |     for (const servingFile of matches) {
  137 |       const baseName = servingFile.split("/").pop()!;
  138 |       const matchedInDist = distJsBundles.some(f =>
  139 |         (f as string).endsWith(baseName)
  140 |       );
  141 |       expect(
  142 |         matchedInDist,
  143 |         `Served bundle "${baseName}" must exist in dist/ — stale bundle detected if it doesn't`
  144 |       ).toBe(true);
  145 |     }
  146 |   });
  147 | 
  148 |   test("critical UI symbols render correctly on page load", async ({ page }) => {
  149 |     await page.goto(PROD_URL, { waitUntil: "domcontentloaded" });
  150 |     await page.waitForTimeout(1000);
  151 | 
  152 |     const bodyText = await page.locator("body").innerText().catch(() => "");
  153 | 
  154 |     expect(bodyText, "Page body must not be empty").not.toBe("");
  155 | 
  156 |     expect(bodyText, "Page must not show raw HTML tags in visible text").not.toMatch(/<[a-z]+[\s>]/i);
  157 | 
  158 |     const htmlContent = await page.content();
  159 |     expect(htmlContent, "Page must not contain garbled character sequences").not.toContain("\uFFFD\uFFFD");
  160 |   });
  161 | });
  162 | 
```