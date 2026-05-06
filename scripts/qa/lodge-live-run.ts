#!/usr/bin/env tsx
/**
 * Task #1310 — Lodge at West Oaks live run & report bundle.
 * Redeems invite code fix35, uploads the Lodge PDF via the server-side
 * upload endpoint (Task #1311), submits the run, and polls to terminal state.
 *
 * Usage:
 *   VALIDATION_BYPASS_TOKEN=<token> \
 *     npx tsx scripts/qa/lodge-live-run.ts
 */
import { promises as fs } from "node:fs";
import * as fsSync from "node:fs";
import * as path from "node:path";

const BASE = process.env.LODGE_BASE_URL ?? "http://localhost:5000";
const OUT_DIR = ".local/qa/lodge-deal-review";
const STATE_PATH = path.join(OUT_DIR, "state.json");
const BYPASS = process.env.VALIDATION_BYPASS_TOKEN ?? "";

const POLL_BUDGET_MS = Number(process.env.POLL_BUDGET_MS ?? "85000");
const POLL_INTERVAL_MS = 8000;
const HARD_DEADLINE_MS = 25 * 60 * 1000; // 25 min

fsSync.mkdirSync(OUT_DIR, { recursive: true });

// ── HTTP helper ──────────────────────────────────────────────────────────────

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
  serialize() { return Object.fromEntries(this.store.entries()); }
  load(o: Record<string, string>) { for (const [k, v] of Object.entries(o)) this.store.set(k, v); }
}

function readSetCookieList(headers: Headers): string[] {
  const raw = (headers as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function http<T = unknown>(
  jar: CookieJar,
  method: string,
  url: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
  timeoutMs = 45_000,
): Promise<{ status: number; json: T | string | null; text: string }> {
  const headers: Record<string, string> = {
    "user-agent": "LodgeLiveRun/1.0",
    "origin": BASE, "referer": `${BASE}/`,
    ...extraHeaders,
  };
  if (body !== undefined && !(body instanceof FormData)) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  if (BYPASS) headers["x-validation-bypass"] = BYPASS;

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${url}`, {
      method, headers,
      body: body instanceof FormData ? body : (body !== undefined ? JSON.stringify(body) : undefined),
      signal: ctrl.signal,
    });
    jar.ingest(readSetCookieList(res.headers));
    const text = await res.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch { /* keep raw */ }
    return { status: res.status, json, text };
  } finally { clearTimeout(t); }
}

function isTerminal(b: any): boolean {
  if (!b || typeof b !== "object") return false;
  const s = String(b.status ?? "").toLowerCase();
  if (["completed", "failed", "withheld", "hardlocked", "blocked", "stopped",
      "hardlocked_reviewable", "knowledge_gap", "cancelled", "completed_with_errors"].includes(s)) return true;
  const d = String(b.deliveryState ?? "").toLowerCase();
  if (["completed", "failed", "withheld", "hardlocked", "blocked", "delivered", "delivered_advisory"].includes(d)) return true;
  if (b.isDelivered === true && b.deliveredAt) return true;
  if (b.serverCompletedAt) return true;
  return false;
}

async function loadState(): Promise<any> {
  try { return JSON.parse(await fs.readFile(STATE_PATH, "utf8")); } catch { return null; }
}
async function saveState(s: any) { await fs.writeFile(STATE_PATH, JSON.stringify(s, null, 2)); }

// ── Main ─────────────────────────────────────────────────────────────────────

(async () => {
  let state = (await loadState()) ?? {
    startedAt: null as string | null,
    userSessionCookies: null as Record<string, string> | null,
    documentId: null as number | null,
    charCount: null as number | null,
    wasTruncated: null as boolean | null,
    sessionId: null as number | null,
    deadlineAt: null as string | null,
    pollHistory: [] as any[],
    state: "init",
    finalCapture: null as any,
    completedAt: null as string | null,
  };

  const jar = new CookieJar();

  // ── Step 1: seed CSRF token ──────────────────────────────────────────────
  console.log("[1] Seeding CSRF...");
  await http(jar, "GET", "/api/public/invite/preview/fix35");
  if (!jar.get("resonance_csrf")) {
    // fallback — hit any public endpoint
    await http(jar, "GET", "/");
  }
  console.log(`    csrf=${jar.get("resonance_csrf") ? "OK" : "MISSING"}`);

  // ── Step 2: create user session by redeeming invite code ─────────────────
  if (!state.userSessionCookies) {
    console.log("[2] Redeeming invite code fix35...");
    const r = await http(jar, "POST", "/api/public/invite/redeem", {
      code: "FIX35",
      termsAccepted: true,
      deviceInfo: { browser: "Script", os: "Linux", screenSize: "1920x1080", deviceType: "desktop" },
    });
    console.log(`    redeem status=${r.status}`);
    if (r.status !== 200) {
      console.error("    redeem failed:", JSON.stringify(r.json));
      process.exit(1);
    }
    state.userSessionCookies = jar.serialize();
    await saveState(state);
    console.log("    user session created");
  } else {
    jar.load(state.userSessionCookies);
    console.log("[2] User session restored from state");
  }

  // ── Step 3: upload PDF via server-side endpoint ──────────────────────────
  if (!state.documentId) {
    console.log("[3] Uploading Lodge PDF to /api/public/upload-document...");
    const pdfPath = "attached_assets/ALBERT_SIHA_CAPITAL_VENTURES-The_Lodge-FINAL-25Mar2026_compres_1778037671790.pdf";
    const pdfBuf = await fs.readFile(pdfPath);
    const formData = new FormData();
    formData.append("file", new Blob([pdfBuf], { type: "application/pdf" }), "Lodge-at-West-Oaks.pdf");

    const up = await http<any>(jar, "POST", "/api/public/upload-document", formData, {}, 90_000);
    console.log(`    upload status=${up.status}`);
    if (up.status !== 200) {
      console.error("    upload failed:", JSON.stringify(up.json));
      process.exit(1);
    }
    const ud = up.json as any;
    state.documentId = ud.documentId;
    state.charCount = ud.charCount;
    state.wasTruncated = ud.wasTruncated;
    await saveState(state);
    console.log(`    documentId=${state.documentId} charCount=${state.charCount} wasTruncated=${state.wasTruncated}`);
  } else {
    console.log(`[3] PDF already uploaded: documentId=${state.documentId}`);
  }

  // ── Step 4: submit run ───────────────────────────────────────────────────
  const PROMPT = `I am reviewing an investment opportunity for The Lodge at West Oaks, a 324-unit Class A multifamily property at 14913 Richmond Ave, Houston TX 77082 (built 1999, currently ~80% occupied). The sponsor team (Albert Siha Capital Ventures, with Rej Thomas and Jie Chen) is seeking $12M in equity at $110,494/unit ($35.8M purchase price) with a projected IRR of 17%+ and equity multiple of 1.7x–2.10x over a 3–5 year hold. The value-add strategy centers on improving occupancy from 80% to 93%+, unit renovations, and implementing a RUBS utility bill-back program.

Please provide a rigorous investment analysis covering: (1) deal thesis strength and underwriting credibility, (2) key risk factors and stress scenarios, (3) sponsor track record assessment, (4) Houston submarket positioning and competitive dynamics, (5) financial projection reasonableness (IRR, CoC, EM), (6) exit strategy viability, and (7) an overall investment recommendation with specific due diligence questions I should ask the sponsor before committing capital. The attached pitch deck has been provided as supporting documentation.`;

  if (state.state === "init") {
    state.startedAt = new Date().toISOString();
    state.deadlineAt = new Date(Date.now() + HARD_DEADLINE_MS).toISOString();
    state.state = "submitting";
    await saveState(state);

    console.log("[4] Submitting run...");
    const sub = await http<any>(jar, "POST", "/api/public/run", {
      input: PROMPT,
      provider: "openai",
      documentId: state.documentId,
    }, {}, 60_000);
    console.log(`    submit status=${sub.status}`);
    if (![200, 201, 202].includes(sub.status)) {
      console.error("    submit failed:", JSON.stringify(sub.json));
      state.state = "submit_failed";
      await saveState(state);
      process.exit(1);
    }
    const j: any = sub.json;
    state.sessionId = Number(j.sessionId ?? j.session_id ?? j.id);
    state.state = "polling";
    await saveState(state);
    console.log(`    sessionId=${state.sessionId}`);
  } else if (state.state === "submitting") {
    console.error("[4] Previous run stuck in 'submitting' — inspect manually");
    process.exit(1);
  } else {
    console.log(`[4] Run already submitted: sessionId=${state.sessionId}`);
  }

  // ── Step 5: poll ─────────────────────────────────────────────────────────
  if (state.state === "polling") {
    const sid = state.sessionId!;
    const start = Date.now();
    console.log(`[5] Polling sid=${sid} (budget=${POLL_BUDGET_MS}ms)...`);
    while (Date.now() - start < POLL_BUDGET_MS) {
      const r = await http<any>(jar, "GET", `/api/public/sessions/${sid}/auto-run-status`);
      const body = r.json && typeof r.json === "object" ? (r.json as any) : null;
      const entry = {
        ts: new Date().toISOString(),
        status: r.status,
        phase: body?.currentPhaseIndex,
        ds: body?.deliveryState,
        cc: body?.completedCount,
        pub: body?.publicationState,
      };
      state.pollHistory.push(entry);
      console.log(`    poll ds=${entry.ds ?? "-"} pub=${entry.pub ?? "-"} phase=${entry.phase ?? "-"} cc=${entry.cc ?? "-"}`);
      await saveState(state);
      if (isTerminal(body)) { state.state = "terminal"; break; }
      if (state.deadlineAt && Date.now() > new Date(state.deadlineAt).getTime()) {
        state.state = "deadline_exceeded"; break;
      }
      await new Promise(res => setTimeout(res, POLL_INTERVAL_MS));
    }
    await saveState(state);
    if (state.state === "polling") {
      console.log("[5] Poll budget exceeded — re-invoke to continue");
      process.exit(0);
    }
  }

  // ── Step 6: capture final state ───────────────────────────────────────────
  if (state.state === "terminal" || state.state === "deadline_exceeded") {
    const sid = state.sessionId!;
    console.log(`[6] Capturing sid=${sid} (state=${state.state})...`);
    const [viewer, adminContent] = await Promise.all([
      http(jar, "GET", `/api/public/session/${sid}/view`),
      http(jar, "GET", `/api/admin/sessions/${sid}/content`),
    ]);
    state.finalCapture = {
      runState: state.state,
      viewer: { status: viewer.status, json: viewer.json },
      adminContent: { status: adminContent.status, json: adminContent.json },
    };
    state.completedAt = new Date().toISOString();
    state.state = "captured";
    await saveState(state);
    console.log(`[6] Captured. state.json written to ${OUT_DIR}`);
  }

  if (state.state === "captured") {
    console.log("DONE");
  }
})().catch(e => { console.error("FATAL:", e?.stack ?? e); process.exit(1); });
