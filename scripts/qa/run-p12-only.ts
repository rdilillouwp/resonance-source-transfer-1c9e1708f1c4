#!/usr/bin/env tsx
/**
 * Task #1306 — One-shot P12 verification.
 * Submits only the P12 prompt ("I'm considering leaving my job...") through
 * the public flow and reports finalStatus/publication.
 */
import { computeValidationBypassToken, utcDay } from "../../server/lib/validation-bypass.js";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:5000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
let BYPASS = process.env.VALIDATION_BYPASS_TOKEN ?? "";

const P12_PROMPT =
  "I'm considering leaving my job, but I can't tell if it's burnout or a real need for change. How do I make that decision responsibly?";

interface AdaptiveIntelligenceSnippet {
  finalPublicAnswer?: string;
  publicDecisionOutput?: string;
  finalPublicAnswerSource?: string;
}

interface SessionPollPayload {
  status?: string;
  publicationState?: string;
  finalStatus?: string;
  synthesizedOutput?: string;
  synth_len?: number;
  currentPhaseIndex?: number;
  phaseRoute?: unknown[];
  adaptiveIntelligence?: AdaptiveIntelligenceSnippet;
}

interface HttpResponseJson {
  status?: number;
  code?: string;
  sessionId?: number;
  session_id?: number;
  id?: number;
  session?: unknown;
  [k: string]: unknown;
}

function parseResponseJson(text: string): HttpResponseJson {
  try {
    return JSON.parse(text) as HttpResponseJson;
  } catch {
    return {};
  }
}

function extractSession(json: HttpResponseJson): SessionPollPayload | undefined {
  if (json.session !== null && typeof json.session === "object") {
    const s = json.session as Record<string, unknown>;
    if (typeof s["status"] === "string") return s as unknown as SessionPollPayload;
  }
  if (typeof json["status"] === "string") return json as unknown as SessionPollPayload;
  return undefined;
}

class CookieJar {
  private store = new Map<string, string>();
  ingest(h: Headers): void {
    type HeadersExt = { getSetCookie?: () => string[] };
    const raw: string[] = (h as unknown as HeadersExt).getSetCookie?.() ?? [];
    const single = !raw.length ? (h.get("set-cookie") ?? "") : "";
    const all = raw.length ? raw : single ? [single] : [];
    for (const sc of all) {
      const [pair] = sc.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const k = pair.slice(0, eq).trim();
      const v = pair.slice(eq + 1).trim();
      if (!k) continue;
      if (v === "" || /;\s*Max-Age=0\b/i.test(sc)) this.store.delete(k);
      else this.store.set(k, v);
    }
  }
  get(k: string) { return this.store.get(k); }
  header() { return Array.from(this.store.entries()).map(([k, v]) => `${k}=${v}`).join("; "); }
}

async function http(jar: CookieJar, method: string, url: string, body?: unknown, isAdmin = false) {
  const h: Record<string, string> = {
    "user-agent": "P12-Verifier/1.0",
    origin: BASE,
    referer: `${BASE}/`,
  };
  if (body !== undefined) h["content-type"] = "application/json";
  const c = jar.header();
  if (c) h["cookie"] = c;
  const csrf = jar.get("resonance_csrf");
  if (csrf) h["x-csrf-token"] = csrf;
  if (!isAdmin && BYPASS) h["x-validation-bypass"] = BYPASS;
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  jar.ingest(res.headers);
  const text = await res.text();
  return { status: res.status, json: parseResponseJson(text), rawText: text };
}

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

async function main() {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD required");

  const adminJar = new CookieJar();
  await http(adminJar, "GET", "/api/health", undefined, true).catch(() => {});

  // Compute fresh bypass token
  const bypassSecret = process.env.VALIDATION_BYPASS_SECRET;
  if (bypassSecret) {
    try {
      const ipResp = await fetch("https://api.ipify.org?format=text");
      if (ipResp.ok) {
        const ip = (await ipResp.text()).trim();
        const day = utcDay();
        BYPASS = computeValidationBypassToken(bypassSecret, ip, day);
        console.log(`[bypass] computed for ip=${ip} day=${day} prefix=${BYPASS.slice(0, 8)}`);
        await http(adminJar, "DELETE", `/api/admin/bans/${encodeURIComponent(ip)}`, undefined, true)
          .catch(() => {});
      }
    } catch (e) {
      console.warn("[bypass] failed to compute:", e);
    }
  }

  // Admin login
  const loginResp = await http(adminJar, "POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, true);
  if (loginResp.status !== 200) throw new Error(`Admin login failed: ${loginResp.status}`);
  console.log("[1] Admin login OK");

  // Fresh invite code
  const suffix = Date.now().toString(36).toUpperCase().slice(-6);
  const inviteCode = `P12VERIFY${suffix}`;
  const inviteResp = await http(adminJar, "POST", "/api/admin/invites", {
    label: "P12-VERIFY",
    maxUses: 5,
    customCode: inviteCode,
    adaptiveCalibrationEnabled: true,
  }, true);
  if (![200, 201].includes(inviteResp.status)) throw new Error(`Invite mint failed: ${inviteResp.status}`);
  const code = typeof inviteResp.json.code === "string" ? inviteResp.json.code : inviteCode;
  console.log(`[2] Invite code: ${code}`);

  // Fresh user session
  const userJar = new CookieJar();
  await http(userJar, "GET", "/api/health").catch(() => {});
  await http(userJar, "GET", "/");

  // Redeem
  const redeemResp = await http(userJar, "POST", "/api/public/invite/redeem", { code, termsAccepted: true });
  if (redeemResp.status !== 200) throw new Error(`Redeem failed: ${redeemResp.status} ${redeemResp.rawText.slice(0, 200)}`);
  console.log("[3] Invite redeemed OK");

  // Submit P12
  const runResp = await http(userJar, "POST", "/api/public/run", { input: P12_PROMPT, provider: "openai" }, false);
  if (runResp.status === 403 || runResp.status === 429) throw new Error(`Run blocked: ${runResp.status} ${runResp.rawText.slice(0, 300)}`);
  const sid = Number(runResp.json.sessionId ?? runResp.json.session_id ?? runResp.json.id);
  if (!sid) throw new Error(`No sessionId in run response: ${runResp.status} ${runResp.rawText.slice(0, 200)}`);
  console.log(`[4] Submitted sid=${sid}. Polling...`);

  // Poll via admin API
  const TERMINAL = new Set(["completed", "failed", "knowledge_gap", "completed_with_errors", "hardlocked", "hardlocked_reviewable"]);
  const deadline = Date.now() + 15 * 60 * 1000;
  let pollCount = 0;
  while (Date.now() < deadline) {
    await sleep(10000);
    pollCount++;
    const p = await http(adminJar, "GET", `/api/admin/sessions/${sid}`, undefined, true);
    const sess = extractSession(p.json);
    if (!sess || typeof sess.status !== "string") {
      if (pollCount % 3 === 0) console.log(`  Poll #${pollCount}: session not found yet`);
      continue;
    }
    const status = sess.status ?? "unknown";
    const pub = sess.publicationState ?? "?";
    const finalStatus = sess.finalStatus ?? "?";
    const synthLen = sess.synthesizedOutput?.length ?? sess.synth_len ?? 0;
    const phases = `${sess.currentPhaseIndex ?? -1}/${sess.phaseRoute?.length ?? "?"}`;
    console.log(`  Poll #${pollCount}: ${status} (${phases}) pub=${pub}`);
    if (TERMINAL.has(status)) {
      const ai = sess.adaptiveIntelligence ?? {};
      const fpaLen = ai.finalPublicAnswer?.length ?? 0;
      const pdoLen = ai.publicDecisionOutput?.length ?? 0;
      const fpaSource = ai.finalPublicAnswerSource ?? "?";
      console.log(`\n=== P12 RESULT ===`);
      console.log(`status       : ${status}`);
      console.log(`finalStatus  : ${finalStatus}`);
      console.log(`publication  : ${pub}`);
      console.log(`synthLen     : ${synthLen}`);
      console.log(`fpaLen       : ${fpaLen}`);
      console.log(`pdoLen       : ${pdoLen}`);
      console.log(`fpaSource    : ${fpaSource}`);
      const PASS = status === "completed" || status === "completed_with_errors";
      console.log(`\n${PASS ? "✓ PASS" : "✗ FAIL"} — P12 published as ${pub} (${status})`);
      return;
    }
  }
  throw new Error("Polling timed out after 15 minutes");
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
