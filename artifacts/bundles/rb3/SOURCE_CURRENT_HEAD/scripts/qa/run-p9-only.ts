#!/usr/bin/env tsx
/**
 * Task #1307 — One-shot P9 verification re-run.
 * Submits P9 ("In cases where an artist explains their own work...") through
 * the public flow and reports finalStatus/publication to confirm whether the
 * advisory→withheld result seen in the Task #1307 full-suite run is reproducible
 * or a one-off LLM non-determinism event.
 */
import { computeValidationBypassToken, utcDay } from "../../server/lib/validation-bypass.js";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:5000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
let BYPASS = process.env.VALIDATION_BYPASS_TOKEN ?? "";

const P9_PROMPT =
  "In cases where an artist explains their own work, should that override audience interpretations, or are both equally valid?";

interface HttpResponseJson {
  status?: number;
  code?: string;
  sessionId?: number;
  session_id?: number;
  id?: number;
  session?: unknown;
  synthesizedOutput?: string;
  finalOutput?: string;
  [k: string]: unknown;
}

function parseResponseJson(text: string): HttpResponseJson {
  try {
    return JSON.parse(text) as HttpResponseJson;
  } catch {
    return {};
  }
}

function extractSession(json: HttpResponseJson): Record<string, unknown> | undefined {
  if (json.session !== null && typeof json.session === "object") {
    const s = json.session as Record<string, unknown>;
    if (typeof s["status"] === "string") return s;
  }
  if (typeof json["status"] === "string") return json as Record<string, unknown>;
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
    "user-agent": "P9-Verifier/1.0",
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
  const inviteCode = `P9VERIFY${suffix}`;
  const inviteResp = await http(adminJar, "POST", "/api/admin/invites", {
    label: "P9-VERIFY",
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

  // Submit P9
  const runResp = await http(userJar, "POST", "/api/public/run", { input: P9_PROMPT, provider: "openai" }, false);
  if (runResp.status === 403 || runResp.status === 429) throw new Error(`Run blocked: ${runResp.status} ${runResp.rawText.slice(0, 300)}`);
  const sid = Number(runResp.json.sessionId ?? runResp.json.session_id ?? runResp.json.id);
  if (!sid) throw new Error(`No sessionId in run response: ${runResp.status} ${runResp.rawText.slice(0, 200)}`);
  console.log(`[4] Submitted sid=${sid}. Polling (15 min max)...`);

  // Poll via admin API — mirrors main suite's dual-endpoint strategy
  const TERMINAL = new Set(["completed", "failed", "knowledge_gap", "completed_with_errors", "hardlocked"]);
  const deadline = Date.now() + 15 * 60 * 1000;
  let pollCount = 0;
  while (Date.now() < deadline) {
    await sleep(10000);
    pollCount++;
    // Primary: single-session endpoint
    const p = await http(adminJar, "GET", `/api/admin/sessions/${sid}`, undefined, true);
    let sess: Record<string, unknown> | undefined =
      p.status === 200 ? (extractSession(p.json) ?? undefined) : undefined;
    // Fallback: list endpoint (same strategy as run-task1280-all-prompts.ts)
    if (!sess || typeof sess["status"] !== "string") {
      const listResp = await http(adminJar, "GET", "/api/admin/sessions?limit=50", undefined, true);
      const sessions: Record<string, unknown>[] = (listResp.json?.sessions as Record<string, unknown>[]) ?? [];
      sess = sessions.find((s) => Number(s["id"]) === sid) ?? undefined;
    }
    if (!sess || typeof sess["status"] !== "string") {
      if (pollCount % 6 === 0) console.log(`  Poll #${pollCount}: session not found yet`);
      continue;
    }
    const status = String(sess["status"]);
    const pub = String(sess["publicationState"] ?? "?");
    const completed = Number(sess["completedCount"] ?? -1);
    const total = Number(sess["routePhaseCount"] ?? 0);
    if (pollCount % 3 === 0 || TERMINAL.has(status))
      console.log(`  Poll #${pollCount}: ${status} (${completed}/${total}) pub=${pub}`);
    if (TERMINAL.has(status)) {
      // Capture final content via /content endpoint
      const contentResp = await http(adminJar, "GET", `/api/admin/sessions/${sid}/content`, undefined, true);
      const sessContent = (contentResp.json?.session ?? {}) as Record<string, unknown>;
      const finalPub = String(sessContent?.publicationState ?? pub);
      const output = String(contentResp.json?.synthesizedOutput ?? contentResp.json?.finalOutput ?? "");
      console.log(`\n=== P9 RE-RUN RESULT ===`);
      console.log(`sid          : ${sid}`);
      console.log(`status       : ${status}`);
      console.log(`publication  : ${finalPub}`);
      console.log(`outputLen    : ${output.length}`);
      if (output) console.log(`preview      : ${output.slice(0, 300)}`);
      const PASS = finalPub === "advisory" || finalPub === "certified";
      console.log(`\n${PASS ? "✓ PASS" : "✗ FAIL"} — P9 published as ${finalPub}`);
      if (!PASS) {
        console.log(`\nNOTE: P9 withheld again — possible code-caused regression, not LLM variance.`);
        console.log(`Inspect session ${sid} audit logs against detectKnowledgeGap code path.`);
      } else {
        console.log(`\nNOTE: P9 returned ${finalPub} on re-run — confirms LLM non-determinism in original suite run.`);
      }
      return;
    }
  }
  throw new Error("Polling timed out after 15 minutes");
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
