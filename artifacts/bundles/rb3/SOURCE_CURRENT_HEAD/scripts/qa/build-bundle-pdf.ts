/**
 * Renders the self-contained HTML bundle to a single downloadable PDF using
 * Playwright's headless Chromium. Output:
 *   .local/qa/final-live/FINAL_LIVE_EXPERIENCE_QA_BUNDLE.pdf
 *
 * Forces all <details> elements open so the per-prompt capture appendices
 * appear in the printed PDF (they are collapsed by default in the HTML view).
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const HTML = path.resolve(".local/qa/final-live/FINAL_LIVE_EXPERIENCE_QA_BUNDLE.html");
const PDF = path.resolve(".local/qa/final-live/FINAL_LIVE_EXPERIENCE_QA_BUNDLE.pdf");

async function main(): Promise<void> {
  if (!fs.existsSync(HTML)) {
    throw new Error(`bundle HTML not found: ${HTML} — run build-bundle.ts first`);
  }
  const SYSTEM_CHROMIUM = "/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium";
  const launchOpts = fs.existsSync(SYSTEM_CHROMIUM) ? { executablePath: SYSTEM_CHROMIUM } : {};
  const browser = await chromium.launch(launchOpts);
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`file://${HTML}`, { waitUntil: "load" });
    await page.evaluate(() => {
      document.querySelectorAll("details").forEach((d) => d.setAttribute("open", ""));
    });
    await page.emulateMedia({ media: "screen" });
    await page.pdf({
      path: PDF,
      format: "Letter",
      printBackground: true,
      margin: { top: "20mm", bottom: "20mm", left: "15mm", right: "15mm" },
    });
  } finally {
    await browser.close();
  }
  const sizeKb = Math.round(fs.statSync(PDF).size / 1024);
  console.log(`[BUNDLE] wrote ${PDF} (${sizeKb} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
