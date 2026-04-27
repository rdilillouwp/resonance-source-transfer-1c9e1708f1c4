#!/usr/bin/env node
/**
 * Render every fig_NN.svg in this directory to fig_NN.pdf using
 * Playwright + the system chromium, then concatenate all six pages
 * into a single combined `DRAWINGS.pdf` ready for USPTO Patent Center
 * upload.
 *
 * Run from the project root:
 *   node patent_publication_state/figures/_render.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync, spawnSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const svgs = fs
  .readdirSync(here)
  .filter((f) => /^fig_\d{2}\.svg$/.test(f))
  .sort();

if (svgs.length === 0) {
  console.error("No fig_NN.svg files found in", here);
  process.exit(1);
}

function which(cmd) {
  const r = spawnSync("sh", ["-c", `command -v ${cmd}`], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

const chromiumBin =
  which("chromium") ||
  "/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium";

const { chromium } = await import("playwright");

const browser = await chromium.launch({
  executablePath: fs.existsSync(chromiumBin) ? chromiumBin : undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
  headless: true,
});
const ctx = await browser.newContext();
const page = await ctx.newPage();

const total = svgs.length;
for (let i = 0; i < total; i++) {
  const svg = svgs[i];
  const sheetN = i + 1;
  const content = fs.readFileSync(path.join(here, svg), "utf8");
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: Letter; margin: 1in; }
    html, body { margin: 0; padding: 0; background: white; font-family: Helvetica, Arial, sans-serif; }
    .sheet { position: relative; width: 100%; height: 9in; }
    svg { display: block; width: 100%; height: auto; max-height: 9in; }
  </style></head><body><div class="sheet">${content}</div></body></html>`;
  await page.setContent(html, { waitUntil: "load" });
  const out = path.join(here, svg.replace(/\.svg$/, ".pdf"));
  await page.pdf({
    path: out,
    format: "Letter",
    printBackground: false,
    preferCSSPageSize: true,
  });
  console.log("wrote", out);
}

// Combined PDF: render all sheets onto one HTML page with page breaks
const combinedSvgs = svgs
  .map((svg, i) => {
    const content = fs.readFileSync(path.join(here, svg), "utf8");
    return `<div class="sheet${i === svgs.length - 1 ? " last" : ""}">${content}</div>`;
  })
  .join("\n");

const combinedHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
  @page { size: Letter; margin: 1in; }
  html, body { margin: 0; padding: 0; background: white; font-family: Helvetica, Arial, sans-serif; }
  .sheet { position: relative; width: 100%; height: 9in; page-break-after: always; }
  .sheet.last { page-break-after: auto; }
  svg { display: block; width: 100%; height: auto; max-height: 9in; }
</style></head><body>${combinedSvgs}</body></html>`;

await page.setContent(combinedHtml, { waitUntil: "load" });
const combinedOut = path.join(here, "DRAWINGS.pdf");
await page.pdf({
  path: combinedOut,
  format: "Letter",
  printBackground: false,
  preferCSSPageSize: true,
});
console.log("wrote combined", combinedOut);

await browser.close();
