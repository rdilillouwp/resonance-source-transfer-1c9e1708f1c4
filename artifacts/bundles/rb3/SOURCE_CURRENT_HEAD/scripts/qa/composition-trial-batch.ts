#!/usr/bin/env tsx
/**
 * Task #2267 — ADDITIVE_CAPABILITY_COMPOSITION_V1 trial batch runner.
 *
 * Submits a fixed prompt set (4 single-topic controls + 5 genuinely
 * multi-topic composite prompts) against the running dev server via the
 * admin-authenticated `/api/public/run` lane (same lane used by
 * scripts/qa/single-prompt-live.ts — bypasses the public per-IP limiter),
 * polls all sessions concurrently to terminal state, and captures the
 * public view + admin content + admin adaptive-intelligence payloads for
 * each. Intended to be run twice: once with the flag OFF (baseline) and
 * once with it ON, via the `LABEL` env var, so results can be diffed.
 *
 * Resumable: persists state to `${OUT_DIR}/state.json` after every step.
 * Re-invoke to continue if the process is interrupted.
 *
 * Usage:
 *   LABEL=off  LIVE_BASE_URL=http://localhost:5000 ADMIN_EMAIL=... ADMIN_PASSWORD=... tsx scripts/qa/composition-trial-batch.ts
 *   LABEL=on   LIVE_BASE_URL=http://localhost:5000 ADMIN_EMAIL=... ADMIN_PASSWORD=... tsx scripts/qa/composition-trial-batch.ts
 */
import { promises as fs } from "node:fs";
import * as fsSync from "node:fs";
import * as path from "node:path";

const BASE = process.env.LIVE_BASE_URL ?? "http://localhost:5000";
const LABEL = process.env.LABEL;
if (!LABEL) throw new Error("LABEL is required ('off' or 'on')");
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("ADMIN_EMAIL + ADMIN_PASSWORD required");

const OUT_DIR = `.local/qa/composition-trial-2267/${LABEL}`;
fsSync.mkdirSync(OUT_DIR, { recursive: true });
const STATE_PATH = path.join(OUT_DIR, "state.json");

const POLL_INTERVAL_MS = Number(process.env.QA_POLL_INTERVAL_MS ?? "6000");
const PER_SESSION_DEADLINE_MS = Number(process.env.QA_SESSION_DEADLINE_MS ?? String(20 * 60 * 1000));
const OVERALL_DEADLINE_MS = Number(process.env.QA_OVERALL_DEADLINE_MS ?? String(40 * 60 * 1000));
const SUBMIT_STAGGER_MS = Number(process.env.QA_SUBMIT_STAGGER_MS ?? "2000");
// Bash tool calls are capped at ~120s. Each invocation of this script does a
// bounded chunk of polling work and then exits, saving state to disk so it
// can be re-invoked repeatedly (same pattern as single-prompt-live.ts) until
// every prompt reaches "captured".
const INVOCATION_BUDGET_MS = Number(process.env.QA_INVOCATION_BUDGET_MS ?? "95000");

interface TrialPrompt {
  id: string;
  kind: "control" | "composite";
  note: string;
  input: string;
}

// 4 single-topic controls (one prompt per known route family) — these must
// route/certify/publish IDENTICALLY on vs off. 5 genuinely multi-topic
// composite prompts, each targeting a specific composition guard.
const PROMPTS: TrialPrompt[] = [
  {
    id: "CTRL-1-diagnostic",
    kind: "control",
    note: "single-topic control: diagnostic_software_architecture",
    input:
      "We're a 12-person SaaS team running a single Rails monolith on Heroku. P95 latency on our dashboard endpoint has crept from 400ms to 2.3s over six months. Should we extract a read-side service before our Series A in three months, or invest in profiling and indexing first?",
  },
  {
    id: "CTRL-2-research",
    kind: "control",
    note: "single-topic control: research_analysis_evidence",
    input:
      'Explain the strongest arguments for and against the idea that current large language models meaningfully "understand" language. Clearly distinguish between what is well-supported, debated, and speculative.',
  },
  {
    id: "CTRL-3-personal-advisory",
    kind: "control",
    note: "single-topic control: personal_advisory_reflection",
    input:
      "My adult sister keeps asking to borrow money — fourth time in eighteen months, $3k now to cover rent. Last two loans were never repaid. She's going through a hard stretch but I'm starting to resent it. What do I actually do here, and how should I have the conversation?",
  },
  {
    id: "CTRL-4-trivial",
    kind: "control",
    note: "single-topic control: trivial fact / bypass path",
    input: "What is the capital of France?",
  },
  {
    id: "COMP-1-ethics-decision-research",
    kind: "composite",
    note: "decision_ethics_tradeoff + research_analysis_evidence, both deep-ish",
    input:
      "I'm deciding whether to blow the whistle on my employer's environmental violations. What does the research say about outcomes for whistleblowers, and is it ethical for me to prioritize my own career security over reporting the harm?",
  },
  {
    id: "COMP-2-nondeep-primary-deep-secondary",
    kind: "composite",
    note: "non-deep primary (research) + deep secondary (ethics) — must exercise compositeDeepContentBlocksCertification",
    input:
      "What does current research say about the effect of remote work on team productivity, and is it ethical for companies to mandate return-to-office policies against employee preference?",
  },
  {
    id: "COMP-3-realtime-plus-advisory",
    kind: "composite",
    note: "realtime/factual + personal_advisory — must exercise compositeSessionBlocksGroundedPromotion (must stay certified, never grounded_certified)",
    input:
      "What's the latest news on the Fed's interest rate decision this week, and should I personally refinance my mortgage now or wait?",
  },
  {
    id: "COMP-4-ethics-decision-tension",
    kind: "composite",
    note: "decision vs ethics direct tension — exercises silent-omission / tension disclosure",
    input:
      "My company wants me to ship a feature that increases short-term profits but has a plausible negative environmental impact that isn't yet regulated. Should we ship it, and is it ethical to do so before regulation catches up?",
  },
  {
    id: "COMP-5-symbolic-diagnostic",
    kind: "composite",
    note: "symbolic_creative_platform + diagnostic_software_architecture",
    input:
      "Our onboarding tutorial feels emotionally flat and our engagement metrics dropped right after we refactored the codebase for the redesign. What's the artistic/emotional issue with the flow, and could technical debt from the refactor be contributing to the bugs users are hitting?",
  },
];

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
  get(n: string) { return this.store.get(n); }
  toHeader() { return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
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
    "user-agent": "QA-CompositionTrial/1.0",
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
  if (["completed", "completed_with_errors", "failed", "withheld", "hardlocked", "blocked", "stopped", "hardlocked_reviewable", "knowledge_gap", "cancelled"].includes(s)) return true;
  const d = String(b.deliveryState ?? "").toLowerCase();
  if (["completed", "failed", "withheld", "hardlocked", "blocked", "delivered", "delivered_advisory"].includes(d)) return true;
  if (b.isDelivered === true && b.deliveredAt) return true;
  if (b.serverCompletedAt) return true;
  return false;
}

interface PromptRunState {
  id: string;
  kind: string;
  note: string;
  input: string;
  state: "init" | "submitting" | "polling" | "terminal" | "deadline_exceeded" | "captured" | "submit_failed";
  sessionId: number | null;
  submittedAt: string | null;
  deadlineAt: string | null;
  lastPoll: any | null;
  finalCapture: any | null;
}

interface BatchState {
  label: string;
  base: string;
  startedAt: string;
  overallDeadlineAt: string;
  prompts: PromptRunState[];
}

async function loadState(): Promise<BatchState | null> {
  try { return JSON.parse(await fs.readFile(STATE_PATH, "utf8")); } catch { return null; }
}
async function saveState(s: BatchState) { await fs.writeFile(STATE_PATH, JSON.stringify(s, null, 2)); }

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

(async () => {
  let state = await loadState();
  if (!state) {
    state = {
      label: LABEL!,
      base: BASE,
      startedAt: new Date().toISOString(),
      overallDeadlineAt: new Date(Date.now() + OVERALL_DEADLINE_MS).toISOString(),
      prompts: PROMPTS.map((p) => ({
        id: p.id, kind: p.kind, note: p.note, input: p.input,
        state: "init", sessionId: null, submittedAt: null, deadlineAt: null,
        lastPoll: null, finalCapture: null,
      })),
    };
    await saveState(state);
  }

  const jar = await loginAdmin();
  console.log(`[trial-batch:${LABEL}] logged in, ${state.prompts.length} prompts`);

  // Submit phase — stagger submissions to avoid a thundering-herd on phase 1.
  for (const p of state.prompts) {
    if (p.state !== "init") continue;
    p.state = "submitting";
    await saveState(state);
    console.log(`[trial-batch:${LABEL}] submitting ${p.id}`);
    const sub = await http<any>(jar, "POST", "/api/public/run", { input: p.input, provider: "openai" });
    if (![200, 201, 202].includes(sub.status)) {
      p.state = "submit_failed";
      p.finalCapture = { submit: { status: sub.status, json: sub.json } };
      await saveState(state);
      console.error(`[trial-batch:${LABEL}] ${p.id} submit failed: ${sub.status}`);
      continue;
    }
    const j: any = sub.json;
    p.sessionId = Number(j.sessionId ?? j.session_id ?? j.id);
    p.submittedAt = new Date().toISOString();
    p.deadlineAt = new Date(Date.now() + PER_SESSION_DEADLINE_MS).toISOString();
    p.state = "polling";
    await saveState(state);
    console.log(`[trial-batch:${LABEL}] ${p.id} -> sid=${p.sessionId}`);
    await new Promise((r) => setTimeout(r, SUBMIT_STAGGER_MS));
  }

  // Bounded poll loop across all pending sessions — respects
  // INVOCATION_BUDGET_MS so this process exits well within the caller's
  // per-call timeout. Re-invoke the script to continue polling; state is
  // persisted to disk after every round so nothing is lost between runs.
  const overallDeadline = new Date(state.overallDeadlineAt).getTime();
  const invocationDeadline = Date.now() + INVOCATION_BUDGET_MS;
  while (Date.now() < overallDeadline && Date.now() < invocationDeadline) {
    const pending = state.prompts.filter((p) => p.state === "polling");
    if (pending.length === 0) break;
    for (const p of pending) {
      const r = await http<any>(jar, "GET", `/api/public/sessions/${p.sessionId}/auto-run-status`);
      const body = r.json && typeof r.json === "object" ? (r.json as any) : null;
      p.lastPoll = { ts: new Date().toISOString(), status: r.status, body };
      if (isTerminal(body)) {
        p.state = "terminal";
        console.log(`[trial-batch:${LABEL}] ${p.id} (sid=${p.sessionId}) terminal: status=${body?.status} ds=${body?.deliveryState}`);
      } else if (p.deadlineAt && Date.now() > new Date(p.deadlineAt).getTime()) {
        p.state = "deadline_exceeded";
        console.log(`[trial-batch:${LABEL}] ${p.id} (sid=${p.sessionId}) DEADLINE EXCEEDED at status=${body?.status}`);
      } else {
        console.log(`  poll ${p.id} status=${body?.status ?? "-"} phase=${body?.currentPhaseIndex ?? "-"} ds=${body?.deliveryState ?? "-"}`);
      }
    }
    await saveState(state);
    if (state.prompts.every((p) => p.state !== "polling")) break;
    if (Date.now() + POLL_INTERVAL_MS >= invocationDeadline) break;
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  if (state.prompts.some((p) => p.state === "polling")) {
    console.log(`[trial-batch:${LABEL}] invocation budget exhausted with sessions still polling — re-invoke to continue`);
  }

  // Capture phase.
  for (const p of state.prompts) {
    if ((p.state === "terminal" || p.state === "deadline_exceeded") && p.sessionId) {
      console.log(`[trial-batch:${LABEL}] capturing ${p.id} (sid=${p.sessionId})`);
      p.finalCapture = await captureAll(jar, p.sessionId);
      p.state = "captured";
      await saveState(state);
    }
  }

  const summary = state.prompts.map((p) => ({
    id: p.id, kind: p.kind, sessionId: p.sessionId, state: p.state,
    status: p.lastPoll?.body?.status, deliveryState: p.lastPoll?.body?.deliveryState,
  }));
  console.log(`[trial-batch:${LABEL}] DONE`);
  console.table(summary);
})().catch((e) => { console.error("FATAL:", e?.stack ?? e); process.exit(1); });
