#!/usr/bin/env tsx
/**
 * Task #1572 — Buyer Persona QA: Real Browser UI Submission via Playwright
 * -------------------------------------------------------------------------
 * Submits all 15 buyer persona prompts through the ACTUAL browser UI.
 * Every prompt goes through the browser DOM:
 *   invite redeem (via browser context request) →
 *   page.goto(ANALYZE_URL) →
 *   fill [data-testid="input-subject"] →
 *   click [data-testid="button-run-protocol"] →
 *   capture session ID from network interception →
 *   poll /api/public/status/:id concurrently (no browser needed after submit)
 *
 * Runs all 15 submissions in PARALLEL (batches of 5), simulating real concurrent users.
 * Zero direct curl/fetch prompt submission calls.
 */
import { chromium } from "playwright";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5000";
const ANALYZE_URL = `${BASE_URL}/?mode=analyze`;
const ADMIN_AUTH_TOKEN = process.env.ADMIN_AUTH_TOKEN ?? "";
const SESSION_TIMEOUT_MS = Number(process.env.SESSION_TIMEOUT_S ?? 1200) * 1000;
const HEADLESS = process.env.HEADLESS !== "false";
const OUT_DIR =
  process.env.QA_OUT_DIR ??
  `.local/qa/task1572-playwright/${new Date().toISOString().replace(/[:.]/g, "-")}`;

const CHROMIUM_PATH =
  process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE ??
  process.env.CHROMIUM_PATH ??
  "/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium";

// ---------------------------------------------------------------------------
// The 15 exact buyer persona prompts from task spec #1572
// ---------------------------------------------------------------------------
const PROMPTS: Array<{ id: string; group: string; body: string }> = [
  {
    id: "P1",
    group: "Business decision-maker",
    body: "We are deciding whether to expand into a new market this year or consolidate our existing position. What are the strongest arguments on each side and how should we weigh them?",
  },
  {
    id: "P2",
    group: "Business decision-maker",
    body: "A key employee has threatened to leave unless we promote them. We are not sure they are ready. How do we make this decision without damaging the team or losing them?",
  },
  {
    id: "P3",
    group: "Business decision-maker",
    body: "We have two vendors offering similar services at different price points. The cheaper one has a slightly worse track record. How do we evaluate the real risk of going with them?",
  },
  {
    id: "P4",
    group: "Business decision-maker",
    body: "Our board is pushing for faster growth but our operations team says the infrastructure is not ready. How do we resolve this tension responsibly?",
  },
  {
    id: "P5",
    group: "Business decision-maker",
    body: "We need to cut costs but do not want to harm the parts of the business that are actually working. What framework should we use to decide where to cut?",
  },
  {
    id: "P6",
    group: "Consultant / analyst",
    body: "A client believes their declining sales are due to pricing, but the data suggests it might be a product-market fit issue. How do I present this finding without losing their trust?",
  },
  {
    id: "P7",
    group: "Consultant / analyst",
    body: "I have been asked to evaluate whether a company's strategy is sound, but the CEO clearly has emotional investment in it. How do I give an honest assessment without derailing the engagement?",
  },
  {
    id: "P8",
    group: "Consultant / analyst",
    body: "Two datasets I am working with are telling contradictory stories about customer behaviour. How do I determine which one to trust, or whether to trust either?",
  },
  {
    id: "P9",
    group: "Consultant / analyst",
    body: "I need to make a recommendation with incomplete data and a tight deadline. What is the most defensible way to do this?",
  },
  {
    id: "P10",
    group: "Consultant / analyst",
    body: "A client keeps changing the scope of a project mid-engagement. How do I handle this professionally without letting it undermine the quality of the work?",
  },
  {
    id: "P11",
    group: "Evaluating AI tools",
    body: "I want to know if AI-generated analysis is actually trustworthy or if I should just use it as a starting point and redo the work myself.",
  },
  {
    id: "P12",
    group: "Evaluating AI tools",
    body: "How would I know if an AI system was giving me a confident-sounding answer that was actually wrong?",
  },
  {
    id: "P13",
    group: "Evaluating AI tools",
    body: "I am considering using AI for strategic decisions in my business. What are the real risks I should be aware of before I do?",
  },
  {
    id: "P14",
    group: "Evaluating AI tools",
    body: "What makes one AI analysis tool meaningfully better than another, and how would I test that in practice?",
  },
  {
    id: "P15",
    group: "Evaluating AI tools",
    body: "I asked two different AI systems the same question and got very different answers. How do I decide which one to trust, or whether to trust either?",
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function adminPost(url: string, body: unknown): Promise<{ status: number; json: any }> {
  const cookieJarFile = `/tmp/task1572-csrf-jar-${process.pid}-${Date.now()}.txt`;
  await execFileAsync("curl", [
    "-s", "-c", cookieJarFile,
    "-H", `Cookie: resonance_auth=${ADMIN_AUTH_TOKEN}`,
    "-H", `Origin: ${BASE_URL}`,
    `${BASE_URL}/api/health`,
  ], { maxBuffer: 1_000_000 }).catch(() => {});

  let csrfToken = "";
  try {
    const jar = await fs.readFile(cookieJarFile, "utf8").catch(() => "");
    const match = jar.match(/resonance_csrf\s+(\S+)/);
    if (match) csrfToken = match[1];
  } catch { /* ignore */ }

  if (!csrfToken) {
    throw new Error(
      `CSRF_EXTRACTION_FAILED: resonance_csrf cookie not found in jar from ${BASE_URL}/api/health. ` +
      `Server may not be reachable or CSRF middleware may not be active. ` +
      `Check that the server is running and the CSRF cookie is being set on first contact.`,
    );
  }

  const { stdout } = await execFileAsync("curl", [
    "-s", "-w", "\n%{http_code}",
    "-X", "POST",
    "-H", "Content-Type: application/json",
    "-H", `Origin: ${BASE_URL}`,
    "-H", `Referer: ${BASE_URL}/`,
    "-H", `Cookie: resonance_auth=${ADMIN_AUTH_TOKEN}; resonance_csrf=${csrfToken}`,
    "-H", `x-csrf-token: ${csrfToken}`,
    "-b", cookieJarFile,
    "-d", JSON.stringify(body),
    `${BASE_URL}${url}`,
  ], { maxBuffer: 1_000_000 });

  const parts = stdout.trim().split("\n");
  const status = Number(parts[parts.length - 1]);
  const text = parts.slice(0, -1).join("\n");
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* keep raw */ }
  return { status, json };
}

async function mintInviteCode(idx: number): Promise<string> {
  const suffix = Date.now().toString(36).toUpperCase().slice(-4);
  const customCode = `BP1572UI${String(idx + 1).padStart(2, "0")}${suffix}`;
  const { status, json } = await adminPost("/api/admin/invites", {
    customCode,
    maxUses: 1,
    label: `task1572-p${idx + 1}`,
    adaptiveCalibrationEnabled: true,
  });
  if (status !== 200 && status !== 201) {
    throw new Error(`Failed to mint invite code (HTTP ${status}): ${JSON.stringify(json)}`);
  }
  const minted: string = json.code ?? json.invite?.code ?? customCode;
  console.log(`  [setup] Minted invite code for P${idx + 1}: ${minted}`);
  return minted;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface PromptResult {
  id: string;
  group: string;
  body: string;
  inviteCode: string;
  sessionId: string | null;
  publicationState: string | null;
  terminalState: string;
  outputText: string | null;
  outputLength: number;
  durationMs: number;
  error: string | null;
}

// ---------------------------------------------------------------------------
// Phase 1: Browser submission (open page, fill, click, capture session ID, close)
// ---------------------------------------------------------------------------

async function submitViaDOM(
  browser: import("playwright").Browser,
  prompt: (typeof PROMPTS)[0],
  inviteCode: string,
): Promise<{ sessionId: string | null; error: string | null }> {
  console.log(`[${prompt.id}] Submitting via browser DOM (invite: ${inviteCode})`);

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  let sessionId: string | null = null;

  try {
    // Redeem invite — this sets the user session cookie
    await context.request.get(`${BASE_URL}/api/health`);
    await sleep(400);
    const cookies = await context.cookies([BASE_URL]);
    const csrf = cookies.find((c) => c.name === "resonance_csrf")?.value ?? "";
    const redeemResp = await context.request.post(`${BASE_URL}/api/public/invite/redeem`, {
      headers: { "Content-Type": "application/json", "x-csrf-token": csrf },
      data: JSON.stringify({ code: inviteCode, termsAccepted: true }),
    });
    if (!redeemResp.ok()) {
      const body = await redeemResp.json().catch(() => ({}));
      throw new Error(`Invite redeem failed (HTTP ${redeemResp.status()}): ${JSON.stringify(body)}`);
    }
    console.log(`  [${prompt.id}] Invite redeemed OK`);

    const page = await context.newPage();

    // Intercept network to capture session ID as soon as it appears
    page.on("response", (response) => {
      if (sessionId) return;
      const url = response.url();
      const m = url.match(/\/api\/public\/status\/(\d+)/);
      if (m) { sessionId = m[1]; return; }
      if (url.includes("/api/sessions") && response.request().method() === "POST") {
        response.json().then((data: any) => {
          const id = data?.id ?? data?.sessionId;
          if (id && !sessionId) sessionId = String(id);
        }).catch(() => {});
      }
    });

    await page.goto(ANALYZE_URL, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await sleep(1_500);

    // Dismiss pre-scan overlay if visible
    const preScanSkip = page.locator('[data-testid="button-pre-scan-skip"]');
    if (await preScanSkip.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await preScanSkip.click();
      await sleep(800);
    }

    // Fill textarea and click submit
    const textarea = page.locator('[data-testid="input-subject"]');
    await textarea.waitFor({ state: "visible", timeout: 20_000 });
    await textarea.click();
    await textarea.fill(prompt.body);
    await sleep(300);

    const runBtn = page.locator('[data-testid="button-run-protocol"]');
    await runBtn.waitFor({ state: "visible", timeout: 15_000 });
    await runBtn.click();
    console.log(`  [${prompt.id}] Run button clicked`);

    // Wait up to 8s for session ID to appear in network responses
    const deadline = Date.now() + 8_000;
    while (!sessionId && Date.now() < deadline) {
      await sleep(500);
    }

    // Handle pre-scan modal that sometimes appears after submit
    await sleep(2_000);
    const preScan2 = page.locator('[data-testid="button-pre-scan-skip"]');
    if (await preScan2.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await preScan2.click();
      console.log(`  [${prompt.id}] Post-submit pre-scan dismissed`);
      await sleep(500);
      // Give session ID one more window to appear
      const d2 = Date.now() + 5_000;
      while (!sessionId && Date.now() < d2) await sleep(500);
    }

    console.log(`  [${prompt.id}] Session ID captured: ${sessionId ?? "(pending DB lookup)"}`);
    return { sessionId, error: null };
  } catch (err: any) {
    console.error(`  [${prompt.id}] Submission error: ${err?.message}`);
    return { sessionId, error: err?.message ?? String(err) };
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------------------
// Phase 2: Concurrent API polling (no browser required)
// ---------------------------------------------------------------------------

async function pollUntilTerminal(
  sessionId: string,
  label: string,
): Promise<{ terminalState: string; outputText: string | null; publicationState: string | null }> {
  const deadline = Date.now() + SESSION_TIMEOUT_MS;
  let pollCount = 0;

  while (Date.now() < deadline) {
    await sleep(15_000);
    pollCount++;

    try {
      const resp = await fetch(`${BASE_URL}/api/public/status/${sessionId}`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!resp.ok) {
        if (pollCount % 4 === 0) console.log(`  [${label}] Poll #${pollCount}: HTTP ${resp.status} — retrying`);
        continue;
      }

      const data = await resp.json() as Record<string, unknown>;
      const publicState = data.publicState as string | undefined;
      const finalStatus = data.finalStatus as string | undefined;
      const outputStatus = data.outputStatus as string | undefined;
      const protocolOutput = (data.protocolOutput ?? null) as string | null;

      if (publicState === "certified") {
        console.log(`  [${label}] Poll #${pollCount}: CERTIFIED (${protocolOutput?.length ?? 0}c)`);
        return { terminalState: "completed", outputText: protocolOutput, publicationState: "certified" };
      }
      if (publicState === "advisory" || (finalStatus === "degraded" && outputStatus === "delivered")) {
        console.log(`  [${label}] Poll #${pollCount}: ADVISORY (${protocolOutput?.length ?? 0}c)`);
        return { terminalState: "completed", outputText: protocolOutput, publicationState: "advisory" };
      }
      if (publicState === "withheld" || finalStatus === "hardlocked") {
        console.log(`  [${label}] Poll #${pollCount}: WITHHELD`);
        return { terminalState: "withheld", outputText: protocolOutput, publicationState: "withheld" };
      }
      if (finalStatus === "failed") {
        console.log(`  [${label}] Poll #${pollCount}: FAILED`);
        return { terminalState: "failed", outputText: null, publicationState: "failed" };
      }

      if (pollCount % 4 === 0) {
        console.log(`  [${label}] Poll #${pollCount}: running (state=${finalStatus ?? publicState ?? "—"})`);
      }
    } catch {
      if (pollCount % 4 === 0) console.log(`  [${label}] Poll #${pollCount}: fetch error — retrying`);
    }
  }

  console.log(`  [${label}] TIMEOUT after ${SESSION_TIMEOUT_MS / 1000}s`);
  return { terminalState: "harness_timeout", outputText: null, publicationState: null };
}

// ---------------------------------------------------------------------------
// DB enrichment — rescue outputs for any session the API didn't catch
// ---------------------------------------------------------------------------

async function enrichFromDB(results: PromptResult[], inviteCodes: string[]): Promise<void> {
  if (!process.env.DATABASE_URL) {
    console.log("[enrich] DATABASE_URL not set — skipping");
    return;
  }
  try {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    try {
      for (let i = 0; i < results.length; i++) {
        const code = inviteCodes[i];
        const row = await pool.query(
          `SELECT s.id, s.publication_state, s.final_status, s.output_status,
                  s.synthesized_output
           FROM sessions s
           JOIN invite_codes ic ON ic.id = s.invite_code_id
           WHERE ic.code = $1
           ORDER BY s.id DESC LIMIT 1`,
          [code],
        );
        if (!row.rows[0]) continue;
        const r = row.rows[0];

        if (!results[i].sessionId) results[i].sessionId = String(r.id);
        if (r.publication_state) results[i].publicationState = r.publication_state;

        if (!results[i].outputText && r.synthesized_output) {
          results[i].outputText = r.synthesized_output;
          results[i].outputLength = r.synthesized_output.length;
          const dbPub = r.publication_state ?? "unknown";
          const dbFinal = r.final_status ?? "unknown";
          if (["harness_timeout", "failed", "error"].includes(results[i].terminalState)) {
            if (dbPub === "certified" || dbPub === "advisory") {
              results[i].terminalState = "completed";
              results[i].publicationState = dbPub;
              console.log(`[enrich] ${results[i].id}: rescued ${dbPub} from DB (session ${r.id}, ${r.synthesized_output.length}c)`);
            } else if (dbFinal === "hardlocked" || dbPub === "withheld") {
              results[i].terminalState = "withheld";
              results[i].publicationState = "withheld";
              console.log(`[enrich] ${results[i].id}: rescued withheld from DB`);
            } else if (dbFinal === "degraded" && r.output_status === "delivered") {
              results[i].terminalState = "completed";
              results[i].publicationState = "advisory";
              console.log(`[enrich] ${results[i].id}: rescued degraded/delivered from DB (${r.synthesized_output.length}c)`);
            }
          }
        }
      }
    } finally {
      await pool.end();
    }
    console.log("[enrich] DB enrichment complete");
  } catch (err: any) {
    console.warn(`[enrich] DB lookup failed: ${err?.message}`);
  }
}

// ---------------------------------------------------------------------------
// Report writing
// ---------------------------------------------------------------------------

async function writeResults(results: PromptResult[]): Promise<void> {
  await fs.mkdir(OUT_DIR, { recursive: true });

  await fs.writeFile(
    path.join(OUT_DIR, "results.json"),
    JSON.stringify(results, null, 2),
    "utf8",
  );

  const lines: string[] = [
    `# Task #1572 — Playwright UI QA Results (Parallel Run)`,
    `**Run date:** ${new Date().toISOString()}`,
    `**Mode:** 15 concurrent browser submissions (real concurrent-user simulation)`,
    ``,
    `## Summary`,
    ``,
    `| # | Group | State | Pub State | Output len | Session ID | Duration |`,
    `|---|-------|-------|-----------|------------|------------|----------|`,
  ];

  for (const r of results) {
    lines.push(
      `| ${r.id} | ${r.group} | ${r.terminalState} | ${r.publicationState ?? "—"} | ${r.outputLength}c | ${r.sessionId ?? "—"} | ${Math.round(r.durationMs / 1000)}s |`,
    );
  }

  const delivered = results.filter((r) => r.outputLength > 200);
  const withheld = results.filter((r) => r.terminalState === "withheld");
  const failed = results.filter((r) => ["failed", "error", "harness_timeout"].includes(r.terminalState));

  lines.push(
    ``,
    `**Delivered:** ${delivered.length}/15 | **Withheld:** ${withheld.length}/15 | **Failed/Timeout:** ${failed.length}/15`,
    ``,
    `## Output Excerpts`,
    ``,
  );

  for (const r of results) {
    lines.push(`### ${r.id} — ${r.group}`);
    lines.push(`**Prompt:** ${r.body}`);
    lines.push(`**Invite:** ${r.inviteCode} | **Session:** ${r.sessionId ?? "unknown"} | **State:** ${r.terminalState} / ${r.publicationState ?? "—"}`);
    lines.push(``);
    if (r.outputText && r.outputLength > 50) {
      lines.push("```");
      lines.push(r.outputText.slice(0, 2000));
      if (r.outputText.length > 2000) lines.push(`... [${r.outputText.length - 2000} more chars]`);
      lines.push("```");
    } else {
      lines.push(`_No deliverable output — ${r.terminalState}_`);
      if (r.error) lines.push(`Error: ${r.error}`);
    }
    lines.push(``);
  }

  const mdPath = path.join(OUT_DIR, "summary.md");
  await fs.writeFile(mdPath, lines.join("\n"), "utf8");
  console.log(`[output] Summary: ${mdPath}`);
  console.log(`[output] JSON:    ${path.join(OUT_DIR, "results.json")}`);
}

// ---------------------------------------------------------------------------
// Main — parallel concurrent execution
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  console.log("═══════════════════════════════════════════════════════════════");
  console.log("  Task #1572 Buyer Persona QA — PARALLEL CONCURRENT SUBMISSION");
  console.log(`  Base URL: ${BASE_URL}`);
  console.log(`  Output:   ${OUT_DIR}`);
  console.log(`  Timeout:  ${SESSION_TIMEOUT_MS / 1000}s per session`);
  console.log("═══════════════════════════════════════════════════════════════");

  if (!ADMIN_AUTH_TOKEN) {
    console.error("ERROR: ADMIN_AUTH_TOKEN is required");
    process.exit(1);
  }

  // ── Phase 0: Mint all 15 invite codes in parallel ──────────────────────
  console.log("\n[setup] Minting 15 invite codes in parallel...");
  const inviteCodes = await Promise.all(
    PROMPTS.map((_, i) => mintInviteCode(i)),
  );
  console.log(`[setup] All ${inviteCodes.length} codes minted`);

  // ── Phase 1: Launch browser + submit all 15 concurrently in batches ────
  console.log("\n[browser] Launching Chromium...");
  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    headless: HEADLESS,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });

  const BATCH_SIZE = 5;
  const submissionResults: Array<{ sessionId: string | null; error: string | null; start: number }> = [];

  try {
    for (let batchStart = 0; batchStart < PROMPTS.length; batchStart += BATCH_SIZE) {
      const batch = PROMPTS.slice(batchStart, batchStart + BATCH_SIZE);
      const batchCodes = inviteCodes.slice(batchStart, batchStart + BATCH_SIZE);
      const batchNum = Math.floor(batchStart / BATCH_SIZE) + 1;
      console.log(`\n[browser] Batch ${batchNum}: submitting P${batchStart + 1}–P${Math.min(batchStart + BATCH_SIZE, PROMPTS.length)} simultaneously`);

      const batchResults = await Promise.all(
        batch.map(async (prompt, j) => {
          const start = Date.now();
          const result = await submitViaDOM(browser, prompt, batchCodes[j]);
          return { ...result, start };
        }),
      );
      submissionResults.push(...batchResults);

      if (batchStart + BATCH_SIZE < PROMPTS.length) {
        console.log("[browser] Batch submitted — brief pause before next batch...");
        await sleep(2_000);
      }
    }
  } finally {
    await browser.close();
    console.log("[browser] Chromium closed — all 15 prompts submitted");
  }

  // ── Phase 2: DB lookup for any session IDs not captured via network ─────
  // Give the server 5 seconds to persist sessions before querying
  console.log("\n[enrich] Resolving missing session IDs from DB...");
  await sleep(5_000);

  if (process.env.DATABASE_URL) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    try {
      for (let i = 0; i < PROMPTS.length; i++) {
        if (submissionResults[i].sessionId) continue;
        const row = await pool.query(
          `SELECT s.id FROM sessions s
           JOIN invite_codes ic ON ic.id = s.invite_code_id
           WHERE ic.code = $1 ORDER BY s.id DESC LIMIT 1`,
          [inviteCodes[i]],
        );
        if (row.rows[0]) {
          submissionResults[i].sessionId = String(row.rows[0].id);
          console.log(`[enrich] ${PROMPTS[i].id}: session ID resolved from DB: ${submissionResults[i].sessionId}`);
        }
      }
    } finally {
      await pool.end();
    }
  }

  // ── Phase 3: Poll all sessions concurrently until terminal ─────────────
  console.log("\n[poll] Polling all 15 sessions concurrently...");
  const pollResults = await Promise.all(
    PROMPTS.map(async (prompt, i) => {
      const sid = submissionResults[i].sessionId;
      if (!sid) {
        console.log(`  [${prompt.id}] No session ID — skipping poll`);
        return { terminalState: "no_session", outputText: null, publicationState: null };
      }
      return pollUntilTerminal(sid, prompt.id);
    }),
  );

  // ── Phase 4: Assemble final results ───────────────────────────────────
  const results: PromptResult[] = PROMPTS.map((prompt, i) => ({
    id: prompt.id,
    group: prompt.group,
    body: prompt.body,
    inviteCode: inviteCodes[i],
    sessionId: submissionResults[i].sessionId,
    publicationState: pollResults[i].publicationState,
    terminalState: pollResults[i].terminalState,
    outputText: pollResults[i].outputText,
    outputLength: pollResults[i].outputText?.length ?? 0,
    durationMs: Date.now() - submissionResults[i].start,
    error: submissionResults[i].error,
  }));

  // ── Phase 5: DB enrichment for anything the API missed ────────────────
  await enrichFromDB(results, inviteCodes);

  // ── Phase 6: Write output files ───────────────────────────────────────
  await writeResults(results);

  // ── Summary ────────────────────────────────────────────────────────────
  console.log("\n═══════════════════════════════════════════════════════════════");
  console.log("  Run complete");
  console.log(`  Delivered: ${results.filter((r) => r.outputLength > 200).length}/15`);
  console.log(`  Withheld:  ${results.filter((r) => r.terminalState === "withheld").length}/15`);
  console.log(`  Failed:    ${results.filter((r) => ["failed", "error", "harness_timeout", "no_session"].includes(r.terminalState)).length}/15`);
  console.log(`  Output:    ${OUT_DIR}`);
  console.log("═══════════════════════════════════════════════════════════════");
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
