#!/usr/bin/env tsx
/**
 * Task #1572 — Poll and capture outputs for sessions 19502–19516
 * Usage: ADMIN_EMAIL=... ADMIN_PASSWORD=... npx tsx scripts/qa/poll-task1572.ts
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";

const BASE = process.env.BASE_URL ?? "http://localhost:5000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const OUT_DIR = process.env.QA_OUT_DIR ?? ".local/qa/task1572/run1";
const POLL_TIMEOUT_MS = Number(process.env.POLL_TIMEOUT ?? 720) * 1000;

const SESSION_IDS = [19502,19503,19504,19505,19506,19507,19508,19509,19510,19511,19512,19513,19514,19515,19516];
const PROMPTS = [
  { n:1, group:"Business decision-maker", body:"We are deciding whether to expand into a new market this year or consolidate our existing position. What are the strongest arguments on each side and how should we weigh them?" },
  { n:2, group:"Business decision-maker", body:"A key employee has threatened to leave unless we promote them. We are not sure they are ready. How do we make this decision without damaging the team or losing them?" },
  { n:3, group:"Business decision-maker", body:"We have two vendors offering similar services at different price points. The cheaper one has a slightly worse track record. How do we evaluate the real risk of going with them?" },
  { n:4, group:"Business decision-maker", body:"Our board is pushing for faster growth but our operations team says the infrastructure is not ready. How do we resolve this tension responsibly?" },
  { n:5, group:"Business decision-maker", body:"We need to cut costs but do not want to harm the parts of the business that are actually working. What framework should we use to decide where to cut?" },
  { n:6, group:"Consultant / analyst", body:"A client believes their declining sales are due to pricing, but the data suggests it might be a product-market fit issue. How do I present this finding without losing their trust?" },
  { n:7, group:"Consultant / analyst", body:"I have been asked to evaluate whether a company's strategy is sound, but the CEO clearly has emotional investment in it. How do I give an honest assessment without derailing the engagement?" },
  { n:8, group:"Consultant / analyst", body:"Two datasets I am working with are telling contradictory stories about customer behaviour. How do I determine which one to trust, or whether to trust either?" },
  { n:9, group:"Consultant / analyst", body:"I need to make a recommendation with incomplete data and a tight deadline. What is the most defensible way to do this?" },
  { n:10, group:"Consultant / analyst", body:"A client keeps changing the scope of a project mid-engagement. How do I handle this professionally without letting it undermine the quality of the work?" },
  { n:11, group:"Evaluating AI tools", body:"I want to know if AI-generated analysis is actually trustworthy or if I should just use it as a starting point and redo the work myself." },
  { n:12, group:"Evaluating AI tools", body:"How would I know if an AI system was giving me a confident-sounding answer that was actually wrong?" },
  { n:13, group:"Evaluating AI tools", body:"I am considering using AI for strategic decisions in my business. What are the real risks I should be aware of before I do?" },
  { n:14, group:"Evaluating AI tools", body:"What makes one AI analysis tool meaningfully better than another, and how would I test that in practice?" },
  { n:15, group:"Evaluating AI tools", body:"I asked two different AI systems the same question and got very different answers. How do I decide which one to trust, or whether to trust either?" },
];

class CookieJar {
  private store = new Map<string, string>();
  ingest(sc: string[]): void {
    for (const c of sc) {
      const [pair] = c.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const n = pair.slice(0, eq).trim();
      const v = pair.slice(eq + 1).trim();
      if (!n) continue;
      if (v === "" || /;\s*Max-Age=0\b/i.test(c)) { this.store.delete(n); continue; }
      this.store.set(n, v);
    }
  }
  get(n: string) { return this.store.get(n); }
  toHeader() { return [...this.store.entries()].map(([k,v]) => `${k}=${v}`).join("; "); }
}

function readSetCookies(h: Headers): string[] {
  const raw = (h as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const s = h.get("set-cookie");
  return s ? [s] : [];
}

async function req(jar: CookieJar, method: string, url: string, body?: unknown) {
  const headers: Record<string,string> = { "user-agent":"QA-Poll1572/1.0", origin:BASE, referer:`${BASE}/` };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 60_000);
  try {
    const res = await fetch(`${BASE}${url}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctrl.signal });
    jar.ingest(readSetCookies(res.headers));
    const text = await res.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text };
  } finally { clearTimeout(t); }
}

function sleep(ms: number) { return new Promise<void>(r => setTimeout(r, ms)); }

async function loginAdmin(): Promise<CookieJar> {
  const jar = new CookieJar();
  await req(jar, "GET", "/api/health").catch(() => {});
  if (!jar.get("resonance_csrf")) await req(jar, "GET", "/").catch(() => {});
  const resp = await req(jar, "POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  if (resp.status !== 200) throw new Error(`Login failed: ${resp.status}`);
  console.log(`[admin] logged in as ${resp.json?.email ?? ADMIN_EMAIL}`);
  return jar;
}

const TERMINAL = new Set(["completed","failed","knowledge_gap","completed_with_errors","hardlocked","hardlocked_reviewable","cancelled","withheld"]);

async function pollOne(jar: CookieJar, sid: number, label: string): Promise<{status:string;terminal:boolean}> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let n = 0;
  while (Date.now() < deadline) {
    await sleep(12_000);
    n++;
    try {
      const r = await req(jar, "GET", `/api/admin/sessions/${sid}`);
      const sess: any = r.status === 200 ? (r.json?.session ?? r.json) : null;
      if (!sess) { if (n%5===0) console.log(`  [P${label}] #${n}: not found`); continue; }
      const s: string = sess.status ?? "";
      const comp: number = sess.completedCount ?? 0;
      const tot: number = sess.routePhaseCount ?? 0;
      if (n%3===0 || TERMINAL.has(s)) console.log(`  [P${label}] #${n}: ${s} (${comp}/${tot})`);
      if (TERMINAL.has(s)) return { status: s, terminal: true };
    } catch(e:any) { if(n%5===0) console.log(`  [P${label}] poll err: ${e?.message}`); }
  }
  return { status: "harness_timeout", terminal: false };
}

async function captureContent(jar: CookieJar, sid: number): Promise<any> {
  try {
    const r = await req(jar, "GET", `/api/admin/sessions/${sid}/content`);
    if (r.status !== 200) return { error: `HTTP ${r.status}` };
    return r.json;
  } catch(e:any) { return { error: e?.message }; }
}

async function captureAdaptive(jar: CookieJar, sid: number): Promise<any> {
  try {
    const r = await req(jar, "GET", `/api/admin/sessions/${sid}/adaptive-intelligence`);
    if (r.status !== 200) return { error: `HTTP ${r.status}` };
    return r.json;
  } catch(e:any) { return { error: e?.message }; }
}

async function capturePublicView(sid: number): Promise<any> {
  const jar = new CookieJar();
  try {
    const r = await req(jar, "GET", `/api/public/session/${sid}/view`);
    if (r.status !== 200) return { error: `HTTP ${r.status}` };
    return r.json;
  } catch(e:any) { return { error: e?.message }; }
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  console.log(`\n[Poll Task1572] Polling ${SESSION_IDS.length} sessions...`);
  console.log(`[Poll Task1572] Sessions: ${SESSION_IDS.join(", ")}\n`);

  const adminJar = await loginAdmin();

  const results: any[] = [];

  for (let i = 0; i < SESSION_IDS.length; i++) {
    const sid = SESSION_IDS[i];
    const p = PROMPTS[i];
    console.log(`\n[P${p.n}] sid=${sid} | ${p.group}`);
    console.log(`  "${p.body.slice(0,80)}..."`);

    // First quick check
    const quickResp = await req(adminJar, "GET", `/api/admin/sessions/${sid}`);
    const quickSess: any = quickResp.status === 200 ? (quickResp.json?.session ?? quickResp.json) : null;
    const quickStatus: string = quickSess?.status ?? "";
    console.log(`  Quick check: ${quickStatus}`);

    let finalStatus = quickStatus;
    let terminal = TERMINAL.has(quickStatus);

    if (!terminal) {
      const pollResult = await pollOne(adminJar, sid, String(p.n));
      finalStatus = pollResult.status;
      terminal = pollResult.terminal;
    }

    // Capture content
    const content = await captureContent(adminJar, sid);
    const adaptive = await captureAdaptive(adminJar, sid);
    const publicView = await capturePublicView(sid);

    const sess = content?.session ?? {};
    const synthesizedOutput = content?.synthesizedOutput ?? content?.finalOutput ?? null;
    const standardOutput = content?.standardOutput ?? content?.baselineOutput ?? null;
    const publicationState = sess?.publicationState ?? content?.publicationState ?? null;
    const finalAnswer = adaptive?.terminalOutcome?.finalAnswer ?? adaptive?.finalAnswer ?? null;
    const publicAnswer = publicView?.publicResponse?.answer ?? publicView?.answer ?? null;

    const rec = {
      n: p.n,
      group: p.group,
      body: p.body,
      sessionId: sid,
      finalStatus,
      terminal,
      publicationState,
      synthesizedOutput,
      standardOutput,
      finalAnswer,
      publicAnswer,
      hardlockReason: sess?.hardlockReason ?? null,
      withholdReason: sess?.withholdReason ?? null,
      certPresent: !!(content?.certificate || content?.runId || sess?.runId),
      runId: content?.runId ?? sess?.runId ?? null,
      synthLen: synthesizedOutput?.length ?? 0,
      stdLen: standardOutput?.length ?? 0,
      publicAnswerLen: publicAnswer?.length ?? 0,
    };

    console.log(`  → ${finalStatus} | ps=${publicationState ?? "-"} | synth=${rec.synthLen}c | std=${rec.stdLen}c | pub=${rec.publicAnswerLen}c`);

    results.push(rec);
    await fs.writeFile(path.join(OUT_DIR, `p${String(p.n).padStart(2,"0")}.json`), JSON.stringify({ ...rec, rawContent: content, rawAdaptive: adaptive, rawPublicView: publicView }, null, 2));
    await fs.writeFile(path.join(OUT_DIR, "results.json"), JSON.stringify(results, null, 2));
  }

  // Summary
  console.log("\n=== FINAL SUMMARY ===");
  for (const r of results) {
    const icon = r.synthLen > 100 || r.publicAnswerLen > 100 ? "✓" : "✗";
    console.log(`  ${icon} P${r.n}: ${r.finalStatus} | ps=${r.publicationState ?? "-"} | synth=${r.synthLen}c | pub=${r.publicAnswerLen}c`);
  }

  const scoreable = results.filter(r => r.synthesizedOutput || r.publicAnswer || r.standardOutput);
  console.log(`\n  Scoreable: ${scoreable.length}/${results.length}`);
  console.log(`[Poll Task1572] Done. Results in ${OUT_DIR}`);
}

main().catch(e => { console.error("FATAL:", e); process.exit(1); });
