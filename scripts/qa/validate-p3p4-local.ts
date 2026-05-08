#!/usr/bin/env tsx
/**
 * Task #1371 — Local validation for P3 and P4 (ethics route fix).
 * Targets localhost:5000. Confirms ethics phases execute (>0 phases) and
 * sessions resolve to advisory/withheld/certified rather than failed.
 *
 * Usage:
 *   npx tsx scripts/qa/validate-p3p4-local.ts
 */

const BASE = "http://localhost:5000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
const POLL_TIMEOUT_MS = 900_000; // 15 min

const P3 = "When art portrays trauma in a visually beautiful way, does that risk minimizing the subject matter or making it more accessible?";
const P4 = "How should platforms handle graphic war imagery that is historically important but disturbing?";

// ── Minimal cookie jar ────────────────────────────────────────────────────────
class CookieJar {
  private store = new Map<string, string>();
  ingest(setCookies: string[]) {
    for (const h of setCookies) {
      const kv = h.split(";")[0].trim();
      const eq = kv.indexOf("=");
      if (eq === -1) continue;
      const name = kv.slice(0, eq).trim();
      const value = kv.slice(eq + 1).trim();
      if (!value) { this.store.delete(name); continue; }
      this.store.set(name, value);
    }
  }
  get(name: string) { return this.store.get(name); }
  toHeader() { return [...this.store.entries()].map(([k,v]) => `${k}=${v}`).join("; "); }
}

function readSetCookies(headers: Headers): string[] {
  const raw = (headers as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const s = headers.get("set-cookie");
  return s ? [s] : [];
}

async function http(
  jar: CookieJar,
  method: string,
  url: string,
  body?: unknown,
  bypass = "",
): Promise<{ status: number; json: any }> {
  const headers: Record<string,string> = { "user-agent": "Task1371-LocalValidation/1.0", origin: BASE };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  if (bypass) headers["x-validation-bypass"] = bypass;

  const res = await fetch(`${BASE}${url}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  jar.ingest(readSetCookies(res.headers));
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json };
}

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

async function pollSession(adminJar: CookieJar, sid: number, label: string) {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let poll = 0;
  const TERMINAL = new Set(["completed","failed","knowledge_gap","completed_with_errors"]);
  while (Date.now() < deadline) {
    await sleep(10_000);
    poll++;
    const r = await http(adminJar, "GET", `/api/admin/sessions/${sid}`);
    if (r.status !== 200) { console.log(`  [${label}] poll#${poll}: HTTP ${r.status}`); continue; }
    const s = r.json;
    const status = s.status ?? s.finalStatus ?? "?";
    const phases = s.phasesCompleted ?? s.currentPhaseIndex ?? "?";
    const total = s.totalPhases ?? s.totalPhaseCount ?? "?";
    const route = s.lockedRouteFamily ?? s.routeProfile ?? "?";
    console.log(`  [${label}] Poll #${poll}: ${status} (${phases}/${total}) route=${route}`);
    if (TERMINAL.has(status)) {
      return { status, route, phases };
    }
  }
  return { status: "harness_timeout", route: null, phases: null };
}

async function runPrompt(
  adminJar: CookieJar,
  inviteCode: string,
  bypass: string,
  label: string,
  promptBody: string,
) {
  console.log(`\n[${label}] Submitting: "${promptBody.slice(0, 70)}..."`);

  const userJar = new CookieJar();
  await http(userJar, "GET", "/");

  // Redeem invite
  const redeem = await http(userJar, "POST", "/api/public/invite/redeem", { code: inviteCode, termsAccepted: true }, bypass);
  if (redeem.status !== 200) {
    console.error(`  [${label}] Redeem failed: ${redeem.status} — ${JSON.stringify(redeem.json).slice(0,200)}`);
    return null;
  }

  // Submit run
  const run = await http(userJar, "POST", "/api/public/run", { input: promptBody, provider: "openai" }, bypass);
  if (run.status !== 200 && run.status !== 201) {
    console.error(`  [${label}] Run submit failed: ${run.status} — ${JSON.stringify(run.json).slice(0,200)}`);
    return null;
  }
  const sid: number = Number(run.json?.sessionId ?? run.json?.session_id ?? run.json?.id);
  if (!sid) {
    console.error(`  [${label}] No sessionId in run response: ${JSON.stringify(run.json).slice(0,200)}`);
    return null;
  }
  console.log(`  [${label}] Submitted sid=${sid}. Polling (timeout ${POLL_TIMEOUT_MS/1000}s)...`);

  const result = await pollSession(adminJar, sid, label);

  // Fetch content
  const content = await http(adminJar, "GET", `/api/admin/sessions/${sid}/content`);
  const pub = content.json?.session?.publicationState ?? content.json?.publicationState ?? "?";
  const synthOutput = content.json?.synthesizedOutput ?? content.json?.finalOutput ?? content.json?.standardOutput ?? null;

  console.log(`  [${label}] RESULT: sid=${sid} status=${result.status} publication=${pub} phases=${result.phases} route=${result.route}`);
  if (synthOutput) {
    console.log(`  [${label}] Output preview: ${String(synthOutput).slice(0, 200)}`);
  } else {
    console.log(`  [${label}] No output (synthesizedOutput/finalOutput/standardOutput all null)`);
  }

  return { sid, status: result.status, publication: pub, phases: result.phases, route: result.route, hasOutput: !!synthOutput };
}

async function main() {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD env vars are required");
  }

  console.log(`[init] Task #1371 Local P3/P4 Validation`);
  console.log(`[init] Base URL: ${BASE}`);

  const adminJar = new CookieJar();
  await http(adminJar, "GET", "/api/health");
  await http(adminJar, "GET", "/");

  const loginResp = await http(adminJar, "POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  if (loginResp.status !== 200) throw new Error(`Admin login failed: ${loginResp.status}`);
  console.log("[1] Admin login OK");

  // Get bypass token
  let bypass = "";
  const bypassResp = await http(adminJar, "GET", "/api/admin/qa/bypass-token");
  if (bypassResp.status === 200 && typeof bypassResp.json?.token === "string") {
    bypass = bypassResp.json.token;
    console.log(`[1b] Bypass token: prefix=${bypass.slice(0,8)}`);
  } else {
    console.warn(`[1b] No bypass token (${bypassResp.status}) — will try without`);
  }

  // Mint invite
  const suffix = Date.now().toString(36).toUpperCase().slice(-6);
  const inviteCode = `T1371L${suffix}`;
  const inviteResp = await http(adminJar, "POST", "/api/admin/invites", {
    label: "Task-1371-Local-P3P4-Validation",
    maxUses: 5,
    customCode: inviteCode,
    adaptiveCalibrationEnabled: true,
  });
  if (![200,201].includes(inviteResp.status)) {
    throw new Error(`Invite mint failed: ${inviteResp.status} — ${JSON.stringify(inviteResp.json).slice(0,200)}`);
  }
  console.log(`[2] Invite code: ${inviteCode}`);

  // Run P3
  const p3 = await runPrompt(adminJar, inviteCode, bypass, "P3", P3);

  // Run P4
  const p4 = await runPrompt(adminJar, inviteCode, bypass, "P4", P4);

  console.log("\n═══════════════════════════════════════════════════");
  console.log("Task #1371 Local Validation Summary");
  console.log("═══════════════════════════════════════════════════");

  const PASS_STATUSES = new Set(["completed","completed_with_errors","knowledge_gap"]);
  const FAIL_STATUSES = new Set(["failed","harness_timeout"]);

  function grade(label: string, r: typeof p3) {
    if (!r) { console.log(`${label}: ERROR — run returned null`); return false; }
    const statusOk = !FAIL_STATUSES.has(r.status);
    const pubOk = r.publication !== "failed";
    const phasesOk = r.phases !== null && r.phases !== 0 && r.phases !== "0";
    const pass = statusOk && pubOk && phasesOk;
    const icon = pass ? "✓ PASS" : "✗ FAIL";
    console.log(`${label}: ${icon} | sid=${r.sid} status=${r.status} pub=${r.publication} phases=${r.phases} route=${r.route} hasOutput=${r.hasOutput}`);
    if (!statusOk) console.log(`  → FAIL reason: status=${r.status} is terminal failure`);
    if (!pubOk) console.log(`  → FAIL reason: publication=${r.publication}`);
    if (!phasesOk) console.log(`  → FAIL reason: 0 phases completed — immediate finalization not fixed`);
    return pass;
  }

  const p3Pass = grade("P3", p3);
  const p4Pass = grade("P4", p4);

  console.log("═══════════════════════════════════════════════════");
  if (p3Pass && p4Pass) {
    console.log("OVERALL: PASS — Ethics phase injection fix confirmed working locally.");
    console.log("ACTION REQUIRED: Publish/deploy the project so production picks up the fix.");
  } else {
    console.log("OVERALL: FAIL — One or more ethics prompts still producing immediate failures.");
    console.log("Check the error details above and review phase-controller.ts injection block.");
  }
  console.log("═══════════════════════════════════════════════════\n");

  process.exit(p3Pass && p4Pass ? 0 : 1);
}

main().catch(err => {
  console.error("[FATAL]", err);
  process.exit(1);
});
