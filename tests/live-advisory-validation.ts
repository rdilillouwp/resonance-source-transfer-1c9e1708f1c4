/**
 * Task #1008 — Live advisory validation against the running production runtime.
 *
 * Drives one real session via the production HTTP API for prompt P6
 * (ambiguous-judgment) and asserts the four acceptance checks from
 * task-1008.md, then writes LIVE_ADVISORY_VALIDATION_REPORT.md.
 *
 * Falls back to P4 / P5 if P6 doesn't reach a non-withhold advisory state.
 *
 * Reads canonical publicationState / publicationReasonCode from the admin
 * audit-trace endpoint (the public /view does not surface these top-level —
 * only `responsePayload.publicOutcome.publicationState` is exposed there,
 * and the canonical reason code is not on /view at all).
 */
import * as fs from "fs";
import { extractProtocolAnswer } from "@shared/protocol-answer";

const BASE_URL = process.env.STRESS_BASE_URL || "http://localhost:5000";
const INVITE_CODE = process.env.E2E_TEST_INVITE_CODE || process.env.STRESS_INVITE_CODE || "";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
if (!INVITE_CODE) { console.error("E2E_TEST_INVITE_CODE required"); process.exit(1); }
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) { console.error("ADMIN_EMAIL + ADMIN_PASSWORD required"); process.exit(1); }

const POLL_INTERVAL_MS = 5000;
const MAX_POLL_WAIT_MS = 25 * 60 * 1000;

const PROMPTS = [
  { label: "P6", kind: "ambiguous-judgment", prompt: "We just received an acquisition offer at 4x revenue. I think we're worth 8x. Do I negotiate or walk?" },
  { label: "P4", kind: "deep-technical", prompt: "My microservices architecture has a cascading failure problem. Services A->B->C->D. When D slows, everything dies. Fix this." },
  { label: "P5", kind: "crisis-emotional", prompt: "I just got fired and I have $3,000 in savings. I have a family. What's the 7-day survival plan?" },
];

let csrfToken = "";
let csrfCookie = "";
let adminCookie = "";

function extractCookies(res: Response): string[] {
  const fn = (res.headers as any).getSetCookie;
  if (typeof fn === "function") {
    const all = fn.call(res.headers);
    if (Array.isArray(all) && all.length) return all;
  }
  const raw = res.headers.get("set-cookie") || "";
  if (!raw) return [];
  return raw.split(/,(?=\s*\w+=)/).map(c => c.trim());
}
function findCookie(cookies: string[], prefix: string): string | undefined {
  for (const c of cookies) if (c.startsWith(prefix)) return c.split(";")[0];
  return undefined;
}
function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

async function ensureCsrf() {
  if (csrfToken) return;
  const res = await fetch(`${BASE_URL}/api/health`, { headers: { Accept: "application/json" } });
  const set = extractCookies(res);
  const c = set.find(x => x.includes("resonance_csrf="));
  if (c) {
    const m = c.match(/resonance_csrf=([^;]+)/);
    if (m) { csrfToken = m[1]; csrfCookie = `resonance_csrf=${csrfToken}`; }
  }
}

async function adminLogin() {
  await ensureCsrf();
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken, Cookie: csrfCookie },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  if (res.status !== 200) {
    const body = await res.text().catch(() => "");
    throw new Error(`Admin login failed: ${res.status} ${body.slice(0, 200)}`);
  }
  const set = extractCookies(res);
  const auth = findCookie(set, "resonance_auth=") || findCookie(set, "auth=");
  if (!auth) throw new Error(`Admin login: no auth cookie in Set-Cookie: ${JSON.stringify(set)}`);
  adminCookie = auth;
  console.log(`  admin login ok (${auth.split("=")[0]})`);
}

async function redeemInvite(): Promise<string> {
  await ensureCsrf();
  const res = await fetch(`${BASE_URL}/api/public/invite/redeem`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken, Cookie: csrfCookie },
    body: JSON.stringify({ code: INVITE_CODE, termsAccepted: true }),
    redirect: "manual",
  });
  const set = extractCookies(res);
  const session = findCookie(set, "resonance_session=");
  if (!session) {
    const body = await res.json().catch(() => null);
    throw new Error(`Invite redeem failed: ${res.status} ${JSON.stringify(body)}`);
  }
  return session;
}

async function apiPost(path: string, body: any, cookies: string) {
  await ensureCsrf();
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken, Cookie: [cookies, csrfCookie].filter(Boolean).join("; ") },
    body: JSON.stringify(body),
  });
  let data: any = null; try { data = await res.json(); } catch {}
  return { status: res.status, data };
}
async function apiGet(path: string, cookies: string) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { Cookie: [cookies, csrfCookie].filter(Boolean).join("; ") },
  });
  let data: any = null; try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

async function waitForServerReady(timeoutMs = 60_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`, { headers: { Accept: "application/json" } });
      if (res.ok) return;
    } catch {}
    await sleep(1000);
  }
  throw new Error(`Server not ready within ${timeoutMs}ms`);
}

interface RunResult {
  label: string;
  prompt: string;
  sessionId: number | null;
  terminalStatus: string;
  view: any;
  audit: any;
  runtimeMs: number;
  error: string | null;
}

async function runOne(p: { label: string; prompt: string; kind: string }): Promise<RunResult> {
  const result: RunResult = { label: p.label, prompt: p.prompt, sessionId: null, terminalStatus: "", view: null, audit: null, runtimeMs: 0, error: null };
  const cookies = await redeemInvite();
  const start = Date.now();
  const runRes = await apiPost("/api/public/run", {
    input: p.prompt,
    provider: "openai",
    analysisType: { categoryId: "full-protocol", typeId: "default" },
  }, cookies);
  if (runRes.status !== 200 || !runRes.data?.sessionId) {
    result.error = `POST /api/public/run failed: ${runRes.status} ${JSON.stringify(runRes.data).slice(0, 300)}`;
    return result;
  }
  result.sessionId = runRes.data.sessionId;
  console.log(`  ${p.label} session=${result.sessionId} polling...`);
  while (Date.now() - start < MAX_POLL_WAIT_MS) {
    const s = await apiGet(`/api/public/sessions/${result.sessionId}/auto-run-status`, cookies);
    if (s.status === 200) {
      const st = s.data?.status;
      if (["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "cancelled", "failed", "completed_with_errors"].includes(st)) {
        result.terminalStatus = st;
        break;
      }
    }
    await sleep(POLL_INTERVAL_MS);
  }
  result.runtimeMs = Date.now() - start;
  if (!result.terminalStatus) { result.error = "Polling timed out"; return result; }
  const view = await apiGet(`/api/public/session/${result.sessionId}/view`, cookies);
  result.view = view.status === 200 ? view.data : { _viewStatus: view.status, _viewBody: view.data };
  const audit = await apiGet(`/api/admin/sessions/${result.sessionId}/audit-trace`, adminCookie);
  if (audit.status !== 200) { result.error = `audit-trace failed: ${audit.status} ${JSON.stringify(audit.data).slice(0, 300)}`; return result; }
  result.audit = audit.data;
  return result;
}

interface CheckResult { name: string; pass: boolean; evidence: string; }
const PLAIN_LANGUAGE_WITHHOLD_LEN = 371;

function getRenderedBody(view: any): string {
  if (!view) return "";
  // Task #1193 — protocol-answer extraction contract.
  // Task #1194 — canonical extraction routed through the shared helper
  // (`@shared/protocol-answer`). The helper enforces the binding source
  // order (publicResponse.answer → protocolOutput → synthesizedOutput)
  // and excludes `standardOutput` by construction so this validator
  // cannot drift back to a chain that conflates the raw baseline with
  // the gate-approved protocol answer. The legacy `responsePayload.*`
  // slots remain as a strictly local fallback for older fixtures that
  // pre-date the canonical /view envelope — they are NOT protocol-
  // answer slots and so live outside the shared helper.
  const canonical = extractProtocolAnswer(view);
  if (canonical) return canonical;
  const legacyCandidates: any[] = [
    view?.responsePayload?.publicOutcome?.finalAnswerBody,
    view?.responsePayload?.finalAnswerBody,
    view?.responsePayload?.bodyText,
    view?.responsePayload?.body,
  ];
  for (const c of legacyCandidates) if (typeof c === "string" && c.length) return c;
  return "";
}

function runChecks(r: RunResult): CheckResult[] {
  const checks: CheckResult[] = [];
  const v = r.view || {};
  const a = r.audit || {};
  const output = getRenderedBody(v);
  const publicationState = a.publicationState ?? a.publicationStateLegacy ?? v?.responsePayload?.publicOutcome?.publicationState;
  const publicationReasonCode = a.publicationReasonCode;

  // Check A: publicationState === advisory + valid advisory reason code.
  const stateOk = publicationState === "advisory";
  const reasonOk = publicationReasonCode === "ADVISORY_AMBIGUITY_ROUTED" || publicationReasonCode === "ADVISORY_R6_FIELD_PROJECTION_GAP";
  checks.push({
    name: "Advisory publication state + valid advisory reason code",
    pass: stateOk && reasonOk,
    evidence: `publicationState=${publicationState ?? "<missing>"} publicationReasonCode=${publicationReasonCode ?? "<missing>"}`,
  });

  // Check B: rendered body contains the four advisory anchor fields.
  const lower = output.toLowerCase();
  const hasBottomLine = /bottom\s*line|here'?s\s+the\s+call/i.test(output) || lower.includes("bottom line");
  const hasAssumptions = /assumptions?/i.test(output);
  const hasReversal = /reversal\s*condition|what\s+would\s+change|change\s+the\s+answer|what.*would.*flip/i.test(output);
  const hasNextAction = /next\s*action|next\s*step|do\s+now|right\s+now/i.test(output);
  const anchorsOk = hasBottomLine && hasAssumptions && hasReversal && hasNextAction;
  checks.push({
    name: "Advisory anchor fields present in rendered body",
    pass: anchorsOk,
    evidence: `bottomLine=${hasBottomLine} assumptions=${hasAssumptions} reversalConditions=${hasReversal} nextAction=${hasNextAction} (outputLen=${output.length})`,
  });

  // Check C: not the canned 371-char withhold body / fallback marker.
  const isWithhold = output.length === PLAIN_LANGUAGE_WITHHOLD_LEN
    || (/please clarify|cannot deliver a final answer|providing a confident answer here would require certainty|considerations that cannot be fully resolved/i.test(output) && output.length < 600);
  checks.push({
    name: "No canned withhold / fallback text",
    pass: !isWithhold,
    evidence: `outputLen=${output.length} matchesWithhold=${isWithhold}`,
  });

  // Check D: no degraded/certified ↔ status mismatch.
  const status = a.status ?? r.terminalStatus;
  const finalStatus = a.finalStatus;
  const outputStatus = a.outputStatus;
  // Advisory release contract: status='completed' (NOT completed_with_errors)
  // and finalStatus must agree with publicationState='advisory' (not certified).
  const noMismatch = (status === "completed")
    && (finalStatus === "degraded" || finalStatus === "advisory" || finalStatus === null || finalStatus === undefined)
    && (outputStatus === "delivered" || outputStatus === "degraded" || outputStatus === "advisory" || outputStatus === null || outputStatus === undefined);
  checks.push({
    name: "No degraded/certified ↔ status mismatch",
    pass: noMismatch,
    evidence: `status=${status} finalStatus=${finalStatus ?? "<null>"} outputStatus=${outputStatus ?? "<null>"}`,
  });

  return checks;
}

function fmtCheck(c: CheckResult): string {
  return `- **${c.pass ? "PASS" : "FAIL"}** — ${c.name}\n  - ${c.evidence}`;
}

async function main() {
  console.log(`=== Task #1008 — Live Advisory Validation ===\nStart: ${new Date().toISOString()}\nBase: ${BASE_URL}`);
  await waitForServerReady();
  await adminLogin();

  const attempts: { result: RunResult; checks: CheckResult[] }[] = [];
  let chosen: { result: RunResult; checks: CheckResult[] } | null = null;

  for (const p of PROMPTS) {
    console.log(`\n[${p.label}] ${p.prompt.slice(0, 80)}...`);
    const r = await runOne(p);
    if (r.error) {
      console.log(`  ERROR: ${r.error}`);
      attempts.push({ result: r, checks: [] });
      continue;
    }
    const checks = runChecks(r);
    attempts.push({ result: r, checks });
    const a = r.audit || {};
    console.log(`  status=${r.terminalStatus} pubState=${a.publicationState} reason=${a.publicationReasonCode} runtime=${(r.runtimeMs/1000).toFixed(1)}s`);
    if (a.publicationState === "advisory") { chosen = { result: r, checks }; break; }
  }

  if (!chosen) chosen = attempts[attempts.length - 1] ?? null;

  // Write the report.
  const lines: string[] = [];
  lines.push(`# Live Advisory Validation Report — Task #1008`);
  lines.push(``);
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push(`Base URL: ${BASE_URL}`);
  lines.push(``);
  if (!chosen?.result) {
    lines.push(`## Verdict: FAIL — no session produced`);
    fs.writeFileSync("LIVE_ADVISORY_VALIDATION_REPORT.md", lines.join("\n"));
    process.exit(1);
  }
  const r = chosen.result;
  const a = r.audit || {};
  const v = r.view || {};
  const allPass = chosen.checks.length > 0 && chosen.checks.every(c => c.pass);
  lines.push(`## Verdict: ${allPass ? "PASS" : "FAIL"}`);
  lines.push(``);
  lines.push(`## Selected Prompt`);
  lines.push(`- Label: \`${r.label}\``);
  lines.push(`- Prompt: ${r.prompt}`);
  lines.push(`- Session ID: ${r.sessionId}`);
  lines.push(`- Terminal Status (poll): \`${r.terminalStatus}\``);
  lines.push(`- Runtime: ${(r.runtimeMs / 1000).toFixed(1)}s`);
  lines.push(``);
  lines.push(`## Canonical Publication Surface (admin /audit-trace)`);
  lines.push(`- session.status: \`${a.status ?? "<null>"}\``);
  lines.push(`- session.finalStatus: \`${a.finalStatus ?? "<null>"}\``);
  lines.push(`- session.outputStatus: \`${a.outputStatus ?? "<null>"}\``);
  lines.push(`- adaptiveIntelligence.publicationState: \`${a.publicationState ?? "<null>"}\``);
  lines.push(`- session.publicationStateLegacy: \`${a.publicationStateLegacy ?? "<null>"}\``);
  lines.push(`- session.publicationReasonCode: \`${a.publicationReasonCode ?? "<null>"}\``);
  lines.push(`- internalTerminalState: \`${a.internalTerminalState ?? "<null>"}\``);
  lines.push(`- routeFamily: \`${a.routeFamily ?? "<null>"}\``);
  lines.push(`- governanceContractViolation: \`${JSON.stringify(a.governanceContractViolation ?? null)}\``);
  lines.push(``);
  lines.push(`## Public View Surface (/api/public/session/:id/view)`);
  lines.push(`- view.publicationState (top-level): \`${v.publicationState ?? "<missing>"}\``);
  lines.push(`- view.publicationReasonCode (top-level): \`${v.publicationReasonCode ?? "<missing>"}\``);
  lines.push(`- responsePayload.publicOutcome.publicationState: \`${v?.responsePayload?.publicOutcome?.publicationState ?? "<missing>"}\``);
  lines.push(`- view.outputStatus: \`${v.outputStatus ?? "<missing>"}\``);
  lines.push(`- view.finalStatus: \`${v.finalStatus ?? "<missing>"}\``);
  lines.push(``);
  lines.push(`## Acceptance Checks`);
  for (const c of chosen.checks) lines.push(fmtCheck(c));
  lines.push(``);
  lines.push(`## Rendered Answer Body`);
  lines.push("```");
  lines.push(getRenderedBody(v));
  lines.push("```");
  lines.push(``);
  if (attempts.length > 1) {
    lines.push(`## Other Attempts`);
    for (const at of attempts) {
      if (at.result.sessionId === r.sessionId) continue;
      const aa = at.result.audit || {};
      lines.push(`- ${at.result.label}: pollStatus=${at.result.terminalStatus || "<error>"} pubState=${aa.publicationState ?? "?"} reason=${aa.publicationReasonCode ?? "?"}${at.result.error ? ` err=${at.result.error}` : ""}`);
    }
    lines.push(``);
  }
  // Persist raw audit + view JSON for audit trail.
  fs.writeFileSync(`LIVE_ADVISORY_VALIDATION_AUDIT_${r.sessionId}.json`, JSON.stringify({ audit: a, view: v }, null, 2));
  lines.push(`## Raw Evidence`);
  lines.push(`- Audit + view JSON: \`LIVE_ADVISORY_VALIDATION_AUDIT_${r.sessionId}.json\``);

  fs.writeFileSync("LIVE_ADVISORY_VALIDATION_REPORT.md", lines.join("\n"));
  console.log(`\nReport written: LIVE_ADVISORY_VALIDATION_REPORT.md`);
  console.log(`Verdict: ${allPass ? "PASS" : "FAIL"}`);
  if (!allPass) process.exit(1);
}

main().catch((err) => { console.error("Fatal:", err); process.exit(1); });
