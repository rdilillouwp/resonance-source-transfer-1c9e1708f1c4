#!/usr/bin/env tsx
/**
 * Parallel Showcase Run — 10 prompts against production.
 *
 * Admin sessions bypass the public per-IP rate limiter (server/routes.ts,
 * same lane used by single-prompt-live.ts). Each prompt runs under a cloned
 * admin jar so session cookies are tracked independently per run.
 *
 * Output is collected by fetching all non-empty phase outputs and joining
 * them, mirroring fetchSessionOutput in server/lib/evaluation/runner.ts.
 *
 * Usage:
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... \
 *     npx tsx scripts/parallel-showcase-run.ts
 *
 * Optional:
 *   BASE_URL      — defaults to https://urbanwolfprotocol.com
 *   POLL_TIMEOUT  — seconds to wait per session (default: 1200)
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";

const BASE = process.env.BASE_URL ?? "https://urbanwolfprotocol.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const POLL_TIMEOUT_MS = Number(process.env.POLL_TIMEOUT ?? 1200) * 1000;
const OUT_DIR = path.join(process.cwd(), "load-test-results");
const OUT_FILE = path.join(OUT_DIR, "SHOWCASE_COMBINED.md");

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error("ADMIN_EMAIL and ADMIN_PASSWORD are required.");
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
// Cookie jar
// ---------------------------------------------------------------------------

class CookieJar {
  private store = new Map<string, string>();

  ingest(setCookies: string[]): void {
    for (const sc of setCookies) {
      const [pair] = sc.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!name) continue;
      if (value === "" || /;\s*Max-Age=0\b/i.test(sc)) {
        this.store.delete(name);
        continue;
      }
      this.store.set(name, value);
    }
  }

  get(name: string): string | undefined { return this.store.get(name); }
  toHeader(): string {
    return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  clone(): CookieJar {
    const j = new CookieJar();
    this.store.forEach((v, k) => (j as any).store.set(k, v));
    return j;
  }
}

function readSetCookieList(headers: Headers): string[] {
  const raw = (headers as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

// ---------------------------------------------------------------------------
// HTTP helper
// ---------------------------------------------------------------------------

async function http(
  jar: CookieJar,
  method: string,
  url: string,
  body?: unknown,
): Promise<{ status: number; json: any; text: string }> {
  const headers: Record<string, string> = {
    "user-agent": "RESONANCE-ShowcaseRun/1.0",
    origin: BASE,
    referer: `${BASE}/`,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;

  const res = await fetch(`${BASE}${url}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  jar.ingest(readSetCookieList(res.headers));
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /**/ }
  return { status: res.status, json, text };
}

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// Admin login — admin sessions bypass the per-IP rate limiter
// ---------------------------------------------------------------------------

async function loginAdmin(): Promise<CookieJar> {
  const jar = new CookieJar();
  // Seed CSRF
  await http(jar, "GET", "/healthz/live");
  if (!jar.get("resonance_csrf")) await http(jar, "GET", "/");
  if (!jar.get("resonance_csrf")) throw new Error("Could not obtain CSRF cookie");
  // Login
  const resp = await http(jar, "POST", "/api/auth/login",
    { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  if (resp.status !== 200) {
    throw new Error(`Admin login failed (${resp.status}): ${JSON.stringify(resp.json)}`);
  }
  return jar;
}

// ---------------------------------------------------------------------------
// Session flow
// ---------------------------------------------------------------------------

async function startRun(jar: CookieJar, input: string): Promise<number> {
  const resp = await http(jar, "POST", "/api/public/run", { input });
  const j = resp.json;
  const sessionId =
    j && typeof j === "object"
      ? (j.sessionId ?? j.session_id ?? j.id)
      : null;
  if (!sessionId) {
    throw new Error(`/api/public/run failed (${resp.status}): ${JSON.stringify(j)}`);
  }
  return Number(sessionId);
}

async function triggerAutoRun(jar: CookieJar, sessionId: number): Promise<void> {
  const resp = await http(jar, "POST", `/api/public/sessions/${sessionId}/auto-run`, {});
  if (!resp.status.toString().startsWith("2")) {
    const j = resp.json;
    if (resp.status === 400 && (j?.completed === true || j?.knowledgeGap === true)) return;
    throw new Error(`auto-run failed (${resp.status}): ${JSON.stringify(j)}`);
  }
}

async function pollUntilTerminal(jar: CookieJar, sessionId: number): Promise<string> {
  const start = Date.now();
  let interval = 4000;
  while (Date.now() - start < POLL_TIMEOUT_MS) {
    await sleep(interval);
    interval = Math.min(interval * 1.3, 20000);
    try {
      const resp = await http(jar, "GET", `/api/public/sessions/${sessionId}/auto-run-status`);
      const status = resp.json?.status ?? resp.json?.sessionStatus ?? "";
      if (TERMINAL.has(status)) return status;
    } catch { /**/ }
  }
  throw new Error(`Timed out after ${Math.round(POLL_TIMEOUT_MS / 1000)}s`);
}

/**
 * Fetch session output.
 * Primary: synthesizedOutput from the admin session endpoint.
 * Fallback: concatenate non-empty phase outputs from admin /phases endpoint.
 */
async function fetchOutput(jar: CookieJar, sessionId: number): Promise<string> {
  // Primary — synthesizedOutput on the session record
  const sessionResp = await http(jar, "GET", `/api/sessions/${sessionId}`);
  if (sessionResp.status === 200) {
    const synth: string | null | undefined = sessionResp.json?.synthesizedOutput;
    const initErr = "initialization issue";
    if (typeof synth === "string" && synth.trim().length > 100 && !synth.includes(initErr)) {
      return synth.trim();
    }
  }

  // Fallback — concatenate phase outputs (admin endpoint returns flat array)
  const phasesResp = await http(jar, "GET", `/api/sessions/${sessionId}/phases`);
  if (phasesResp.status !== 200) {
    throw new Error(`/phases failed (${phasesResp.status})`);
  }
  const phases = Array.isArray(phasesResp.json) ? phasesResp.json : [];

  const parts: string[] = [];
  for (const phase of phases as Array<{ phaseId?: string; output?: string | null }>) {
    if (typeof phase.output === "string" && phase.output.trim().length > 0) {
      parts.push(phase.output.trim());
    }
  }

  if (parts.length === 0) {
    throw new Error(`Session ${sessionId} has no usable output (synth empty, phases empty)`);
  }

  return parts.join("\n\n---\n\n");
}

// ---------------------------------------------------------------------------
// Per-prompt runner — clones the admin jar so each run is tracked independently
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

async function runOnePrompt(adminJar: CookieJar, idx: number): Promise<RunResult> {
  const prompt = PROMPTS[idx];
  const start = Date.now();
  let sessionId: number | null = null;
  try {
    // Clone so each prompt tracks its own session state independently
    const jar = adminJar.clone();

    sessionId = await startRun(jar, prompt);
    console.log(`  [${idx + 1}/10] session ${sessionId} started`);

    await triggerAutoRun(jar, sessionId);
    const state = await pollUntilTerminal(jar, sessionId);
    const elapsed = Date.now() - start;
    console.log(
      `  [${idx + 1}/10] session ${sessionId} → ${state} (${Math.round(elapsed / 1000)}s)`,
    );

    if (state === "failed" || state === "cancelled") {
      return {
        idx, prompt, sessionId, state, elapsedMs: elapsed,
        output: null,
        error: `Terminal state: ${state}`,
      };
    }

    const output = await fetchOutput(jar, sessionId);
    return { idx, prompt, sessionId, state, elapsedMs: elapsed, output, error: null };
  } catch (err) {
    const elapsed = Date.now() - start;
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`  [${idx + 1}/10] FAILED (session ${sessionId ?? "none"}): ${msg}`);
    return {
      idx, prompt, sessionId,
      state: "error",
      elapsedMs: elapsed,
      output: null,
      error: msg,
    };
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
  lines.push(`**Prompts:** 10 fired in parallel`);
  lines.push(`**Wall-clock:** ${fmt(wallMs)}`);
  lines.push(`**Completed:** ${ok.length}/10`);
  lines.push(`**Failed/error:** ${results.length - ok.length}/10`);
  lines.push(
    `**p50:** ${times.length ? fmt(pct(times, 50)) : "—"} | **p95:** ${times.length ? fmt(pct(times, 95)) : "—"}`,
  );
  lines.push(`\n---\n`);

  for (const r of results) {
    lines.push(`## Prompt ${r.idx + 1} of 10`);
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
  console.log(`Target: ${BASE}`);
  console.log(`Prompts: ${PROMPTS.length} — all firing simultaneously`);
  console.log(`\nLogging in as admin (bypasses per-IP rate limiter)...`);

  const adminJar = await loginAdmin();
  console.log(`Admin session established.\n`);

  console.log(`Launching ${PROMPTS.length} sessions in parallel...\n`);
  const wallStart = Date.now();
  const settled = await Promise.allSettled(
    PROMPTS.map((_, idx) => runOnePrompt(adminJar, idx)),
  );
  const wallMs = Date.now() - wallStart;

  const results: RunResult[] = settled.map((r, idx) => {
    if (r.status === "fulfilled") return r.value;
    return {
      idx,
      prompt: PROMPTS[idx],
      sessionId: null,
      state: "error",
      elapsedMs: wallMs,
      output: null,
      error: r.reason instanceof Error ? r.reason.message : String(r.reason),
    };
  });
  results.sort((a, b) => a.idx - b.idx);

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
