#!/usr/bin/env tsx
import { promises as fs } from "node:fs";
import path from "node:path";

const BASE = process.env.QA_TARGET ?? "https://urbanwolfprotocol.com";
const BYPASS = process.env.VALIDATION_BYPASS_TOKEN!;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
const OUT_DIR = process.env.QA_OUT_DIR ?? ".local/qa/task1226-live-v2";

if (!BYPASS) { console.error("missing VALIDATION_BYPASS_TOKEN"); process.exit(2); }
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) { console.error("missing ADMIN_EMAIL/ADMIN_PASSWORD"); process.exit(2); }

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
  serialize(): Record<string, string> { return Object.fromEntries(this.store.entries()); }
  static deserialize(o: Record<string, string> | undefined | null): CookieJar {
    const j = new CookieJar();
    if (o) for (const [k, v] of Object.entries(o)) (j as any).store.set(k, v);
    return j;
  }
}

function readSetCookieList(headers: Headers): string[] {
  const raw = (headers as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function http(jar: CookieJar, method: string, url: string, body?: unknown, opts: { isAdmin?: boolean } = {}) {
  const headers: Record<string, string> = {
    "user-agent": "QA-Recapture/1.0", "origin": BASE, "referer": `${BASE}/`,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader(); if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf"); if (csrf) headers["x-csrf-token"] = csrf;
  if (!opts.isAdmin) headers["x-validation-bypass"] = BYPASS;
  const res = await fetch(`${BASE}${url}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  jar.ingest(readSetCookieList(res.headers));
  const text = await res.text();
  let json: any = text; try { json = JSON.parse(text); } catch {}
  const hobj: Record<string, string> = {}; res.headers.forEach((v, k) => { hobj[k] = v; });
  return { status: res.status, json, headers: hobj };
}

async function seedCsrf(jar: CookieJar) {
  await http(jar, "GET", "/api/health");
  if (!jar.get("resonance_csrf")) await http(jar, "GET", "/");
}

async function loginAdmin(): Promise<CookieJar> {
  const jar = new CookieJar();
  await seedCsrf(jar);
  const r = await http(jar, "POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, { isAdmin: true });
  if (r.status !== 200) throw new Error(`admin login failed ${r.status}: ${JSON.stringify(r.json).slice(0,200)}`);
  return jar;
}

async function recaptureRecord(rec: any) {
  const userJar = CookieJar.deserialize(rec.cookies);
  const v = await http(userJar, "GET", `/api/public/session/${rec.sessionId}/view`);
  rec.viewer = { status: v.status, json: v.json, headers: v.headers };
  const adminJar = await loginAdmin();
  const ac = await http(adminJar, "GET", `/api/admin/sessions/${rec.sessionId}/content`, undefined, { isAdmin: true });
  rec.adminContent = { status: ac.status, json: ac.json };
  const aa = await http(adminJar, "GET", `/api/admin/sessions/${rec.sessionId}/adaptive-intelligence`, undefined, { isAdmin: true });
  rec.adminAdaptive = { status: aa.status, json: aa.json };
  const vps = (rec.viewer?.json as any)?.publicationState ?? null;
  if (vps === "withheld") rec.finalStatus = "hardlocked";
  else if (vps === "published") rec.finalStatus = "completed";
  rec.derived = rec.derived ?? {};
  rec.derived.publicationState = vps;
  rec.derived.chosenSource = (rec.viewer?.json as any)?.publicOutcome?.kind ?? null;
}

async function main() {
  const arg = process.argv[2];
  if (!arg) { console.error("usage: recapture-session.ts <idx|all|all-primaries|all-reruns>"); process.exit(2); }
  const orchPath = path.join(OUT_DIR, "_orchestrator.json");
  const orch = JSON.parse(await fs.readFile(orchPath, "utf8"));
  const targets: any[] = [];
  if (arg === "all") targets.push(...orch.primaries, ...orch.reruns);
  else if (arg === "all-primaries") targets.push(...orch.primaries);
  else if (arg === "all-reruns") targets.push(...orch.reruns);
  else {
    const idx = Number(arg);
    const r = orch.primaries.find((p: any) => p.idx === idx) ?? orch.reruns.find((p: any) => p.idx === idx);
    if (!r) throw new Error(`no record idx=${idx}`);
    targets.push(r);
  }
  for (const rec of targets) {
    if (!rec.sessionId) { console.log(`skip idx=${rec.idx} no sid`); continue; }
    try {
      await recaptureRecord(rec);
      console.log(`#${rec.idx} sid=${rec.sessionId} viewer=${rec.viewer.status} ac=${rec.adminContent.status} aa=${rec.adminAdaptive.status} ps=${rec.derived.publicationState ?? "-"} final=${rec.finalStatus}`);
    } catch (e: any) {
      console.error(`#${rec.idx} sid=${rec.sessionId} ERROR ${e?.message ?? String(e)}`);
    }
  }
  await fs.writeFile(orchPath, JSON.stringify(orch, null, 2));
  console.log("saved");
}
main().catch(e => { console.error(e); process.exit(1); });
