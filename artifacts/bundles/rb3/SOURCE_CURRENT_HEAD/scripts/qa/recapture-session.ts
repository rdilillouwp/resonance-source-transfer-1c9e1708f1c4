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

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [k: string]: JsonValue };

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
  set(name: string, value: string): void { this.store.set(name, value); }
  get(name: string): string | undefined { return this.store.get(name); }
  toHeader(): string { return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
  serialize(): Record<string, string> { return Object.fromEntries(this.store.entries()); }
  static deserialize(o: Record<string, string> | undefined | null): CookieJar {
    const j = new CookieJar();
    if (o) for (const [k, v] of Object.entries(o)) j.set(k, v);
    return j;
  }
}

function readSetCookieList(headers: Headers): string[] {
  const candidate = (headers as unknown as { getSetCookie?: unknown }).getSetCookie;
  if (typeof candidate === "function") {
    const raw = (candidate as () => unknown).call(headers);
    if (Array.isArray(raw) && raw.every((s) => typeof s === "string")) return raw as string[];
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

interface HttpResult {
  status: number;
  json: JsonValue;
  headers: Record<string, string>;
}

async function http(jar: CookieJar, method: string, url: string, body?: unknown, opts: { isAdmin?: boolean } = {}): Promise<HttpResult> {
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
  let json: JsonValue = text;
  try { json = JSON.parse(text) as JsonValue; } catch { /* keep raw text */ }
  const hobj: Record<string, string> = {};
  res.headers.forEach((v, k) => { hobj[k] = v; });
  return { status: res.status, json, headers: hobj };
}

async function seedCsrf(jar: CookieJar): Promise<void> {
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

interface RecaptureRecord {
  idx: number;
  sessionId: number | null;
  cookies?: Record<string, string> | null;
  viewer?: HttpResult | null;
  adminContent?: { status: number; json: JsonValue } | null;
  adminAdaptive?: { status: number; json: JsonValue } | null;
  finalStatus?: string | null;
  derived?: Record<string, JsonValue>;
}

interface OrchestratorFile {
  primaries: RecaptureRecord[];
  reruns: RecaptureRecord[];
  [k: string]: JsonValue | RecaptureRecord[];
}

function getProp(obj: JsonValue, key: string): JsonValue | undefined {
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    return (obj as { [k: string]: JsonValue })[key];
  }
  return undefined;
}

async function recaptureRecord(rec: RecaptureRecord): Promise<void> {
  const userJar = CookieJar.deserialize(rec.cookies ?? null);
  const v = await http(userJar, "GET", `/api/public/session/${rec.sessionId}/view`);
  rec.viewer = { status: v.status, json: v.json, headers: v.headers };
  const adminJar = await loginAdmin();
  const ac = await http(adminJar, "GET", `/api/admin/sessions/${rec.sessionId}/content`, undefined, { isAdmin: true });
  rec.adminContent = { status: ac.status, json: ac.json };
  const aa = await http(adminJar, "GET", `/api/admin/sessions/${rec.sessionId}/adaptive-intelligence`, undefined, { isAdmin: true });
  rec.adminAdaptive = { status: aa.status, json: aa.json };
  const viewerJson: JsonValue = rec.viewer?.json ?? null;
  const vps = getProp(viewerJson, "publicationState");
  const publicationState = typeof vps === "string" ? vps : null;
  if (publicationState === "withheld") rec.finalStatus = "hardlocked";
  else if (publicationState === "published") rec.finalStatus = "completed";
  rec.derived = rec.derived ?? {};
  rec.derived.publicationState = publicationState;
  const publicOutcome = getProp(viewerJson, "publicOutcome");
  const kind = getProp(publicOutcome ?? null, "kind");
  rec.derived.chosenSource = typeof kind === "string" ? kind : null;
}

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

async function main(): Promise<void> {
  const arg = process.argv[2];
  if (!arg) { console.error("usage: recapture-session.ts <idx|all|all-primaries|all-reruns>"); process.exit(2); }
  const orchPath = path.join(OUT_DIR, "_orchestrator.json");
  const orch = JSON.parse(await fs.readFile(orchPath, "utf8")) as OrchestratorFile;
  const targets: RecaptureRecord[] = [];
  if (arg === "all") targets.push(...orch.primaries, ...orch.reruns);
  else if (arg === "all-primaries") targets.push(...orch.primaries);
  else if (arg === "all-reruns") targets.push(...orch.reruns);
  else {
    const idx = Number(arg);
    const r = orch.primaries.find((p) => p.idx === idx) ?? orch.reruns.find((p) => p.idx === idx);
    if (!r) throw new Error(`no record idx=${idx}`);
    targets.push(r);
  }
  for (const rec of targets) {
    if (!rec.sessionId) { console.log(`skip idx=${rec.idx} no sid`); continue; }
    try {
      await recaptureRecord(rec);
      const ps = rec.derived?.publicationState ?? "-";
      console.log(`#${rec.idx} sid=${rec.sessionId} viewer=${rec.viewer?.status} ac=${rec.adminContent?.status} aa=${rec.adminAdaptive?.status} ps=${ps} final=${rec.finalStatus ?? "-"}`);
    } catch (e: unknown) {
      console.error(`#${rec.idx} sid=${rec.sessionId} ERROR ${errorMessage(e)}`);
    }
  }
  await fs.writeFile(orchPath, JSON.stringify(orch, null, 2));
  console.log("saved");
}
main().catch((e: unknown) => { console.error(e); process.exit(1); });
