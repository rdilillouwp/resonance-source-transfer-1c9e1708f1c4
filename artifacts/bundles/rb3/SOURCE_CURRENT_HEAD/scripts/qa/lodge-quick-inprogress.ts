#!/usr/bin/env tsx
import { promises as fs } from "node:fs";

const BASE = process.env.LODGE_BASE_URL ?? "http://localhost:5000";
const BYPASS = process.env.VALIDATION_BYPASS_TOKEN ?? "";

class CookieJar {
  private store = new Map<string, string>();
  ingest(sc: string[]): void {
    for (const s of sc) {
      const p = s.split(";")[0]; const eq = p.indexOf("=");
      if (eq <= 0) continue;
      const n = p.slice(0, eq).trim(); const v = p.slice(eq + 1).trim();
      if (!n) continue;
      if (v === "" || /;\s*Max-Age=0\b/i.test(s)) { this.store.delete(n); continue; }
      this.store.set(n, v);
    }
  }
  get(n: string) { return this.store.get(n); }
  toHeader() { return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
}
function cookies(h: Headers): string[] {
  const raw = (h as any).getSetCookie?.() as string[] | undefined;
  return raw ?? (h.get("set-cookie") ? [h.get("set-cookie")!] : []);
}
async function http<T = unknown>(jar: CookieJar, method: string, url: string, body?: unknown): Promise<{ status: number; json: T }> {
  const hdrs: Record<string, string> = {
    "user-agent": "LodgeQuick/1.0", "origin": BASE, "referer": `${BASE}/`,
  };
  if (body !== undefined && !(body instanceof FormData)) hdrs["content-type"] = "application/json";
  const ck = jar.toHeader(); if (ck) hdrs["cookie"] = ck;
  const csrf = jar.get("resonance_csrf"); if (csrf) hdrs["x-csrf-token"] = csrf;
  if (BYPASS) hdrs["x-validation-bypass"] = BYPASS;
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 50000);
  try {
    const res = await fetch(`${BASE}${url}`, {
      method, headers: hdrs,
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    jar.ingest(cookies(res.headers));
    const txt = await res.text();
    let json: any = txt; try { json = JSON.parse(txt); } catch {}
    return { status: res.status, json };
  } finally { clearTimeout(t); }
}

async function main() {
  const jar = new CookieJar();
  await http(jar, "GET", "/api/public/csrf-token");
  const rr = await http<any>(jar, "POST", "/api/public/invite/redeem", {
    code: "FIX35", termsAccepted: true,
    deviceInfo: { browser: "Script", os: "Linux", screenSize: "1920x1080", deviceType: "desktop" }
  });
  console.log("redeem:", rr.status); if (rr.status !== 200) { console.error(rr.json); process.exit(1); }

  const pdfBuf = await fs.readFile("attached_assets/ALBERT_SIHA_CAPITAL_VENTURES-The_Lodge-FINAL-25Mar2026_compres_1778037671790.pdf");
  const form = new FormData();
  form.append("file", new Blob([pdfBuf], { type: "application/pdf" }), "lodge.pdf");
  const ur = await http<any>(jar, "POST", "/api/public/upload-document", form);
  console.log("upload:", ur.status, "docId:", ur.json?.documentId);
  const docId = ur.json?.documentId;

  const sr = await http<any>(jar, "POST", "/api/public/run", {
    input: "I am reviewing The Lodge at West Oaks, a 324-unit multifamily investment in Houston. Please analyze the deal thesis, key risks, and provide a brief investment recommendation.",
    provider: "openai", documentId: docId
  });
  console.log("submit:", sr.status);
  const sid = sr.json?.sessionId ?? sr.json?.session_id ?? sr.json?.id;
  console.log("SID:", sid);
  await fs.writeFile("/tmp/lodge-inprogress-sid.txt", String(sid ?? ""));
  console.log("DONE");
}
main().catch(e => { console.error(e); process.exit(1); });
