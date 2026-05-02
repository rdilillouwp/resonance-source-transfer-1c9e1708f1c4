/**
 * Task #1243 — local reproduction of grief-painting personal-advisory withhold.
 *
 * Submits the canonical prompt against http://localhost:5000 with the BETA35
 * invite code, polls until terminal, then dumps DB row + audit logs to disk.
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { db } from "../../server/db";
import { sessions, auditLogs } from "@shared/schema";
import { eq, asc } from "drizzle-orm";

const BASE = process.env.LIVE_BASE_URL ?? "http://localhost:5000";
const INVITE = process.env.BENCH_INVITE_CODE ?? "BETA35";
const OUT_DIR = process.env.QA_OUT_DIR ?? ".local/qa/task1243-repro";
const PROMPT_FILE = process.env.PROMPT_FILE ?? path.join(OUT_DIR, "prompt.txt");

class CookieJar {
  private store = new Map<string, string>();
  ingest(setCookies: string[]) {
    for (const sc of setCookies) {
      const [pair] = sc.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      this.store.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }
  toHeader() { return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
  get(n: string) { return this.store.get(n); }
}

function readSetCookies(h: Headers): string[] {
  const raw = (h as any).getSetCookie?.();
  if (Array.isArray(raw)) return raw;
  const single = h.get("set-cookie");
  return single ? [single] : [];
}

async function http(jar: CookieJar, method: string, url: string, body?: unknown, timeoutMs = 30_000) {
  const headers: Record<string, string> = { "user-agent": "QA-Task1243-Repro/1.0" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${url}`, {
      method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctrl.signal,
    });
    jar.ingest(readSetCookies(res.headers));
    const text = await res.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch { /* keep text */ }
    return { status: res.status, json };
  } finally { clearTimeout(t); }
}

function isTerminal(b: any): boolean {
  if (!b || typeof b !== "object") return false;
  const s = String(b.status ?? "").toLowerCase();
  if (["completed", "failed", "withheld", "hardlocked", "blocked", "stopped", "hardlocked_reviewable", "knowledge_gap", "cancelled"].includes(s)) return true;
  const d = String(b.deliveryState ?? "").toLowerCase();
  if (["completed", "failed", "withheld", "hardlocked", "blocked", "delivered", "delivered_advisory", "failed_structural"].includes(d)) return true;
  if (b.serverCompletedAt) return true;
  return false;
}

(async () => {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const promptBody = (await fs.readFile(PROMPT_FILE, "utf8")).trim();
  if (!promptBody) throw new Error("empty prompt");
  console.log(`[repro] prompt len=${promptBody.length}, BASE=${BASE}`);

  const jar = new CookieJar();
  await http(jar, "GET", "/api/health");
  if (!jar.get("resonance_csrf")) await http(jar, "GET", "/");
  console.log(`[repro] csrf=${jar.get("resonance_csrf")?.slice(0, 12) ?? "MISSING"}`);
  const redeem = await http(jar, "POST", "/api/public/invite/redeem", { code: INVITE, termsAccepted: true });
  console.log(`[repro] invite redeem status=${redeem.status} body=${JSON.stringify(redeem.json).slice(0, 200)}`);
  if (![200, 201].includes(redeem.status)) {
    await fs.writeFile(path.join(OUT_DIR, "redeem-error.json"), JSON.stringify(redeem, null, 2));
    process.exit(1);
  }

  const sub = await http(jar, "POST", "/api/public/run", { input: promptBody, provider: "openai" });
  console.log(`[repro] submit status=${sub.status} body=${JSON.stringify(sub.json).slice(0, 300)}`);
  await fs.writeFile(path.join(OUT_DIR, "submit.json"), JSON.stringify({ status: sub.status, json: sub.json }, null, 2));
  if (![200, 201, 202].includes(sub.status)) {
    process.exit(1);
  }
  const sid = Number((sub.json as any).sessionId ?? (sub.json as any).id);
  if (!Number.isFinite(sid) || sid <= 0) {
    console.error("[repro] no sid in submit response");
    process.exit(1);
  }
  console.log(`[repro] sid=${sid}`);

  const start = Date.now();
  const HARD_DEADLINE = 12 * 60 * 1000;
  let lastBody: any = null;
  while (Date.now() - start < HARD_DEADLINE) {
    await new Promise(r => setTimeout(r, 5000));
    const r = await http(jar, "GET", `/api/public/sessions/${sid}/auto-run-status`);
    lastBody = r.json;
    const b: any = r.json && typeof r.json === "object" ? r.json : null;
    console.log(`  status=${b?.status ?? "-"} ds=${b?.deliveryState ?? "-"} phase=${b?.currentPhaseIndex ?? "-"}/${b?.totalPhases ?? "-"}`);
    if (isTerminal(b)) break;
  }

  const [row] = await db.select().from(sessions).where(eq(sessions.id, sid));
  const logs = await db.select().from(auditLogs).where(eq(auditLogs.sessionId, sid)).orderBy(asc(auditLogs.id));

  const ai: any = row?.adaptiveIntelligence ?? {};
  const summary = {
    sid,
    status: row?.status,
    finalStatus: row?.finalStatus,
    outputStatus: row?.outputStatus,
    publicationState: row?.publicationState,
    publicationReasonCode: row?.publicationReasonCode,
    routeProfile: row?.routeProfile,
    lockedRouteFamily: ai.lockedRouteFamily,
    isDecisionSession: ai.isDecisionSession,
    deliveryState: ai.deliveryState,
    deliveryGateFailureReason: ai.deliveryGateFailureReason,
    synthesisFailureClass: ai.synthesisFailureClass,
    synthesisFailureDetail: ai.synthesisFailureDetail,
    synthLen: row?.synthesizedOutput?.length ?? 0,
    stdLen: row?.standardOutput?.length ?? 0,
    publicDecisionOutputLen: typeof ai.publicDecisionOutput === "string" ? ai.publicDecisionOutput.length : 0,
    finalPublicAnswerSource: ai.finalPublicAnswerSource,
    finalPublicAnswer: typeof ai.finalPublicAnswer === "string" ? ai.finalPublicAnswer.slice(0, 200) : null,
    synthHead: row?.synthesizedOutput?.slice(0, 400) ?? null,
    synthTail: row?.synthesizedOutput && row.synthesizedOutput.length > 800 ? row.synthesizedOutput.slice(-400) : null,
    stdHead: row?.standardOutput?.slice(0, 400) ?? null,
    auditLogCount: logs.length,
    auditLogActions: logs.map(l => ({ id: l.id, action: l.action, ts: l.createdAt?.toISOString?.() ?? null })),
  };
  await fs.writeFile(path.join(OUT_DIR, "summary.json"), JSON.stringify(summary, null, 2));
  await fs.writeFile(path.join(OUT_DIR, "row.json"), JSON.stringify(row, null, 2));
  await fs.writeFile(path.join(OUT_DIR, "audit-logs.json"), JSON.stringify(logs, null, 2));
  await fs.writeFile(path.join(OUT_DIR, "last-poll.json"), JSON.stringify(lastBody, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  console.log(`[repro] artifacts written to ${OUT_DIR}`);
  process.exit(0);
})().catch(e => { console.error("FATAL", e?.stack ?? e); process.exit(1); });
