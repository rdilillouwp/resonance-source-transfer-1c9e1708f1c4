/**
 * Single-prompt user-mode runner.
 *
 * Drives one prompt through the public/logged-out flow (no admin override),
 * captures landing/submit/result screenshots, polls the DB for terminal
 * status, fetches the public /view payload, and writes everything under
 * .local/qa/single-prompt/ for chat-side download.
 *
 * Adapted from scripts/qa/seven-prompt-runner.ts (Task #1068) with extras
 * stripped: no per-prompt pass criteria, no leak detection, no cookie-clear
 * reachability check. We just want the model's answer + raw envelope.
 *
 * Env:
 *   QA_INVITE_CODE   required — the user-mode invite code to redeem
 *   QA_PROMPT        required — the prompt text to submit
 *   QA_OUT_DIR       optional — output dir (default .local/qa/single-prompt)
 *   QA_BASE_URL      optional — default http://127.0.0.1:5000
 *   QA_LABEL         optional — label written into the capture json
 *   QA_HEADLESS      optional — "0" to show browser (default headless)
 */
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { db } from "../../server/db";
import { sessions } from "../../shared/schema";
import { eq } from "drizzle-orm";

const BASE_URL = process.env.QA_BASE_URL ?? "http://127.0.0.1:5000";
const INVITE_CODE = process.env.QA_INVITE_CODE;
const PROMPT_TEXT = process.env.QA_PROMPT;
const LABEL = process.env.QA_LABEL ?? "single-prompt";
const OUT_DIR = process.env.QA_OUT_DIR ?? ".local/qa/single-prompt";
const HEADLESS = process.env.QA_HEADLESS !== "0";

if (!INVITE_CODE) { console.error("QA_INVITE_CODE is required"); process.exit(1); }
if (!PROMPT_TEXT) { console.error("QA_PROMPT is required"); process.exit(1); }

const SHOTS_DIR = path.join(OUT_DIR, "screenshots");
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const TERMINAL_STATUSES = new Set([
  "completed",
  "completed_with_errors",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
  "cancelled",
  "failed",
]);

interface Capture {
  label: string;
  prompt: string;
  inviteCode: string;
  userSessionId: string | null;
  sessionId: number | null;
  status: string | null;
  publicationState_db: string | null;
  publicationReasonCode_db: string | null;
  publicationState_view: string | null;
  publicationReasonCode_view: string | null;
  certificationTier_view: string | null;
  publicOutcomeKind: string | null;
  publicOutcomeTitle: string | null;
  publicResponseTitle: string | null;
  publicResponseSummary: string | null;
  uiBadgeText: string | null;
  standardOutput: string | null;
  protocolOutput: string | null;
  routeProfile_view: string | null;
  routeDepthLabel_view: string | null;
  viewHttpStatus: number | null;
  viewQuarantineReason: string | null;
  screenshots: Record<string, string>;
  errors: string[];
  runtimeMs: number;
  startedAt: string;
  finishedAt: string | null;
}

function emptyCapture(): Capture {
  return {
    label: LABEL,
    prompt: PROMPT_TEXT!,
    inviteCode: INVITE_CODE!,
    userSessionId: null,
    sessionId: null,
    status: null,
    publicationState_db: null,
    publicationReasonCode_db: null,
    publicationState_view: null,
    publicationReasonCode_view: null,
    certificationTier_view: null,
    publicOutcomeKind: null,
    publicOutcomeTitle: null,
    publicResponseTitle: null,
    publicResponseSummary: null,
    uiBadgeText: null,
    standardOutput: null,
    protocolOutput: null,
    routeProfile_view: null,
    routeDepthLabel_view: null,
    viewHttpStatus: null,
    viewQuarantineReason: null,
    screenshots: {},
    errors: [],
    runtimeMs: 0,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
}

async function safeShot(page: Page, file: string, label: string, cap: Capture): Promise<void> {
  try {
    await page.screenshot({ path: file, fullPage: false });
    cap.screenshots[label] = file;
  } catch (e) {
    cap.errors.push(`screenshot ${label} failed: ${(e as Error).message}`);
  }
}

async function pollSessionTerminal(sessionId: number, maxMs: number): Promise<{ status: string | null }> {
  const deadline = Date.now() + maxMs;
  let lastStatus: string | null = null;
  let lastLogged: string | null = null;
  while (Date.now() < deadline) {
    const [row] = await db.select({ status: sessions.status }).from(sessions).where(eq(sessions.id, sessionId));
    lastStatus = row?.status ?? null;
    if (lastStatus !== lastLogged) {
      console.log(`[poll] session ${sessionId} status=${lastStatus}`);
      lastLogged = lastStatus;
    }
    if (lastStatus && TERMINAL_STATUSES.has(lastStatus)) {
      await new Promise((r) => setTimeout(r, 1500));
      return { status: lastStatus };
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return { status: lastStatus };
}

interface RawViewPayload {
  status?: string | null;
  publicationState?: string | null;
  publicationReasonCode?: string | null;
  validationResult?: string | null;
  certificationTier?: string | null;
  routeProfile?: string | null;
  routeDepthLabel?: string | null;
  standardOutput?: string | null;
  protocolOutput?: string | null;
  proof?: { validationResult?: string | null; hash?: unknown } | null;
  publicOutcome?: { kind?: string | null; title?: string | null; [k: string]: unknown } | null;
  publicResponse?: { title?: string | null; summary?: string | null; [k: string]: unknown } | null;
  reportState?: Record<string, unknown> | null;
  quarantineReason?: string | null;
  message?: string | null;
  [k: string]: unknown;
}

async function runOne(browser: Browser): Promise<Capture> {
  const cap = emptyCapture();
  const t0 = Date.now();
  const context: BrowserContext = await browser.newContext({
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 900 },
    ignoreHTTPSErrors: true,
  });
  await context.clearCookies();
  const page = await context.newPage();

  try {
    // 1. LANDING
    await page.goto("/", { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(800);
    await safeShot(page, path.join(SHOTS_DIR, "01-landing.png"), "landing", cap);
    // NOTE: skipping the /invite/preview/ navigation — that page can mark a
    // single-use invite as "consumed" before we ever reach the gate, leaving
    // the gate redeem with nothing to do (capture run 1 hit this exact
    // failure mode: see screenshots/diagnostic-no-input.png from 21:24Z).
    const gate = page.locator('[data-testid="modal-invite-gate"]');
    const navExec = page.locator('[data-testid="nav-execution"]').first();
    try {
      await navExec.waitFor({ state: "visible", timeout: 8000 });
      await navExec.click();
    } catch {
      cap.errors.push("nav-execution not visible");
    }
    try {
      await gate.waitFor({ state: "visible", timeout: 6000 });
    } catch {
      const mobileExec = page.locator('[data-testid="nav-execution"]').nth(1);
      if (await mobileExec.count()) {
        await mobileExec.click({ timeout: 2000 }).catch(() => undefined);
        await gate.waitFor({ state: "visible", timeout: 4000 });
      }
    }
    await page.fill('[data-testid="input-invite-code"]', INVITE_CODE!);
    const termsBox = page.locator('[data-testid="checkbox-terms-consent"]');
    if (await termsBox.count()) {
      const checked = await termsBox.isChecked().catch(() => false);
      if (!checked) await termsBox.check({ timeout: 2000 }).catch(() => undefined);
    }
    await page.click('[data-testid="button-unlock-access"]');

    // Resilient post-unlock loop.
    const inputSel = '[data-testid="input-subject"]';
    const newRunSel = '[data-testid="button-new-run-viewonly"]';
    const newRunReturningSel = '[data-testid="button-new-run-returning"]';
    const runAgainSel = '[data-testid="button-run-again"]';
    const beginSel = '[data-testid="button-welcome-begin"]';
    const skipSel = '[data-testid="button-skip-for-now"]';
    const startedAt = Date.now();
    let inputReady = false;
    let lastClicked: string | null = null;
    while (Date.now() - startedAt < 40_000) {
      try {
        if (await page.locator(inputSel).isVisible({ timeout: 200 }).catch(() => false)) {
          inputReady = true;
          break;
        }
      } catch { /* */ }
      if (await page.locator(beginSel).isVisible({ timeout: 200 }).catch(() => false)) {
        await page.click(beginSel, { timeout: 2000 }).catch(() => undefined);
        lastClicked = "begin";
        await page.waitForTimeout(800);
        continue;
      }
      if (await page.locator(skipSel).isVisible({ timeout: 200 }).catch(() => false)) {
        await page.click(skipSel, { timeout: 2000 }).catch(() => undefined);
        lastClicked = "skip";
        await page.waitForTimeout(800);
        continue;
      }
      for (const sel of [newRunReturningSel, newRunSel, runAgainSel]) {
        if (await page.locator(sel).isVisible({ timeout: 200 }).catch(() => false)) {
          await page.click(sel, { timeout: 3000 }).catch(() => undefined);
          lastClicked = `new-run:${sel}`;
          await page.waitForTimeout(2000);
          break;
        }
      }
      if (lastClicked?.startsWith("new-run")) {
        await page.waitForTimeout(500);
        continue;
      }
      const navExec2 = page.locator('[data-testid="nav-execution"]').first();
      if (await navExec2.isVisible({ timeout: 200 }).catch(() => false)) {
        await navExec2.click({ timeout: 1000 }).catch(() => undefined);
      }
      await page.waitForTimeout(800);
    }
    if (!inputReady) {
      const diagShot = path.join(SHOTS_DIR, "diagnostic-no-input.png");
      await page.screenshot({ path: diagShot, fullPage: true }).catch(() => undefined);
      cap.errors.push(`input-subject not visible after redeem; lastClicked=${lastClicked} diag=${diagShot}`);
      throw new Error("input-subject not visible after redeem");
    }

    // 4. Type prompt + submit.
    await page.fill('[data-testid="input-subject"]', PROMPT_TEXT!);
    await page.waitForTimeout(800);
    await safeShot(page, path.join(SHOTS_DIR, "03-submit.png"), "submit", cap);

    const runResponsePromise = page
      .waitForResponse(
        (r) => /\/api\/public\/run(\?|$)/.test(r.url()) && r.request().method() === "POST",
        { timeout: 45_000 },
      )
      .catch(() => null);
    await page.click('[data-testid="button-run-protocol"]');

    // Pre-scan modal auto-skip.
    void (async () => {
      try {
        const skipDeadline = Date.now() + 12_000;
        while (Date.now() < skipDeadline) {
          if (page.isClosed()) return;
          const skipBtn = page.locator('[data-testid="button-pre-scan-skip"]');
          const visible = await skipBtn.isVisible({ timeout: 250 }).catch(() => false);
          if (visible) { await skipBtn.click({ timeout: 2_000 }).catch(() => undefined); return; }
          await page.waitForTimeout(300).catch(() => undefined);
        }
      } catch { /* */ }
    })();

    // 5. Resolve sessionId from /run response.
    let sessionId: number | null = null;
    const runResp = await runResponsePromise;
    if (runResp) {
      try {
        const body = await runResp.json();
        if (typeof body?.sessionId === "number") sessionId = body.sessionId;
      } catch { /* */ }
    }
    if (sessionId === null) {
      const sidDeadline = Date.now() + 10000;
      while (Date.now() < sidDeadline && sessionId === null) {
        const url = page.url();
        const m = url.match(/\/session\/(\d+)\b/);
        if (m) { sessionId = Number(m[1]); break; }
        await page.waitForTimeout(600);
      }
    }
    if (sessionId === null) {
      cap.errors.push("could not resolve sessionId after submit");
      throw new Error("no sessionId");
    }
    cap.sessionId = sessionId;
    console.log(`[runner] sessionId=${sessionId}`);

    // 6. PROGRESS screenshot.
    await page.waitForTimeout(1500);
    await page.goto(`/session/${sessionId}/view`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(1500);
    await safeShot(page, path.join(SHOTS_DIR, "04-progress.png"), "progress", cap);

    // 7. Poll DB for terminal status (8 min budget).
    const term = await pollSessionTerminal(sessionId, 8 * 60_000);
    cap.status = term.status;

    // 8. Final result screenshot.
    await page.goto(`/session/${sessionId}/view`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(3500);
    await safeShot(page, path.join(SHOTS_DIR, "05-result.png"), "result", cap);
    await page.screenshot({ path: path.join(SHOTS_DIR, "05-result-fullpage.png"), fullPage: true }).catch(() => undefined);

    // 9. Capture badge text.
    const badgeCandidates = [
      '[data-testid*="badge-publication"]',
      '[data-testid*="badge-status"]',
      '[data-testid*="status-badge"]',
      '[data-testid*="public-outcome"]',
    ];
    for (const sel of badgeCandidates) {
      const loc = page.locator(sel).first();
      if (await loc.count()) {
        cap.uiBadgeText = (await loc.textContent({ timeout: 1000 }).catch(() => null))?.trim() || null;
        if (cap.uiBadgeText) break;
      }
    }
    if (!cap.uiBadgeText) {
      const text = await page.locator("body").innerText().catch(() => "");
      const m = text.match(/\b(CERTIFIED|ADVISORY|WITHHELD|FAILED|HARDLOCKED|KNOWLEDGE GAP)\b/);
      if (m) cap.uiBadgeText = m[1];
    }

    // 10. /view payload via authed cookie (forcePublic=true keeps user-mode envelope).
    const cookies = await context.cookies(BASE_URL);
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    const csrf = cookies.find((c) => c.name === "resonance_csrf")?.value ?? "";
    cap.userSessionId = cookies.find((c) => c.name === "resonance_session")?.value ?? null;
    const viewRes = await fetch(`${BASE_URL}/api/public/session/${sessionId}/view?forcePublic=true`, {
      headers: { cookie: cookieHeader, "x-csrf-token": csrf, accept: "application/json" },
    });
    const viewText = await viewRes.text();
    let viewJson: RawViewPayload | null = null;
    try { viewJson = JSON.parse(viewText) as RawViewPayload; } catch { /* */ }
    cap.viewHttpStatus = viewRes.status;
    if (viewJson) {
      fs.writeFileSync(path.join(OUT_DIR, "view.json"), JSON.stringify(viewJson, null, 2));
      const qReason = viewJson.quarantineReason ?? null;
      if (qReason || viewRes.status === 409) {
        cap.viewQuarantineReason = qReason ?? "http_409";
        cap.errors.push(`view quarantine: reason=${cap.viewQuarantineReason} http=${viewRes.status}`);
      }
      const reportStateAny = viewJson.reportState ?? null;
      const v2PubState = reportStateAny && typeof reportStateAny.__publicationState === "string"
        ? (reportStateAny.__publicationState as string) : null;
      cap.publicationState_view = viewJson.publicationState ?? v2PubState ?? null;
      cap.publicationReasonCode_view = viewJson.publicationReasonCode ?? null;
      cap.certificationTier_view = viewJson.certificationTier ?? null;
      cap.publicOutcomeKind = viewJson.publicOutcome?.kind ?? null;
      cap.publicOutcomeTitle = viewJson.publicOutcome?.title ?? null;
      cap.publicResponseTitle = viewJson.publicResponse?.title ?? null;
      cap.publicResponseSummary = viewJson.publicResponse?.summary ?? null;
      cap.routeProfile_view = viewJson.routeProfile ?? null;
      cap.routeDepthLabel_view = viewJson.routeDepthLabel ?? null;
      cap.standardOutput = typeof viewJson.standardOutput === "string" ? viewJson.standardOutput : null;
      cap.protocolOutput = typeof viewJson.protocolOutput === "string" ? viewJson.protocolOutput : null;
    } else {
      cap.errors.push(`view-fetch http=${viewRes.status} body=${viewText.slice(0, 200)}`);
    }

    // 11. DB row capture (single source of truth for output channels).
    const [row] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
    if (row) {
      cap.publicationState_db = row.publicationState ?? null;
      cap.publicationReasonCode_db = row.publicationReasonCode ?? null;
      if (!cap.status) cap.status = row.status ?? null;
      const dbStd = (row as { standardOutput?: string | null }).standardOutput ?? null;
      const dbProto = (row as { protocolOutput?: string | null }).protocolOutput ?? null;
      if (cap.standardOutput == null && typeof dbStd === "string") cap.standardOutput = dbStd;
      if (cap.protocolOutput == null && typeof dbProto === "string") cap.protocolOutput = dbProto;
    }
  } catch (e) {
    cap.errors.push(`fatal: ${(e as Error).message}`);
  } finally {
    cap.runtimeMs = Date.now() - t0;
    cap.finishedAt = new Date().toISOString();
    await context.close().catch(() => undefined);
  }
  return cap;
}

async function main(): Promise<void> {
  const browser = await chromium.launch({ headless: HEADLESS });
  try {
    const cap = await runOne(browser);
    fs.writeFileSync(path.join(OUT_DIR, "capture.json"), JSON.stringify(cap, null, 2));
    if (cap.standardOutput) fs.writeFileSync(path.join(OUT_DIR, "standard-output.md"), cap.standardOutput);
    if (cap.protocolOutput) fs.writeFileSync(path.join(OUT_DIR, "protocol-output.md"), cap.protocolOutput);
    fs.writeFileSync(path.join(OUT_DIR, "prompt.txt"), PROMPT_TEXT!);
    console.log("\n=== CAPTURE SUMMARY ===");
    console.log(`sessionId            : ${cap.sessionId}`);
    console.log(`status               : ${cap.status}`);
    console.log(`publicationState_db  : ${cap.publicationState_db}`);
    console.log(`publicationState_view: ${cap.publicationState_view}`);
    console.log(`publicOutcomeKind    : ${cap.publicOutcomeKind}`);
    console.log(`publicOutcomeTitle   : ${cap.publicOutcomeTitle}`);
    console.log(`uiBadgeText          : ${cap.uiBadgeText}`);
    console.log(`certificationTier    : ${cap.certificationTier_view}`);
    console.log(`routeProfile         : ${cap.routeProfile_view}`);
    console.log(`viewHttpStatus       : ${cap.viewHttpStatus}`);
    console.log(`standardOutput len   : ${cap.standardOutput?.length ?? 0}`);
    console.log(`protocolOutput len   : ${cap.protocolOutput?.length ?? 0}`);
    console.log(`runtimeMs            : ${cap.runtimeMs}`);
    console.log(`errors               : ${cap.errors.length === 0 ? "(none)" : cap.errors.join("; ")}`);
    console.log(`output dir           : ${OUT_DIR}`);
  } finally {
    await browser.close().catch(() => undefined);
  }
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
