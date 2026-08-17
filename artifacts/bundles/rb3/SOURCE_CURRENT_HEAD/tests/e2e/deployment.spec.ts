import { test, expect } from "@playwright/test";
import fs from "fs";
import path from "path";

const PROD_URL = process.env.PRODUCTION_URL || process.env.PLAYWRIGHT_BASE_URL || "http://localhost:5000";
const DIST_DIR = path.resolve(process.cwd(), "dist");

const IS_PRODUCTION_RUN =
  !!process.env.PRODUCTION_URL ||
  process.env.ENFORCE_BUNDLE_INTEGRITY === "true";

// ── Layer 4: Deployment Integrity ─────────────────────────────────────────────

test.describe("stale bundle detection", () => {
  test("page title is the branded app name (not Vite default)", async ({ page }) => {
    await page.goto(PROD_URL, { waitUntil: "domcontentloaded" });
    const title = await page.title();

    const viteDefaults = ["Vite + React", "Vite App", "React App"];
    for (const d of viteDefaults) {
      expect(title, `Page title must not be the Vite default "${d}"`).not.toBe(d);
    }
    expect(title.length, "Page title must not be empty").toBeGreaterThan(0);
  });

  test("Δ (delta) symbol renders as Unicode character, not hex escape or missing glyph", async ({ page }) => {
    await page.goto(PROD_URL, { waitUntil: "domcontentloaded" });
    const bodyText = await page.locator("body").innerText().catch(() => "");
    const htmlSource = await page.content();

    if (htmlSource.includes("Δ") || htmlSource.includes("\\u0394") || htmlSource.includes("&#916;")) {
      expect(
        htmlSource.includes("Δ") || bodyText.includes("Δ"),
        "Delta symbol must render as literal Δ, not as an escape sequence"
      ).toBe(true);
      expect(htmlSource, "Delta must not appear as hex escape \\u0394").not.toContain("\\u0394");
    }
  });

  test("no JS console.error fires on initial page load", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", msg => {
      if (msg.type() === "error") {
        const text = msg.text();
        if (
          !text.includes("favicon") &&
          !text.includes("ERR_NETWORK_CHANGED") &&
          !text.includes("ResizeObserver") &&
          !text.includes("Non-Error promise rejection") &&
          !text.includes("Failed to load resource")
        ) {
          consoleErrors.push(text);
        }
      }
    });

    await page.goto(PROD_URL, { waitUntil: "networkidle" }).catch(() => {});
    await page.waitForTimeout(2000);

    expect(
      consoleErrors,
      `No JS console errors should fire on initial page load. Got: ${consoleErrors.join("; ")}`
    ).toHaveLength(0);
  });

  test("index.html references a JS bundle with content hash", async ({ page }) => {
    const response = await page.goto(PROD_URL, { waitUntil: "domcontentloaded" });
    expect(response?.ok(), "Page must load successfully").toBe(true);

    const html = await page.content();

    const hasAnyScript =
      /<script[^>]+src=[^>]+>/i.test(html) ||
      /\/src\/main\.tsx/.test(html) ||
      /\/assets\/[^"']+\.(js|mjs|ts|tsx)/.test(html);

    expect(
      hasAnyScript,
      "index.html must reference at least one JS/TS bundle source"
    ).toBe(true);

    const scriptHashPattern = /\/assets\/[^"']+\.[a-f0-9]{8,}\.(js|mjs)/i;
    const hasContentHash = scriptHashPattern.test(html);

    if (IS_PRODUCTION_RUN) {
      expect(
        hasContentHash,
        "PRODUCTION: index.html must reference a content-hashed JS bundle (e.g. /assets/index.AbCd1234.js). " +
          "A missing hash indicates the dev server is being served instead of the production build."
      ).toBe(true);
    } else if (!hasContentHash) {
      console.warn(
        "[DEPLOYMENT] WARNING: served bundle has no content hash — dev build detected. " +
          "Production deployments MUST use hashed bundles. " +
          "Set ENFORCE_BUNDLE_INTEGRITY=true to make this a hard failure."
      );
    }
  });

  test("served bundle hash matches build output in dist/ (stale bundle detection)", async ({ page }) => {
    const hasDist = fs.existsSync(DIST_DIR);
    if (!hasDist) {
      test.skip(true, "dist/ directory not found — run build first");
      return;
    }

    const publicDir = path.join(DIST_DIR, "public");
    const distPublicExists = fs.existsSync(publicDir);
    const scanDir = distPublicExists ? publicDir : DIST_DIR;

    const distFiles = fs.readdirSync(scanDir, { recursive: true }) as string[];
    const distJsBundles = distFiles.filter(f =>
      typeof f === "string" && /assets\/[^/]+\.[a-f0-9]{8,}\.(js|mjs)$/.test(f)
    );

    if (distJsBundles.length === 0) {
      test.skip(true, "No hashed JS bundles found in dist/ — cannot verify parity");
      return;
    }

    const response = await page.goto(PROD_URL, { waitUntil: "domcontentloaded" });
    const html = await page.content();

    const scriptHashPattern = /\/assets\/([^"']+\.[a-f0-9]{8,}\.(js|mjs))/gi;
    const matches: string[] = [];
    let match;
    while ((match = scriptHashPattern.exec(html)) !== null) {
      matches.push(match[1]);
    }

    if (matches.length === 0) {
      test.skip(true, "No hashed bundle references found in served HTML");
      return;
    }

    for (const servingFile of matches) {
      const baseName = servingFile.split("/").pop()!;
      const matchedInDist = distJsBundles.some(f =>
        (f as string).endsWith(baseName)
      );
      expect(
        matchedInDist,
        `Served bundle "${baseName}" must exist in dist/ — stale bundle detected if it doesn't`
      ).toBe(true);
    }
  });

  test("critical UI symbols render correctly on page load", async ({ page }) => {
    await page.goto(PROD_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);

    const bodyText = await page.locator("body").innerText().catch(() => "");

    expect(bodyText, "Page body must not be empty").not.toBe("");

    expect(bodyText, "Page must not show raw HTML tags in visible text").not.toMatch(/<[a-z]+[\s>]/i);

    const htmlContent = await page.content();
    expect(htmlContent, "Page must not contain garbled character sequences").not.toContain("\uFFFD\uFFFD");
  });
});
