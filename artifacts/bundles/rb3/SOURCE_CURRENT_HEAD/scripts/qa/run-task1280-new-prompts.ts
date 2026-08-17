#!/usr/bin/env tsx
/**
 * Task #1280 — Run the 5 new real-world value prompts (P11–P15) through
 * production and capture full outputs for quality evaluation.
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";

const BASE = "https://urbanwolfprotocol.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
const BYPASS = process.env.VALIDATION_BYPASS_TOKEN!;
const OUT_DIR = process.env.QA_OUT_DIR ?? ".local/qa/task1280-new-prompts";

const NEW_PROMPTS = [
  {
    idx: 11,
    body: "I feel completely stuck in my life and don't know what direction to take next. How can I realistically figure out what to do without overthinking it?",
  },
  {
    idx: 12,
    body: "I'm considering leaving my job, but I can't tell if it's burnout or a real need for change. How do I make that decision responsibly?",
  },
  {
    idx: 13,
    body: "Someone I care about is acting distant, and I don't know whether to confront them or give them space. What's the best way to approach this?",
  },
  {
    idx: 14,
    body: "I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?",
  },
  {
    idx: 15,
    body: "I want to improve my thinking and decision-making, but I don't trust generic advice. What actually works in practice?",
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
  get(name: string): string | undefined { return this.store.get(name); }
  toHeader(): string { return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
}

function readSetCookieList(headers: Headers): string[] {
  const raw = (headers as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function http(jar: CookieJar, method: string, url: string, body?: unknown, isAdmin = false): Promise<{ status: number; json: any; text: string }> {
  const headers: Record<string, string> = {
    "user-agent": "QA-Task1280/1.0",
    "origin": BASE, "referer": `${BASE}/`,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  if (!isAdmin) headers["x-validation-bypass"] = BYPASS;
  const res = await fetch(`${BASE}${url}`, {
    method, headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  jar.ingest(readSetCookieList(res.headers));
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* keep text */ }
  return { status: res.status, json, text };
}

function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }

async function run(): Promise<void> {
  await fs.mkdir(OUT_DIR, { recursive: true });

  // 1. Login admin
  const adminJar = new CookieJar();
  await http(adminJar, "GET", "/api/health", undefined, true).catch(() => {});
  await http(adminJar, "GET", "/", undefined, true);
  const loginResp = await http(adminJar, "POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, true);
  if (loginResp.status !== 200) throw new Error(`Admin login failed: ${loginResp.status}`);
  console.log("[1] Admin login OK");

  // 2. Mint invite
  const inviteCode = `T1280${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const inviteResp = await http(adminJar, "POST", "/api/admin/invites", {
    label: "TASK-1280-QUALITY-EVAL", maxUses: 20, customCode: inviteCode, adaptiveCalibrationEnabled: true,
  }, true);
  if (![200, 201].includes(inviteResp.status)) throw new Error(`Invite mint failed: ${inviteResp.status}`);
  const code = inviteResp.json?.code ?? inviteCode;
  console.log(`[2] Invite minted: ${code}`);

  const results: any[] = [];

  for (const prompt of NEW_PROMPTS) {
    console.log(`\n[P${prompt.idx}] Starting: "${prompt.body.slice(0, 60)}..."`);
    const record: any = { idx: prompt.idx, body: prompt.body, startedAt: new Date().toISOString() };

    try {
      // Fresh user session per prompt
      const userJar = new CookieJar();
      await http(userJar, "GET", "/api/health");
      if (!userJar.get("resonance_csrf")) await http(userJar, "GET", "/");

      // Redeem invite
      const redeemResp = await http(userJar, "POST", "/api/public/invite/redeem", { code, termsAccepted: true });
      record.redeemStatus = redeemResp.status;
      if (redeemResp.status !== 200) {
        record.error = `redeem failed: ${redeemResp.status}`;
        results.push(record);
        continue;
      }

      // Submit run
      const runResp = await http(userJar, "POST", "/api/public/run", { input: prompt.body, provider: "openai" });
      record.runStatus = runResp.status;
      const sid = runResp.json?.sessionId ?? runResp.json?.session_id ?? runResp.json?.id;
      record.sessionId = sid ? Number(sid) : null;
      if (!record.sessionId) {
        record.error = `no sessionId: ${runResp.status} ${JSON.stringify(runResp.json).slice(0, 200)}`;
        results.push(record);
        continue;
      }
      console.log(`  [P${prompt.idx}] Submitted sid=${record.sessionId}, polling...`);

      // Poll for completion (up to 15 minutes)
      const deadline = Date.now() + 15 * 60 * 1000;
      let terminal = false;
      let pollCount = 0;
      while (Date.now() < deadline && !terminal) {
        await sleep(8000);
        pollCount++;
        try {
          const pollResp = await http(userJar, "GET", `/api/public/sessions/${record.sessionId}/auto-run-status`);
          const b = pollResp.json;
          const ds = String(b?.deliveryState ?? "").toLowerCase();
          const st = String(b?.status ?? "").toLowerCase();
          const isTerminal = ["completed", "failed", "withheld", "hardlocked", "blocked", "stopped",
            "completed_with_errors", "knowledge_gap"].includes(st)
            || ["completed", "failed", "withheld", "hardlocked", "blocked"].includes(ds)
            || ds.startsWith("delivered_")
            || (b?.isDelivered === true && b?.deliveredAt)
            || (b?.serverCompletedAt && b?.deliveryState);
          if (pollCount % 5 === 0) {
            console.log(`  [P${prompt.idx}] Poll #${pollCount}: status=${st} ds=${ds}`);
          }
          if (isTerminal) { terminal = true; record.finalStatus = st || ds; }
        } catch (e: any) {
          console.log(`  [P${prompt.idx}] Poll error: ${e?.message}`);
        }
      }

      if (!terminal) record.finalStatus = "harness_timeout";
      console.log(`  [P${prompt.idx}] Terminal: ${record.finalStatus}`);

      // Capture viewer
      try {
        const viewResp = await http(userJar, "GET", `/api/public/session/${record.sessionId}/view`);
        record.viewerStatus = viewResp.status;
        record.publicationState = viewResp.json?.publicationState ?? null;
        record.protocolOutput = viewResp.json?.protocolOutput ?? null;
        record.standardOutput = viewResp.json?.standardOutput ?? null;
        record.answer = viewResp.json?.publicResponse?.answer ?? null;
      } catch (e: any) {
        record.viewerError = e?.message;
      }

      // Admin content readback
      try {
        const acResp = await http(adminJar, "GET", `/api/admin/sessions/${record.sessionId}/content`, undefined, true);
        record.adminContentStatus = acResp.status;
        record.synthesizedOutput = acResp.json?.synthesizedOutput ?? null;
      } catch (e: any) {
        record.adminContentError = e?.message;
      }

    } catch (e: any) {
      record.error = e?.message ?? String(e);
    }

    record.completedAt = new Date().toISOString();
    results.push(record);
    console.log(`  [P${prompt.idx}] Done. publication=${record.publicationState} outputLen=${
      (record.synthesizedOutput ?? record.protocolOutput ?? record.answer ?? "").length}`);
  }

  await fs.writeFile(path.join(OUT_DIR, "results.json"), JSON.stringify(results, null, 2));
  console.log(`\n[Done] Results saved to ${OUT_DIR}/results.json`);

  // Print summary
  for (const r of results) {
    const output = r.synthesizedOutput ?? r.protocolOutput ?? r.answer ?? "";
    console.log(`\nP${r.idx}: publication=${r.publicationState} status=${r.finalStatus} outputLen=${output.length}`);
    if (output) console.log("  Output preview:", output.slice(0, 200));
  }
}

run().catch(e => { console.error(e); process.exit(1); });
