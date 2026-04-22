/**
 * QA-sweep performance capture (Task #974).
 *
 * Launches the system Chromium directly via Playwright and captures
 * navigation/paint/resource metrics for each critical surface, then
 * persists the results to reports/perf-baseline.json.
 *
 * Usage:
 *   npx tsx scripts/qa/capture-perf.ts
 *
 * Env (optional):
 *   QA_BASE_URL          default http://localhost:5000
 *   QA_CHROMIUM_PATH     default /nix/store/...-chromium-.../bin/chromium
 *                        (auto-detected if unset)
 *   QA_OUTPUT            default reports/perf-baseline.json
 */
import { chromium } from "playwright";
import { promises as fs } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";

const BASE_URL = process.env.QA_BASE_URL || "http://localhost:5000";
const OUTPUT = process.env.QA_OUTPUT || "reports/perf-baseline.json";

function detectChromium(): string | undefined {
  if (process.env.QA_CHROMIUM_PATH) return process.env.QA_CHROMIUM_PATH;
  // Prefer the highest-versioned, fully-named "chromium" build (not
  // ungoogled-chromium variants which can be unstable headless).
  const candidates = [
    "/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium",
  ];
  for (const c of candidates) {
    try {
      execSync(`test -x "${c}"`, { stdio: "ignore" });
      return c;
    } catch {
      /* continue */
    }
  }
  try {
    const out = execSync(
      "ls -d /nix/store/*-chromium-1[0-9][0-9].*/bin/chromium 2>/dev/null | sort -V | tail -1",
      { encoding: "utf8" },
    ).trim();
    return out || undefined;
  } catch {
    return undefined;
  }
}

const ROUTES: Array<{ label: string; path: string; description: string }> = [
  { label: "home", path: "/", description: "Auth-critical landing / invite gate / analyze entry" },
  { label: "login", path: "/login", description: "Auth-critical login page" },
  { label: "history", path: "/history", description: "Public session history list" },
  {
    label: "protocol-output",
    path: "/v/08b3b7b284e74323d7065f28176462b7",
    description: "Public verification view of completed session 11767 (real protocol output)",
  },
  { label: "admin-explain-it", path: "/admin/explain-it", description: "Admin Explain-It surface (gated)" },
  { label: "admin-sessions", path: "/admin/sessions", description: "Admin sessions hub (gated)" },
];

const CAPTURE_SCRIPT = `(() => {
  const nav = performance.getEntriesByType('navigation')[0] || {};
  const paint = performance.getEntriesByType('paint');
  const fcp = paint.find(p => p.name === 'first-contentful-paint');
  const lcpEntries = performance.getEntriesByType('largest-contentful-paint');
  const lcp = lcpEntries.length ? lcpEntries[lcpEntries.length - 1].startTime : null;
  const resources = performance.getEntriesByType('resource');
  let jsKB = 0, cssKB = 0, imgKB = 0;
  for (const r of resources) {
    const sz = (r.transferSize || r.encodedBodySize || 0) / 1024;
    if (r.initiatorType === 'script' || (r.name || '').endsWith('.js')) jsKB += sz;
    else if ((r.name || '').endsWith('.css')) cssKB += sz;
    else if (r.initiatorType === 'img') imgKB += sz;
  }
  return {
    ttfbMs: Math.round(nav.responseStart || 0),
    domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd || 0),
    loadEventMs: Math.round(nav.loadEventEnd || 0),
    fcpMs: fcp ? Math.round(fcp.startTime) : null,
    lcpMs: lcp ? Math.round(lcp) : null,
    docTransferKB: Math.round((nav.transferSize || 0) / 1024),
    jsTransferKB: Math.round(jsKB),
    cssTransferKB: Math.round(cssKB),
    imgTransferKB: Math.round(imgKB),
    resourceCount: resources.length,
    title: document.title,
    bodyChars: document.body ? document.body.innerText.length : 0,
    h1Count: document.querySelectorAll('h1').length,
    interactiveCount: document.querySelectorAll('button, a, input, select, textarea, [role="button"]').length,
  };
})()`;

async function main() {
  const executablePath = detectChromium();
  if (!executablePath) {
    console.error(
      "[qa-perf] No system Chromium found and QA_CHROMIUM_PATH is unset. " +
        "Install chromium via Nix or set QA_CHROMIUM_PATH explicitly.",
    );
    process.exit(2);
  }
  console.log(`[qa-perf] Launching Chromium: ${executablePath}`);
  console.log(`[qa-perf] Base URL: ${BASE_URL}`);

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  const results: Record<string, unknown> = {};
  const errors: Record<string, string> = {};

  for (const route of ROUTES) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    const url = BASE_URL + route.path;
    try {
      console.log(`[qa-perf] ${route.label.padEnd(18)} -> ${url}`);
      const resp = await page.goto(url, { waitUntil: "load", timeout: 30_000 });
      await page.waitForTimeout(2500);
      const metrics = await page.evaluate(CAPTURE_SCRIPT);
      results[route.label] = {
        path: route.path,
        description: route.description,
        httpStatus: resp ? resp.status() : null,
        ...(metrics as Record<string, unknown>),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors[route.label] = msg;
      results[route.label] = { path: route.path, description: route.description, error: msg };
      console.error(`[qa-perf] ${route.label} FAILED: ${msg}`);
    } finally {
      await ctx.close();
    }
  }

  await browser.close();

  const payload = {
    capturedAt: new Date().toISOString(),
    engine: "chromium",
    chromiumExecutable: executablePath,
    baseUrl: BASE_URL,
    note: "Captured via scripts/qa/capture-perf.ts for Task #974 production-readiness sweep. Firefox/WebKit runtime not capturable in this Replit container — see reports/production-readiness-qa-sweep.md §4b for the reproducible Playwright dependency block.",
    routes: results,
    errors: Object.keys(errors).length ? errors : undefined,
  };

  await fs.mkdir(path.dirname(OUTPUT), { recursive: true });
  await fs.writeFile(OUTPUT, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(`[qa-perf] Wrote ${OUTPUT}`);
  console.log(JSON.stringify(payload, null, 2));
}

main().catch((err) => {
  console.error("[qa-perf] Fatal:", err);
  process.exit(1);
});
