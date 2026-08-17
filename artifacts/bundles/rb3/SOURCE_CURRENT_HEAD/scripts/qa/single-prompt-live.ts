#!/usr/bin/env tsx
/**
 * Single-prompt live runner — POSTs one user-provided prompt to the live
 * production site (https://urbanwolfprotocol.com) via the admin-authenticated
 * `/api/public/run` lane (admin sessions bypass the public per-IP rate limiter
 * per server/routes.ts:12898 — same lane Task #1228 used to capture the
 * remaining 3 grounded prompts after the public lane was IP-banned).
 *
 * Resumable / idempotent: persists state to `${QA_OUT_DIR}/state.json` after
 * each step. Re-invocations pick up where the last one left off so the bash
 * tool's per-call timeout cannot stall the capture.
 *
 * Usage:
 *   QA_OUT_DIR=.local/qa/single-prompt-2026-05-01 \
 *   PROMPT_FILE=.local/qa/single-prompt-2026-05-01/prompt.txt \
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... \
 *     tsx scripts/qa/single-prompt-live.ts
 */
import { promises as fs } from "node:fs";
import * as fsSync from "node:fs";
import * as path from "node:path";

const BASE = process.env.LIVE_BASE_URL ?? "https://urbanwolfprotocol.com";
const OUT_DIR = process.env.QA_OUT_DIR!;
if (!OUT_DIR) throw new Error("QA_OUT_DIR is required");
const PROMPT_FILE = process.env.PROMPT_FILE!;
if (!PROMPT_FILE) throw new Error("PROMPT_FILE is required");
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("ADMIN_EMAIL + ADMIN_PASSWORD required");

fsSync.mkdirSync(OUT_DIR, { recursive: true });
const STATE_PATH = path.join(OUT_DIR, "state.json");

const POLL_BUDGET_MS = Number(process.env.QA_POLL_BUDGET_MS ?? "85000");
const POLL_INTERVAL_MS = Number(process.env.QA_POLL_INTERVAL_MS ?? "5000");
const HARD_DEADLINE_MS = Number(process.env.QA_HARD_DEADLINE_MS ?? String(20 * 60 * 1000));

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
      if (value === "" || /;\s*Max-Age=0\b/i.test(sc)) { this.store.delete(name); continue; }
      this.store.set(name, value);
    }
  }
  load(o: Record<string, string> | undefined | null) { if (o) for (const [k, v] of Object.entries(o)) this.store.set(k, v); }
  get(n: string) { return this.store.get(n); }
  toHeader() { return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
  serialize() { return Object.fromEntries(this.store.entries()); }
}

function readSetCookieList(headers: Headers): string[] {
  const raw = (headers as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function http<T = unknown>(
  jar: CookieJar, method: string, url: string, body?: unknown, timeoutMs = 30_000,
): Promise<{ status: number; json: T | string | null }> {
  const headers: Record<string, string> = {
    "user-agent": "QA-SinglePromptLive/1.0",
    "origin": BASE, "referer": `${BASE}/`,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${url}`, {
      method, headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    jar.ingest(readSetCookieList(res.headers));
    const text = await res.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch { /* keep text */ }
    return { status: res.status, json };
  } finally { clearTimeout(t); }
}

async function loginAdmin(): Promise<CookieJar> {
  const jar = new CookieJar();
  await http(jar, "GET", "/api/health");
  if (!jar.get("resonance_csrf")) await http(jar, "GET", "/");
  if (!jar.get("resonance_csrf")) throw new Error("CSRF cookie not seeded");
  const r = await http(jar, "POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  if (r.status !== 200) throw new Error(`admin login failed: ${r.status} ${JSON.stringify(r.json)}`);
  return jar;
}

function isTerminal(b: any): boolean {
  if (!b || typeof b !== "object") return false;
  const s = String(b.status ?? "").toLowerCase();
  if (["completed", "failed", "withheld", "hardlocked", "blocked", "stopped", "hardlocked_reviewable", "knowledge_gap", "cancelled"].includes(s)) return true;
  const d = String(b.deliveryState ?? "").toLowerCase();
  if (["completed", "failed", "withheld", "hardlocked", "blocked", "delivered", "delivered_advisory"].includes(d)) return true;
  if (b.isDelivered === true && b.deliveredAt) return true;
  if (b.serverCompletedAt) return true;
  return false;
}

async function captureAll(jar: CookieJar, sid: number) {
  const viewer = await http(jar, "GET", `/api/public/session/${sid}/view`);
  const adminContent = await http(jar, "GET", `/api/admin/sessions/${sid}/content`);
  const adminAdaptive = await http(jar, "GET", `/api/admin/sessions/${sid}/adaptive-intelligence`);
  return {
    viewer: { status: viewer.status, json: viewer.json },
    adminContent: { status: adminContent.status, json: adminContent.json },
    adminAdaptive: { status: adminAdaptive.status, json: adminAdaptive.json },
  };
}

async function loadState(): Promise<any> {
  try { return JSON.parse(await fs.readFile(STATE_PATH, "utf8")); } catch { return null; }
}
async function saveState(s: any) { await fs.writeFile(STATE_PATH, JSON.stringify(s, null, 2)); }

(async () => {
  const promptBody = (await fs.readFile(PROMPT_FILE, "utf8")).trim();
  if (!promptBody) throw new Error("prompt body is empty");

  let state = (await loadState()) ?? {
    promptBody,
    base: BASE,
    startedAt: null as string | null,
    sessionId: null as number | null,
    deadlineAt: null as string | null,
    pollHistory: [] as any[],
    state: "init",
    finalCapture: null as any,
    completedAt: null as string | null,
  };
  if (state.promptBody !== promptBody) {
    if (process.env.QA_ALLOW_PROMPT_RESET !== "1") {
      console.error(
        "[single-prompt] prompt body in PROMPT_FILE differs from state.json.\n" +
        "  Refusing to auto-resubmit a fresh production run without confirmation.\n" +
        "  Set QA_ALLOW_PROMPT_RESET=1 to override (this will submit a NEW live run)."
      );
      process.exit(1);
    }
    console.log("[single-prompt] prompt body changed and QA_ALLOW_PROMPT_RESET=1 — resetting state");
    state = {
      promptBody, base: BASE, startedAt: null, sessionId: null,
      deadlineAt: null, pollHistory: [], state: "init", finalCapture: null, completedAt: null,
    };
  }

  // Cookies are intentionally NOT persisted to disk — re-login on each
  // invocation keeps the admin session cookie out of the QA artifact bundle.
  const jar = await loginAdmin();

  if (state.state === "init") {
    state.startedAt = new Date().toISOString();
    state.deadlineAt = new Date(Date.now() + HARD_DEADLINE_MS).toISOString();
    // Persist a "submitting" state BEFORE the POST so a process death
    // between POST returning and saveState cannot cause a duplicate submit
    // on the next invocation.
    state.state = "submitting";
    await saveState(state);
    console.log(`[single-prompt] submitting (admin lane) at ${state.startedAt}`);
    const sub = await http<any>(jar, "POST", "/api/public/run", { input: promptBody, provider: "openai" });
    if (![200, 201, 202].includes(sub.status)) {
      state.state = "submit_failed";
      state.finalCapture = { submit: { status: sub.status, json: sub.json } };
      state.completedAt = new Date().toISOString();
      await saveState(state);
      console.error(`submit failed: ${sub.status}`);
      process.exit(1);
    }
    const j: any = sub.json;
    state.sessionId = Number(j.sessionId ?? j.session_id ?? j.id);
    state.state = "polling";
    await saveState(state);
    console.log(`[single-prompt] sid=${state.sessionId} submitted, polling…`);
  } else if (state.state === "submitting") {
    // The previous invocation died between submit and confirmation. Refuse
    // to re-submit blindly — operator must confirm or recover manually.
    console.error(
      `[single-prompt] previous run is in 'submitting' state — its POST may or may not\n` +
      `  have reached the server. Refusing to auto-resubmit. Inspect admin sessions for\n` +
      `  any new live run, then either set state.json -> 'polling' with the correct\n` +
      `  sessionId, or delete state.json and set QA_ALLOW_PROMPT_RESET=1 to start fresh.`
    );
    process.exit(1);
  }

  if (state.state === "polling") {
    const sid = state.sessionId!;
    const start = Date.now();
    while (Date.now() - start < POLL_BUDGET_MS) {
      const r = await http<any>(jar, "GET", `/api/public/sessions/${sid}/auto-run-status`);
      const body = r.json && typeof r.json === "object" ? (r.json as any) : null;
      const entry = {
        ts: new Date().toISOString(),
        status: r.status,
        phase: body?.currentPhaseIndex,
        ds: body?.deliveryState,
        cc: body?.completedCount,
        sca: body?.serverCompletedAt,
      };
      state.pollHistory.push(entry);
      console.log(`  poll ds=${entry.ds ?? "-"} phase=${entry.phase ?? "-"} cc=${entry.cc ?? "-"}`);
      await saveState(state);
      if (isTerminal(body)) { state.state = "terminal"; break; }
      if (state.deadlineAt && Date.now() > new Date(state.deadlineAt).getTime()) {
        state.state = "deadline_exceeded"; break;
      }
      await new Promise(res => setTimeout(res, POLL_INTERVAL_MS));
    }
    await saveState(state);
    if (state.state === "polling") {
      console.log(`[single-prompt] poll budget exceeded — exiting; re-invoke to continue`);
      process.exit(0);
    }
  }

  if (state.state === "terminal" || state.state === "deadline_exceeded") {
    const sid = state.sessionId!;
    console.log(`[single-prompt] capturing sid=${sid}`);
    const cap = await captureAll(jar, sid);
    state.finalCapture = cap;
    state.completedAt = new Date().toISOString();
    state.state = "captured";
    await saveState(state);
    console.log(`[single-prompt] done. State: ${state.state}. Output: ${OUT_DIR}/state.json`);
  }

  if (state.state === "captured") {
    console.log("DONE");
  }
})().catch(e => { console.error("FATAL:", e?.stack ?? e); process.exit(1); });
