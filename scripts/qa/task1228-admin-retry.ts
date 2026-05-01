#!/usr/bin/env tsx
/**
 * Task #1228 — admin-authenticated retry helper.
 *
 * Steps (idempotent, state machine in orchestrator JSON `adminRetry` field):
 *   - --recapture-only IDX,IDX,...   refetch admin readback for already
 *     submitted sessions whose harness pass timed out.
 *   - --resubmit IDX,IDX,...         submit a fresh admin run for that
 *     prompt (admin sessions bypass the public IP-ban gate per
 *     server/routes.ts:12898). One invocation does at most one of:
 *       1. login + submit if no sessionId yet, OR
 *       2. one short poll cycle (≤90s) and persist progress, OR
 *       3. final capture once status is terminal.
 *     Re-run repeatedly under a foreground bash timeout until the
 *     orchestrator marks `state: "captured"`.
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { GROUNDED_PROMPTS } from "../../shared/qa/grounded-prompts";

const BASE = process.env.LIVE_BASE_URL ?? "https://urbanwolfprotocol.com";
const OUT_DIR = process.env.QA_OUT_DIR!;
if (!OUT_DIR) throw new Error("QA_OUT_DIR is required");
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("ADMIN_EMAIL + ADMIN_PASSWORD required");

const STATE_PATH = path.join(OUT_DIR, "_orchestrator.json");
const POLL_BUDGET_MS = Number(process.env.QA_POLL_BUDGET_MS ?? "85000");
const POLL_INTERVAL_MS = Number(process.env.QA_POLL_INTERVAL_MS ?? "5000");

type Args = { resubmit: number[]; recaptureOnly: number[] };
function parseArgs(): Args {
  const out: Args = { resubmit: [], recaptureOnly: [] };
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a === "--resubmit") out.resubmit = (process.argv[++i] || "").split(",").filter(Boolean).map(Number);
    else if (a === "--recapture-only") out.recaptureOnly = (process.argv[++i] || "").split(",").filter(Boolean).map(Number);
  }
  return out;
}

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
  load(obj: Record<string, string> | undefined) { if (!obj) return; for (const [k, v] of Object.entries(obj)) this.store.set(k, v); }
  get(name: string) { return this.store.get(name); }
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
    "user-agent": "QA-Task1228-AdminRetry/1.0",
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
  if (r.status !== 200) throw new Error(`admin login failed: ${r.status}`);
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

function deriveSummary(viewerJson: any) {
  const out: any = {};
  if (!viewerJson || typeof viewerJson !== "object") return out;
  out.publicationState = viewerJson.publicationState ?? null;
  out.publicationReasonCode = viewerJson.publicationReasonCode ?? null;
  out.finalPublicAnswerSource = viewerJson.finalPublicAnswerSource ?? null;
  out.outputStatus = viewerJson.outputStatus ?? null;
  out.deliveryState = viewerJson.deliveryState ?? null;
  out.publicOutcome = viewerJson.publicOutcome ?? null;
  const pr = viewerJson.publicResponse;
  if (pr && typeof pr === "object") {
    out.confidencePosture = pr.confidencePosture ?? null;
    out.answerLen = typeof pr.answer === "string" ? pr.answer.length : 0;
    if (pr.truthIntegrity) {
      out.chosenSource = pr.truthIntegrity.chosenSource ?? null;
      out.confidenceTier = pr.truthIntegrity.confidenceTier ?? null;
      out.withheld = pr.truthIntegrity.withheld ?? null;
    }
  }
  out.protocolOutputLen = typeof viewerJson.protocolOutput === "string" ? viewerJson.protocolOutput.length : 0;
  out.standardOutputLen = typeof viewerJson.standardOutput === "string" ? viewerJson.standardOutput.length : 0;
  return out;
}

async function captureSession(adminJar: CookieJar, sessionId: number) {
  const viewer = await http(adminJar, "GET", `/api/public/session/${sessionId}/view`);
  const adminContent = await http(adminJar, "GET", `/api/admin/sessions/${sessionId}/content`);
  const adminAdaptive = await http(adminJar, "GET", `/api/admin/sessions/${sessionId}/adaptive-intelligence`);
  return {
    viewer: { status: viewer.status, json: viewer.json, headers: {} as Record<string, string> },
    adminContent: { status: adminContent.status, json: adminContent.json },
    adminAdaptive: { status: adminAdaptive.status, json: adminAdaptive.json },
    derived: deriveSummary(viewer.json),
  };
}

async function loadState(): Promise<any> {
  const txt = await fs.readFile(STATE_PATH, "utf8");
  return JSON.parse(txt);
}
async function saveState(s: any): Promise<void> {
  await fs.writeFile(STATE_PATH, JSON.stringify(s, null, 2));
}

async function pollOnce(adminJar: CookieJar, sid: number, rec: any, state: any): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < POLL_BUDGET_MS) {
    const r = await http<any>(adminJar, "GET", `/api/public/sessions/${sid}/auto-run-status`);
    const body = r.json && typeof r.json === "object" ? r.json : null;
    rec.pollHistory.push({
      ts: new Date().toISOString(),
      status: r.status,
      phase: (body as any)?.currentPhaseIndex,
      ds: (body as any)?.deliveryState,
      cc: (body as any)?.completedCount,
      sca: (body as any)?.serverCompletedAt,
      ua: (body as any)?.updatedAt,
    });
    await saveState(state);
    if (isTerminal(body)) return true;
    await new Promise(res => setTimeout(res, POLL_INTERVAL_MS));
  }
  return false;
}

(async () => {
  const args = parseArgs();
  const state = await loadState();
  const adminJar = await loginAdmin();

  for (const idx of args.recaptureOnly) {
    const rec = state.primaries.find((r: any) => r.idx === idx);
    if (!rec || !rec.sessionId) { console.log(`[recapture] idx=${idx} skipped`); continue; }
    console.log(`[recapture] idx=${idx} sid=${rec.sessionId}`);
    const cap = await captureSession(adminJar, rec.sessionId);
    Object.assign(rec, { viewer: cap.viewer, adminContent: cap.adminContent, adminAdaptive: cap.adminAdaptive, derived: cap.derived });
    rec.state = "captured";
    rec.finalStatus = rec.finalStatus ?? "recaptured_via_admin";
    rec.completedAt = new Date().toISOString();
    rec.infraRetries.push({ ts: rec.completedAt, reason: "task1228_recapture_only" });
    await saveState(state);
    console.log(`  -> ps=${cap.derived.publicationState ?? "-"} reason=${cap.derived.publicationReasonCode ?? "-"} src=${cap.derived.chosenSource ?? "-"}`);
  }

  for (const idx of args.resubmit) {
    const rec = state.primaries.find((r: any) => r.idx === idx);
    if (!rec) { console.log(`[resubmit] idx=${idx} not found`); continue; }
    if (rec.state === "captured") { console.log(`[resubmit] idx=${idx} already captured, skip`); continue; }
    const prompt = GROUNDED_PROMPTS.find(p => p.idx === idx);
    if (!prompt) { console.log(`[resubmit] idx=${idx} prompt not found`); continue; }

    const adminTag = rec.infraRetries?.find((r: any) => r.reason === "task1228_admin_resubmit_after_public_ratelimit");
    const usingAdminRun = !!adminTag;
    const sid = usingAdminRun ? rec.sessionId : null;

    if (!sid) {
      console.log(`[resubmit] idx=${idx} submitting admin run`);
      rec.startedAt = new Date().toISOString();
      rec.infraRetries = rec.infraRetries ?? [];
      rec.infraRetries.push({ ts: rec.startedAt, reason: "task1228_admin_resubmit_after_public_ratelimit" });
      const sub = await http<any>(adminJar, "POST", "/api/public/run", { input: prompt.body, provider: "openai" });
      if (![200, 201, 202].includes(sub.status)) {
        rec.run = { status: sub.status, json: sub.json };
        rec.finalStatus = `admin_submit_${sub.status}`;
        rec.state = "error";
        rec.completedAt = new Date().toISOString();
        await saveState(state);
        console.log(`  -> submit failed status=${sub.status}`);
        continue;
      }
      const j: any = sub.json;
      const newSid = Number(j.sessionId ?? j.session_id ?? j.id);
      rec.run = { status: sub.status, json: sub.json };
      rec.sessionId = newSid;
      rec.cookies = adminJar.serialize();
      rec.pollHistory = [];
      rec.pollDeadlineAt = new Date(Date.now() + 25 * 60 * 1000).toISOString();
      rec.state = "polling";
      await saveState(state);
      console.log(`  -> submitted sid=${newSid}`);
      const terminal = await pollOnce(adminJar, newSid, rec, state);
      await saveState(state);
      if (!terminal) { console.log(`  -> still in progress after ${POLL_BUDGET_MS}ms`); continue; }
      const cap = await captureSession(adminJar, newSid);
      Object.assign(rec, { viewer: cap.viewer, adminContent: cap.adminContent, adminAdaptive: cap.adminAdaptive, derived: cap.derived });
      rec.state = "captured";
      rec.finalStatus = "completed_admin_resubmit";
      rec.completedAt = new Date().toISOString();
      await saveState(state);
      console.log(`  -> captured ps=${cap.derived.publicationState ?? "-"} src=${cap.derived.chosenSource ?? "-"}`);
    } else {
      console.log(`[resubmit] idx=${idx} continuing poll sid=${sid}`);
      const terminal = await pollOnce(adminJar, sid, rec, state);
      await saveState(state);
      if (!terminal) {
        const deadline = rec.pollDeadlineAt ? new Date(rec.pollDeadlineAt).getTime() : 0;
        if (Date.now() > deadline) {
          rec.state = "captured";
          rec.finalStatus = "harness_timeout";
          rec.completedAt = new Date().toISOString();
          const cap = await captureSession(adminJar, sid);
          Object.assign(rec, { viewer: cap.viewer, adminContent: cap.adminContent, adminAdaptive: cap.adminAdaptive, derived: cap.derived });
          await saveState(state);
          console.log(`  -> deadline reached, captured ps=${cap.derived.publicationState ?? "-"}`);
        } else {
          console.log(`  -> still in progress`);
        }
        continue;
      }
      const cap = await captureSession(adminJar, sid);
      Object.assign(rec, { viewer: cap.viewer, adminContent: cap.adminContent, adminAdaptive: cap.adminAdaptive, derived: cap.derived });
      rec.state = "captured";
      rec.finalStatus = "completed_admin_resubmit";
      rec.completedAt = new Date().toISOString();
      await saveState(state);
      console.log(`  -> captured ps=${cap.derived.publicationState ?? "-"} src=${cap.derived.chosenSource ?? "-"}`);
    }
  }
})().catch(e => { console.error("ADMIN-RETRY FATAL:", e); process.exit(1); });
