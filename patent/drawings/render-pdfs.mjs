#!/usr/bin/env node
/**
 * Render every fig_NN.svg in this directory to fig_NN.pdf.
 *
 * Tries, in order:
 *   1. `rsvg-convert` (from librsvg, available on most Linux/macOS package managers)
 *   2. `inkscape` (cross-platform, common for graphics work)
 *   3. Playwright/chromium (if installed; needs system libs)
 *   4. Otherwise prints instructions and tells the user to open `index.html`
 *      in a browser and use "Print → Save as PDF" for each figure.
 *
 * Run from the project root:
 *   node patent/drawings/render-pdfs.mjs
 */
import { readdirSync, existsSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execSync, spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(here).filter(f => /^fig_\d{2}\.svg$/.test(f)).sort();
if (files.length === 0) {
  console.error("No fig_NN.svg files found in", here);
  process.exit(1);
}

function which(cmd) {
  const r = spawnSync("sh", ["-c", `command -v ${cmd}`], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

const rsvg = which("rsvg-convert");
const inks = which("inkscape");

if (rsvg) {
  console.log("Using rsvg-convert");
  for (const f of files) {
    const out = f.replace(/\.svg$/, ".pdf");
    execSync(`rsvg-convert -f pdf -o "${join(here, out)}" "${join(here, f)}"`, { stdio: "inherit" });
    console.log(`rendered ${f} -> ${out}`);
  }
  process.exit(0);
}

if (inks) {
  console.log("Using Inkscape");
  for (const f of files) {
    const out = f.replace(/\.svg$/, ".pdf");
    execSync(`inkscape "${join(here, f)}" --export-type=pdf --export-filename="${join(here, out)}"`, { stdio: "inherit" });
    console.log(`rendered ${f} -> ${out}`);
  }
  process.exit(0);
}

// Playwright fallback (only works if browser system libs are present)
try {
  const { chromium } = await import("playwright");
  console.log("Trying Playwright/chromium");
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  for (const file of files) {
    const { readFileSync } = await import("node:fs");
    const svg = readFileSync(join(here, file), "utf8");
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      @page { size: Letter; margin: 0; }
      html, body { margin: 0; padding: 0; width: 8.5in; height: 11in; background: white; }
      svg { display: block; width: 8.5in; height: 11in; }
    </style></head><body>${svg}</body></html>`;
    await page.setContent(html, { waitUntil: "load" });
    const out = file.replace(/\.svg$/, ".pdf");
    await page.pdf({
      path: join(here, out), format: "Letter", printBackground: false,
      margin: { top: 0, bottom: 0, left: 0, right: 0 },
    });
    console.log(`rendered ${file} -> ${out}`);
  }
  await browser.close();
  process.exit(0);
} catch (e) {
  console.error("Playwright path failed:", e.message);
}

// Last resort: write index.html and instruct the user
const linksHtml = files.map(f => `
  <section class="page">
    <object type="image/svg+xml" data="${f}" width="816" height="1056"></object>
  </section>`).join("\n");
const indexHtml = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>RESONANCE Patent — Drawings (10 sheets)</title>
<style>
  @page { size: Letter; margin: 0; }
  html, body { margin: 0; padding: 0; background: white; }
  .page { display: block; page-break-after: always; width: 8.5in; height: 11in; overflow: hidden; }
  .page:last-child { page-break-after: auto; }
  object { display: block; width: 8.5in; height: 11in; }
</style></head><body>${linksHtml}</body></html>
`;
writeFileSync(join(here, "index.html"), indexHtml);

console.error("");
console.error("==================================================================");
console.error(" Could not auto-render PDFs (no rsvg-convert / inkscape / chromium).");
console.error(" Wrote patent/drawings/index.html — open it in any browser and use");
console.error(" the browser's 'Print → Save as PDF' to produce a single 10-sheet");
console.error(" DRAWINGS.pdf for upload to USPTO Patent Center.");
console.error("");
console.error(" Or install one of these tools and re-run this script:");
console.error("   - librsvg:   apt install librsvg2-bin    (Linux)");
console.error("                brew install librsvg        (macOS)");
console.error("   - Inkscape:  https://inkscape.org/release/");
console.error("==================================================================");
process.exit(2);
