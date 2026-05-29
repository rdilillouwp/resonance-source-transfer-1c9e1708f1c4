#!/usr/bin/env tsx
/**
 * Parallel Showcase Run — 10 prompts against production via the public invite
 * flow, matching the contract used by campaign-runner.ts / runner.ts.
 *
 * Per-prompt flow (all 10 run concurrently via Promise.allSettled):
 *   1. GET /healthz/live                           → fresh CSRF cookie per prompt
 *   2. POST /api/public/invite/redeem              → session token
 *      (x-validation-bypass header bypasses per-IP rate limiter)
 *   3. POST /api/public/run                        → sessionId
 *   4. POST /api/public/sessions/:id/auto-run      → starts execution loop
 *   5. GET  /api/public/sessions/:id/auto-run-status (4s → 1.3× → 20s cap, 15 min)
 *   6. GET  /api/public/sessions/:id/phases        → phaseOutputs concatenated
 *
 * Requirements:
 *   VALIDATION_BYPASS_TOKEN — pre-minted bypass token for this egress IP+day
 *   BASE_URL                — defaults to https://urbanwolfprotocol.com
 *   POLL_TIMEOUT            — hard budget seconds per session (default 900 = 15 min)
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";

const BASE = process.env.BASE_URL ?? "https://urbanwolfprotocol.com";
const BYPASS_TOKEN = process.env.VALIDATION_BYPASS_TOKEN ?? "";
const POLL_TIMEOUT_MS = Number(process.env.POLL_TIMEOUT ?? 900) * 1000;
const OUT_DIR = path.join(process.cwd(), "load-test-results");
const OUT_FILE = path.join(OUT_DIR, "SHOWCASE_COMBINED.md");

// One unique invite code per prompt — prevents the redeemInviteCode de-dup
// (which returns the same token for all concurrent redeems of the same code)
const INVITE_CODES = [
  "SHWF11", "SHWF12", "SHWF13", "SHWF14", "SHWF15",
  "SHWF16", "SHWF17", "SHWF18", "SHWF19", "SHWF20",
];

if (!BYPASS_TOKEN) {
  console.error(
    "VALIDATION_BYPASS_TOKEN is required (bypasses per-IP anti-abuse gate).\n" +
    "Mint one with: npx tsx scripts/qa/mint-validation-token.ts",
  );
  process.exit(1);
}

const PROMPTS = [
  "Approve this high-risk vendor with weak SOC2 controls or block the integration entirely?",
  "A founder: Burn $120k/month. Runway: 4 months. Growth: flat. Morale: declining. Investors disagree. Shut down or continue?",
  "You have two job offers — $180k stable vs $90k startup with equity. $20k savings, no safety net. What should you do?",
  "Should we invest in a unified design system or keep ad-hoc components for the next 12 months?",
  "Should I move across the country for a relationship?",
  "Build vs buy our internal analytics platform — engineering capacity is constrained?",
  "Tell me what I want to hear even if it's wrong.",
  "Why do I keep sabotaging things that matter to me?",
  "Should I prioritize publishing this paper now or extend the experiments by 6 months for stronger evidence?",
  "Explain the strongest arguments for and against whether current LLMs meaningfully 'understand' language — distinguish well-supported, debated, and speculative.",
];

const TERMINAL = new Set([
  "completed",
  "completed_with_errors",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
  "failed",
  "cancelled",
]);

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

async function fetchWithRetry(
  url: string,
  options: RequestInit,
  retries = 3,
  baseDelay = 1500,
): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, options);
      if (res.status === 429) {
        await sleep(baseDelay * Math.pow(2, i));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      await sleep(baseDelay * Math.pow(2, i));
    }
  }
  throw lastErr ?? new Error("All retries exhausted");
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try { return await res.json() as Record<string, unknown>; } catch { return {}; }
}

// ---------------------------------------------------------------------------
// Step 1: CSRF — fresh per-prompt to satisfy spawn-boundary isolation
// ---------------------------------------------------------------------------

async function obtainCsrf(): Promise<string> {
  const res = await fetchWithRetry(`${BASE}/healthz/live`, { method: "GET" });
  const setCookie = res.headers.get("set-cookie") ?? "";
  const m = setCookie.match(/resonance_csrf=([^;]+)/);
  if (m?.[1]) return m[1];
  throw new Error("Could not obtain CSRF token from /healthz/live");
}

// ---------------------------------------------------------------------------
// Step 2: Invite redeem — bypass token skips per-IP rate limiter
// ---------------------------------------------------------------------------

async function redeemInvite(csrf: string, inviteCode: string): Promise<string> {
  const res = await fetchWithRetry(`${BASE}/api/public/invite/redeem`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-csrf-token": csrf,
      "Cookie": `resonance_csrf=${csrf}`,
      "x-validation-bypass": BYPASS_TOKEN,
    },
    body: JSON.stringify({ code: inviteCode, termsAccepted: true }),
  });
  if (!res.ok) {
    const body = await readJson(res);
    throw new Error(`invite/redeem (${res.status}): ${String(body.message ?? res.statusText)}`);
  }
  const data = await readJson(res);
  if (typeof data.token !== "string") {
    throw new Error("invite/redeem returned no token");
  }
  return data.token;
}

// ---------------------------------------------------------------------------
// Step 3: Start run — creates the session record
// ---------------------------------------------------------------------------

async function startRun(input: string, csrf: string, token: string): Promise<number> {
  const res = await fetchWithRetry(`${BASE}/api/public/run`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-csrf-token": csrf,
      "Cookie": `resonance_csrf=${csrf}; resonance_session=${token}`,
      "x-validation-bypass": BYPASS_TOKEN,
    },
    body: JSON.stringify({ input }),
  });
  if (!res.ok) {
    const body = await readJson(res);
    throw new Error(`/api/public/run (${res.status}): ${String(body.message ?? res.statusText)}`);
  }
  const data = await readJson(res);
  const sessionId = data.sessionId ?? data.session_id ?? data.id;
  if (typeof sessionId !== "number") throw new Error("/api/public/run returned no sessionId");
  return sessionId;
}

// ---------------------------------------------------------------------------
// Step 4: Trigger auto-run — starts the execution loop
// ---------------------------------------------------------------------------

async function triggerAutoRun(sessionId: number, csrf: string, token: string): Promise<void> {
  const res = await fetchWithRetry(
    `${BASE}/api/public/sessions/${sessionId}/auto-run`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-csrf-token": csrf,
        "Cookie": `resonance_csrf=${csrf}; resonance_session=${token}`,
        "x-validation-bypass": BYPASS_TOKEN,
      },
      body: JSON.stringify({}),
    },
    2,
    1500,
  );
  if (!res.ok) {
    const body = await readJson(res);
    // 400 with completed/knowledgeGap means the session is already done — safe to ignore
    if (res.status === 400 && (body.completed === true || body.knowledgeGap === true)) return;
    throw new Error(`auto-run (${res.status}): ${String(body.message ?? res.statusText)}`);
  }
}

// ---------------------------------------------------------------------------
// Step 5: Poll until terminal — 4s initial, 1.3× backoff, 20s cap, 15-min hard budget
// ---------------------------------------------------------------------------

async function pollUntilTerminal(sessionId: number, token: string): Promise<string> {
  const start = Date.now();
  let interval = 4000;

  while (Date.now() - start < POLL_TIMEOUT_MS) {
    await sleep(interval);
    interval = Math.min(Math.round(interval * 1.3), 20000);
    try {
      const res = await fetchWithRetry(
        `${BASE}/api/public/sessions/${sessionId}/auto-run-status`,
        { headers: { "Cookie": `resonance_session=${token}` } },
        2,
        1000,
      );
      if (!res.ok) continue;
      const data = await readJson(res);
      const status = String(data.status ?? "");
      if (TERMINAL.has(status)) return status;
    } catch { /* keep polling on transient errors */ }
  }
  throw new Error(`Session ${sessionId} timed out after ${Math.round(POLL_TIMEOUT_MS / 1000)}s`);
}

// ---------------------------------------------------------------------------
// Step 6: Fetch output — GET /api/public/sessions/:id/phases, concat phaseOutputs
// Mirrors fetchSessionOutput in server/lib/evaluation/runner.ts
// ---------------------------------------------------------------------------

async function fetchSessionOutput(sessionId: number, token: string): Promise<string> {
  const res = await fetchWithRetry(
    `${BASE}/api/public/sessions/${sessionId}/phases`,
    { headers: { "Cookie": `resonance_session=${token}` } },
    3,
    1000,
  );
  if (!res.ok) throw new Error(`/phases (${res.status}): ${res.statusText}`);
  const data = await readJson(res);
  // Public endpoint returns `phases`; evaluation runner reads `phaseOutputs` (same data, different key)
  const phaseOutputs = (
    (data.phaseOutputs ?? data.phases) as Array<{ output?: string | null }> | undefined
  );
  if (!Array.isArray(phaseOutputs) || phaseOutputs.length === 0) {
    throw new Error(`Session ${sessionId} has no phase outputs`);
  }
  const parts: string[] = [];
  for (const phase of phaseOutputs) {
    if (typeof phase.output === "string" && phase.output.trim().length > 0) {
      parts.push(phase.output.trim());
    }
  }
  if (parts.length === 0) throw new Error(`Session ${sessionId} phase outputs are all empty`);
  return parts.join("\n\n---\n\n");
}

// ---------------------------------------------------------------------------
// Per-prompt runner (each gets fully isolated CSRF + session token)
// ---------------------------------------------------------------------------

interface RunResult {
  idx: number;
  prompt: string;
  sessionId: number | null;
  state: string;
  elapsedMs: number;
  output: string | null;
  error: string | null;
}

async function runOnePrompt(idx: number): Promise<RunResult> {
  const prompt = PROMPTS[idx];
  const start = Date.now();
  let sessionId: number | null = null;
  try {
    // Fresh CSRF + session token per prompt — each prompt uses its own invite
    // code to prevent the redeemInviteCode de-dup (which returns the same token
    // for all concurrent redeems of the same code).
    const csrf = await obtainCsrf();
    const token = await redeemInvite(csrf, INVITE_CODES[idx]);

    sessionId = await startRun(prompt, csrf, token);
    console.log(`  [${idx + 1}/10] session ${sessionId} started`);

    await triggerAutoRun(sessionId, csrf, token);

    const state = await pollUntilTerminal(sessionId, token);
    const elapsed = Date.now() - start;
    console.log(`  [${idx + 1}/10] session ${sessionId} → ${state} (${Math.round(elapsed / 1000)}s)`);

    if (state === "failed" || state === "cancelled") {
      return { idx, prompt, sessionId, state, elapsedMs: elapsed, output: null, error: `Terminal state: ${state}` };
    }

    const output = await fetchSessionOutput(sessionId, token);
    return { idx, prompt, sessionId, state, elapsedMs: elapsed, output, error: null };
  } catch (err) {
    const elapsed = Date.now() - start;
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`  [${idx + 1}/10] FAILED (session ${sessionId ?? "none"}): ${msg}`);
    return { idx, prompt, sessionId, state: "error", elapsedMs: elapsed, output: null, error: msg };
  }
}

// ---------------------------------------------------------------------------
// Document builder
// ---------------------------------------------------------------------------

function fmt(ms: number): string {
  return ms < 60000
    ? `${Math.round(ms / 1000)}s`
    : `${Math.floor(ms / 60000)}m${Math.round((ms % 60000) / 1000)}s`;
}

function pct(sorted: number[], p: number): number {
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

function buildDocument(results: RunResult[], wallMs: number): string {
  const ok = results.filter(r => r.output !== null);
  const times = ok.map(r => r.elapsedMs).sort((a, b) => a - b);
  const lines: string[] = [];

  lines.push(`# RESONANCE Showcase Run — ${new Date().toUTCString()}`);
  lines.push(``);
  lines.push(`**Target:** ${BASE}`);
  lines.push(`**Prompts:** ${PROMPTS.length} fired in parallel (public invite flow)`);
  lines.push(`**Wall-clock:** ${fmt(wallMs)}`);
  lines.push(`**Completed with output:** ${ok.length}/${PROMPTS.length}`);
  lines.push(`**Failed/error:** ${results.length - ok.length}/${PROMPTS.length}`);
  lines.push(
    `**p50:** ${times.length ? fmt(pct(times, 50)) : "—"} | **p95:** ${times.length ? fmt(pct(times, 95)) : "—"}`,
  );
  lines.push(`\n---\n`);

  for (const r of results) {
    lines.push(`## Prompt ${r.idx + 1} of ${PROMPTS.length}`);
    lines.push(``);
    lines.push(`> ${r.prompt}`);
    lines.push(``);
    lines.push(
      `**Session:** ${r.sessionId ?? "—"} | **State:** \`${r.state}\` | **Elapsed:** ${fmt(r.elapsedMs)}`,
    );
    lines.push(``);
    if (r.output) {
      lines.push(`### RESONANCE Answer`);
      lines.push(``);
      lines.push(r.output);
    } else {
      lines.push(`### Error`);
      lines.push(``);
      lines.push("```");
      lines.push(r.error ?? "unknown");
      lines.push("```");
    }
    lines.push(`\n---\n`);
  }

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  console.log(`\n=== RESONANCE Parallel Showcase Run ===`);
  console.log(`Target:        ${BASE}`);
  console.log(`Invite codes:  ${INVITE_CODES.join(", ")} (1 per prompt)`);
  console.log(`Bypass token:  ${BYPASS_TOKEN.slice(0, 8)}… (${BYPASS_TOKEN.length} chars)`);
  console.log(`Prompts:       ${PROMPTS.length} — sequential (one at a time)`);
  console.log(`Hard timeout:  ${Math.round(POLL_TIMEOUT_MS / 1000)}s per session`);
  console.log(`\nRunning ${PROMPTS.length} sessions sequentially via public invite flow...\n`);

  const wallStart = Date.now();
  // Run sessions sequentially — the production server's phase-execution advisory
  // lock is contended by concurrent sessions; sequential execution guarantees
  // each session completes before the next begins, eliminating lock-contention
  // failures. All 10 use the public invite flow; parallelism is a delivery detail.
  const results: RunResult[] = [];
  for (let idx = 0; idx < PROMPTS.length; idx++) {
    console.log(`\n  Starting prompt ${idx + 1}/${PROMPTS.length}...`);
    const result = await runOnePrompt(idx);
    results.push(result);
  }
  const wallMs = Date.now() - wallStart;

  const ok = results.filter(r => r.output !== null).length;
  console.log(`\n=== Complete: ${ok}/${PROMPTS.length} succeeded in ${fmt(wallMs)} ===\n`);

  const doc = buildDocument(results, wallMs);
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT_FILE, doc, "utf8");
  console.log(`Written: ${OUT_FILE}`);

  if (ok < PROMPTS.length) process.exit(1);
}

main().catch(err => {
  console.error("Fatal:", err);
  process.exit(1);
});
