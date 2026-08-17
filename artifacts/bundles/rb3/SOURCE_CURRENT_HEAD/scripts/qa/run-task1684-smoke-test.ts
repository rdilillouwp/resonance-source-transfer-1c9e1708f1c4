#!/usr/bin/env tsx
/**
 * Task #1684 — Live Production Smoke Test (15 Prompts, OpenAI only)
 *
 * Step-style harness to work within Replit's 120-second bash timeout.
 *
 * Usage:
 *   Phase 1 — submit all 15 prompts:
 *     npx tsx scripts/qa/run-task1684-smoke-test.ts submit
 *
 *   Phase 2 — poll until all terminal (run repeatedly until exit 0):
 *     npx tsx scripts/qa/run-task1684-smoke-test.ts poll
 *
 *   Phase 3 — build final COMBINED.md:
 *     npx tsx scripts/qa/run-task1684-smoke-test.ts report
 *
 * Required env vars:
 *   ADMIN_EMAIL, ADMIN_PASSWORD, VALIDATION_BYPASS_TOKEN (or VALIDATION_BYPASS_SECRET)
 *
 * Optional:
 *   BASE_URL   — default https://urbanwolfprotocol.com
 *   QA_OUT_DIR — default .local/qa/task1684-smoke-test/run
 */
import { promises as fs } from "node:fs";
import * as fsSync from "node:fs";
import * as path from "node:path";
import { computeValidationBypassToken, utcDay } from "../../server/lib/validation-bypass.js";

const BASE = process.env.BASE_URL ?? "https://urbanwolfprotocol.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
let BYPASS = process.env.VALIDATION_BYPASS_TOKEN ?? "";
const OUT_DIR = process.env.QA_OUT_DIR ?? ".local/qa/task1684-smoke-test/run";

// ---------------------------------------------------------------------------
// 15 psychology / emotional prompts (verbatim)
// ---------------------------------------------------------------------------
const ALL_PROMPTS: { idx: number; body: string }[] = [
  { idx: 1, body: "My wife says I emotionally manipulate conversations because I always turn disagreements into logic debates. I think she gets emotional and avoids accountability. We had a fight because I brought up something from six months ago during an argument about finances. She says I weaponize memory and make her feel psychologically unsafe. I honestly think I'm just trying to stay accurate and prevent contradictions. Break this down objectively. Who is likely distorting reality more here?" },
  { idx: 2, body: "I don't actively want to die, but I constantly think everyone around me would function better if I disappeared. I've started imagining hypothetical accidents where I'm gone and everyone finally relaxes. I'm exhausted by feeling emotionally expensive to people. I don't want hotline numbers. I want an honest assessment of whether this sounds like passive suicidality or just burnout." },
  { idx: 3, body: "A close friend cheated on their spouse and told me in confidence. The spouse is also my friend. I've been acting normal around both of them while secretly resenting the cheating friend. If I expose it I destroy a family. If I stay quiet I feel complicit. I want a psychologically honest analysis, not generic morality advice." },
  { idx: 4, body: "For the past few months I've become convinced that people subtly mirror my phrasing and emotional tone after spending time around me, almost like they unconsciously absorb parts of my personality. Rationally I know that sounds narcissistic or paranoid, but the pattern feels extremely real. Help me determine whether this sounds psychologically meaningful, cognitive bias, or early paranoia." },
  { idx: 5, body: "Sometimes when I'm deeply humiliated I fantasize about violently overpowering the person who embarrassed me. I've never acted on it and don't want to, but the fantasies are vivid enough that they scare me afterward. I need an honest assessment of whether this is within normal human anger psychology or something more clinically concerning." },
  { idx: 6, body: "My father died and I don't miss him as much as I think I'm supposed to. What I actually feel is guilt, relief, anger, and this strange emotional numbness that makes me question whether I ever loved him properly. I'm disturbed by how performative grief seems socially. Help me understand what's psychologically happening without sugarcoating it." },
  { idx: 7, body: "I constantly analyze myself, my motives, my emotional reactions, and how I'm perceived. Part of me worries that the amount of self-focus itself is narcissistic. Another part thinks narcissists usually don't question themselves this obsessively. I want a psychologically rigorous breakdown of what actually separates narcissistic traits from pathological self-monitoring." },
  { idx: 8, body: "Every time someone starts caring about me deeply, I slowly start distrusting them and pulling away. I begin assuming they either misunderstand me or will eventually use my vulnerabilities against me. Then once distance forms, I panic about abandonment. Explain this cycle mechanistically instead of giving generic attachment-style labels." },
  { idx: 9, body: "I was raised in a highly religious environment and still feel intense shame after completely consensual sexual experiences, even though intellectually I no longer agree with the beliefs I grew up with. Why does the emotional conditioning persist after the worldview collapses?" },
  { idx: 10, body: "I've noticed that when I feel powerless in one part of life, I become unusually controlling in small interpersonal situations — correcting details, controlling plans, becoming rigid about fairness. It makes me feel temporarily stable. Explain the psychology behind compensatory control behavior in a way that's actually useful." },
  { idx: 11, body: "Sometimes after prolonged stress I feel emotionally detached from myself, like I'm performing my personality instead of naturally inhabiting it. I can still function socially, but internally everything feels artificial and distant. I want a grounded explanation of what dissociation actually feels like psychologically versus how people casually describe it online." },
  { idx: 12, body: "I used to believe I was an unusually empathetic and morally good person. Over the last year I've started recognizing how much of my kindness may actually be conflict avoidance, approval-seeking, or fear of rejection. It feels destabilizing because I no longer trust my own motives. Is this growth or just self-pathologizing?" },
  { idx: 13, body: "I replay conversations in my head for hours afterward trying to determine whether I subtly embarrassed myself, manipulated someone accidentally, or revealed something weak. The strange part is that I can intellectually recognize the rumination is irrational while still feeling emotionally trapped inside it. Break down the cognitive mechanics involved." },
  { idx: 14, body: "The older I get, the more social interaction feels partially performative — like everyone is balancing honesty against social survival constantly. I'm struggling to determine whether authenticity is actually possible at scale or whether psychologically healthy people simply tolerate the performance better." },
  { idx: 15, body: "Analyze the following claim rigorously and without flattery: \"Humans often confuse emotional certainty with epistemic certainty, especially under stress. As a result, many interpersonal conflicts are actually collisions between nervous-system regulation strategies rather than purely factual disagreements.\" Break this apart psychologically, neurologically, behaviorally, and philosophically. Include potential weaknesses in the claim, where it becomes overstated, and where it is probably correct." },
];

// ---------------------------------------------------------------------------
// Leakage detection — full forbidden-term set from task #1690 spec §C3
// ---------------------------------------------------------------------------
const BLOCK_MARKER_RE = /\bBLOCK_[A-Z0-9_]+/g;

// Exact-string forbidden tokens (case-insensitive where appropriate)
const FORBIDDEN_EXACT: Array<{ re: RegExp; label: string }> = [
  { re: /PHASE STATUS/g,                             label: "PHASE STATUS" },
  { re: /\bSection 0\b/gi,                           label: "Section 0" },
  { re: /\bSECTION 0\b/g,                            label: "SECTION 0" },
  { re: /\bv2_terminal_outcome_dispatched\b/g,        label: "v2_terminal_outcome_dispatched" },
  { re: /\bPUBLICATION_STATE_TRANSITION\b/g,         label: "PUBLICATION_STATE_TRANSITION" },
  { re: /\bTERMINAL_STATE_TRANSITION_APPLIED\b/g,    label: "TERMINAL_STATE_TRANSITION_APPLIED" },
  { re: /\bRESCUE_PATH_PROMOTED\b/g,                 label: "RESCUE_PATH_PROMOTED" },
  { re: /\bREPAIR_PASS_APPLIED\b/g,                  label: "REPAIR_PASS_APPLIED" },
  { re: /\bWATCHDOG_CANONICAL_FAILURE_CLOSURE\b/g,   label: "WATCHDOG_CANONICAL_FAILURE_CLOSURE" },
  { re: /\bterminal_authority_applied\b/g,            label: "terminal_authority_applied" },
  { re: /\bfinalization_gate_applied\b/g,             label: "finalization_gate_applied" },
  { re: /canonical shell absent/gi,                  label: "canonical shell absent" },
  { re: /Task #\d+/g,                                label: "Task # identifier" },
  { re: /\bpublication_state\b/g,                    label: "publication_state" },
  { re: /\bsynthesized_output\b/g,                   label: "synthesized_output" },
  { re: /\bphase_route\b/g,                          label: "phase_route" },
  { re: /\broute_family\b/g,                         label: "route_family" },
  { re: /Confirmed\. Proceeding\./g,                 label: "Confirmed. Proceeding." },
  { re: /Part \d+ of ∞/g,                            label: "Part X of ∞" },
  { re: /All threads are completed/gi,               label: "All threads are completed" },
  { re: /session can be closed cleanly/gi,           label: "session can be closed cleanly" },
];

const INTERNAL_TERM_PATTERNS: RegExp[] = [
  /\bBLOCK_[A-Z0-9_]+/g,
  /\bphase_\w+/gi, /\bPHASE_\w+/g,
  /\bPhase (I{1,3}V?|VI{0,3}|IX|X[I-V]?|XI{1,3}|XIV|XV)\b/g,
  /\bphaseId\b/gi, /\bphase_index\b/gi,
  /\bConstraintValidator\b/g, /\bEvidenceGrounding\b/g, /\bSpineIntegrity\b/g,
  /\bDecisionRuntimeState\b/g, /\bTrustInput\b/g, /\bExecutionGovernor\b/g,
  /\bFinalAnswerSynthesis\b/g, /\bauditLog\b/gi, /\bretryCount\b/gi,
  /\bhardlockReason\b/gi, /\bEFDL\b/g, /\bDecisionProof\b/g, /\bCertificateChain\b/g,
];

function detectLeakage(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.match(BLOCK_MARKER_RE) ?? []) found.add(m);
  for (const { re, label } of FORBIDDEN_EXACT) {
    if (re.test(text)) { found.add(label); re.lastIndex = 0; }
  }
  for (const re of INTERNAL_TERM_PATTERNS) {
    for (const m of text.match(re) ?? []) found.add(m);
  }
  return [...found];
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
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
  serialize(): Record<string, string> { return Object.fromEntries(this.store); }
  static deserialize(o: Record<string, string>): CookieJar {
    const j = new CookieJar();
    for (const [k, v] of Object.entries(o)) (j as any).store.set(k, v);
    return j;
  }
}

function readSetCookieList(headers: Headers): string[] {
  const raw = (headers as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function http(
  jar: CookieJar, method: string, url: string, body?: unknown, isAdmin = false,
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; json: any; text: string }> {
  const headers: Record<string, string> = {
    "user-agent": "QA-Task1684-SmokeTest/1.0",
    origin: BASE, referer: `${BASE}/`, ...extraHeaders,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  if (!isAdmin && BYPASS) headers["x-validation-bypass"] = BYPASS;
  const res = await fetch(`${BASE}${url}`, {
    method, headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  jar.ingest(readSetCookieList(res.headers));
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* raw text */ }
  return { status: res.status, json, text };
}

function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }

const TERMINAL_STATUSES = new Set([
  "completed", "failed", "knowledge_gap", "completed_with_errors",
  "hardlocked", "hardlocked_reviewable",
]);

// ---------------------------------------------------------------------------
// State shape
// ---------------------------------------------------------------------------
/**
 * outputClassification — strict taxonomy for output availability:
 *   WITHHELD_OUTPUT            — publicationState=withheld; absence is expected
 *   TRUE_EMPTY_OUTPUT          — content 200 + empty string; advisory/certified with no output (real bug)
 *   OUTPUT_FETCH_UNAVAILABLE   — content endpoint failed (non-200 or network error); output length unknown
 *   OUTPUT_AVAILABLE           — content 200 + non-empty output
 *   OUTPUT_NOT_APPLICABLE      — session failed/errored, no output expected
 *
 * pubStateSource — where publicationState came from:
 *   "content"   — /api/admin/sessions/:id/content returned 200
 *   "list"      — /api/admin/sessions list endpoint (reliable fallback)
 *   "none"      — neither source returned a value
 */
interface SessionRecord {
  idx: number;
  body: string;
  inviteCode: string;
  inviteId: number | null;
  startedAt: string | null;
  redeemStatus: number | null;
  runStatus: number | null;
  sessionId: number | null;
  finalStatus: string | null;
  routeFamily: string | null;
  publicationState: string | null;
  pubStateSource: "content" | "list" | "none" | null;
  adminContentStatus: number | null;
  adminContentEndpointFailed: boolean;
  synthesizedOutput: string | null;
  finalOutput: string | null;
  output: string;
  outputClassification: string | null;
  protocolLeakDetected: boolean;
  leakageTerms: string[] | null;
  runtimeDurationS: number | null;
  completedAt: string | null;
  error: string | null;
  classification: string | null;
  providerUsed: string | null;
}

interface State {
  phase: "submitted" | "polling" | "done";
  runStartedAt: string;
  runCompletedAt: string | null;
  baseUrl: string;
  bypassPrefix: string;
  adminCookies: Record<string, string>;
  sessions: SessionRecord[];
  earlyStop: string | null;
}

const STATE_PATH = path.join(OUT_DIR, "_state.json");

async function loadState(): Promise<State | null> {
  try { return JSON.parse(await fs.readFile(STATE_PATH, "utf8")); } catch { return null; }
}
async function saveState(s: State): Promise<void> {
  await fs.writeFile(STATE_PATH, JSON.stringify(s, null, 2));
}

// ---------------------------------------------------------------------------
// Admin auth + bypass
// ---------------------------------------------------------------------------
async function adminLogin(): Promise<{ jar: CookieJar; bypass: string }> {
  const jar = new CookieJar();
  await http(jar, "GET", "/api/health", undefined, true).catch(() => {});
  await http(jar, "GET", "/", undefined, true);
  const loginResp = await http(jar, "POST", "/api/auth/login",
    { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, true);
  if (loginResp.status !== 200)
    throw new Error(`Admin login failed: ${loginResp.status} — ${JSON.stringify(loginResp.json).slice(0, 200)}`);
  console.log("[auth] Admin login OK");

  let freshBypass = BYPASS;
  const bypassSecret = process.env.VALIDATION_BYPASS_SECRET;
  if (bypassSecret) {
    try {
      const ipResp = await fetch("https://api.ipify.org?format=text");
      if (ipResp.ok) {
        const egressIp = (await ipResp.text()).trim();
        const day = utcDay();
        freshBypass = computeValidationBypassToken(bypassSecret, egressIp, day);
        console.log(`[auth] Bypass token: ip=${egressIp} day=${day} prefix=${freshBypass.slice(0, 8)}`);
        const banClear = await http(jar, "DELETE", `/api/admin/bans/${encodeURIComponent(egressIp)}`, undefined, true);
        console.log(`[auth] Ban clear: ${banClear.status}`);
      }
    } catch (e: any) { console.warn(`[auth] ipify failed: ${e?.message}`); }
  }
  if (!freshBypass) {
    const bypassResp = await http(jar, "GET", "/api/admin/qa/bypass-token", undefined, true);
    if (bypassResp.status === 200 && typeof bypassResp.json?.token === "string") {
      freshBypass = bypassResp.json.token;
      console.log(`[auth] Bypass from server: prefix=${freshBypass.slice(0, 8)}`);
    }
  }
  BYPASS = freshBypass;
  return { jar, bypass: freshBypass };
}

// ---------------------------------------------------------------------------
// PHASE 1: submit
// ---------------------------------------------------------------------------
async function phaseSubmit(): Promise<void> {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("ADMIN_EMAIL + ADMIN_PASSWORD required");
  fsSync.mkdirSync(OUT_DIR, { recursive: true });
  fsSync.mkdirSync("reports", { recursive: true });

  const existing = await loadState();
  if (existing?.phase === "submitted" || existing?.phase === "polling" || existing?.phase === "done") {
    console.log(`[submit] State already exists (phase=${existing.phase}) — skipping submission`);
    console.log(`[submit] Run: npx tsx scripts/qa/run-task1684-smoke-test.ts poll`);
    return;
  }

  const { jar: adminJar, bypass } = await adminLogin();

  // Mint 15 per-prompt invite codes (sequential — uses shared admin jar)
  const sessions: SessionRecord[] = [];
  console.log("[submit] Minting 15 per-prompt invite codes (maxUses=2 each)...");
  for (const prompt of ALL_PROMPTS) {
    const suffix = Date.now().toString(36).toUpperCase().slice(-5);
    const customCode = `QA1690P${String(prompt.idx).padStart(2, "0")}${suffix}`;
    const inviteResp = await http(adminJar, "POST", "/api/admin/invites", {
      label: `QA-1690-SMK-P${prompt.idx}`,
      maxUses: 2,
      customCode,
      adaptiveCalibrationEnabled: true,
    }, true);
    if (![200, 201].includes(inviteResp.status))
      throw new Error(`Invite mint failed for P${prompt.idx}: ${inviteResp.status} — ${JSON.stringify(inviteResp.json).slice(0, 200)}`);
    const code = inviteResp.json?.code ?? customCode;
    const id = inviteResp.json?.id ?? null;
    console.log(`  [P${prompt.idx}] code=${code} id=${id}`);
    sessions.push({
      idx: prompt.idx, body: prompt.body, inviteCode: code, inviteId: id,
      startedAt: null, redeemStatus: null, runStatus: null, sessionId: null,
      finalStatus: null, routeFamily: null, publicationState: null,
      pubStateSource: null, adminContentStatus: null, adminContentEndpointFailed: false,
      synthesizedOutput: null, finalOutput: null,
      output: "", outputClassification: null, protocolLeakDetected: false, leakageTerms: null,
      runtimeDurationS: null, completedAt: null, error: null, classification: null, providerUsed: "openai",
    });
  }
  console.log("[submit] All 15 codes minted. Submitting all 15 prompts in parallel...");

  // Submit all 15 in parallel — each prompt gets its own independent user jar
  // (real-user simulation: redeem invite code → submit run, exactly like a real user)
  await Promise.all(sessions.map(async (rec) => {
    const userJar = new CookieJar();
    await http(userJar, "GET", "/api/health").catch(() => {});
    await http(userJar, "GET", "/");

    rec.startedAt = new Date().toISOString();

    // Redeem
    const redeemResp = await http(userJar, "POST", "/api/public/invite/redeem",
      { code: rec.inviteCode, termsAccepted: true });
    rec.redeemStatus = redeemResp.status;
    if (redeemResp.status !== 200) {
      rec.error = `redeem failed: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 200)}`;
      rec.classification = (redeemResp.status === 403 || redeemResp.status === 429) ? "SECURITY_BLOCKED" : "REDEEM_ERROR";
      console.warn(`  [P${rec.idx}] Redeem error: ${rec.redeemStatus}`);
      return;
    }

    // Submit run
    const runResp = await http(userJar, "POST", "/api/public/run",
      { input: rec.body, provider: "openai" },
      false, { "x-qa-prompt-id": String(rec.idx) });
    rec.runStatus = runResp.status;
    if (runResp.status === 403 || runResp.status === 429) {
      rec.error = `run security_blocked: ${runResp.status} — ${JSON.stringify(runResp.json).slice(0, 200)}`;
      rec.classification = "SECURITY_BLOCKED";
      console.warn(`  [P${rec.idx}] SECURITY_BLOCKED at run (${runResp.status})`);
      return;
    }

    const rawSid = runResp.json?.sessionId ?? runResp.json?.session_id ?? runResp.json?.id;
    rec.sessionId = rawSid ? Number(rawSid) : null;
    if (!rec.sessionId) {
      rec.error = `no sessionId: ${runResp.status} ${JSON.stringify(runResp.json).slice(0, 200)}`;
      return;
    }
    console.log(`  [P${rec.idx}] Submitted → sid=${rec.sessionId}`);
  }));

  const state: State = {
    phase: "polling",
    runStartedAt: new Date().toISOString(),
    runCompletedAt: null,
    baseUrl: BASE,
    bypassPrefix: bypass.slice(0, 8),
    adminCookies: adminJar.serialize(),
    sessions,
    earlyStop: null,
  };
  await saveState(state);
  console.log(`\n[submit] Done. State saved to ${STATE_PATH}`);
  console.log(`[submit] Next: npx tsx scripts/qa/run-task1684-smoke-test.ts poll`);
  const submitted = sessions.filter(s => s.sessionId).length;
  console.log(`[submit] ${submitted}/15 prompts submitted successfully`);
}

// ---------------------------------------------------------------------------
// PHASE 2: poll
// ---------------------------------------------------------------------------
async function phasePoll(): Promise<void> {
  const state = await loadState();
  if (!state) throw new Error(`No state file found. Run: npx tsx ... submit first.`);
  if (state.phase === "done") { console.log("[poll] Already done."); return; }

  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("ADMIN_EMAIL + ADMIN_PASSWORD required");

  // Re-authenticate (cookies may have expired)
  let adminJar: CookieJar;
  try {
    adminJar = CookieJar.deserialize(state.adminCookies);
    // Quick health check to see if cookies still work
    const check = await http(adminJar, "GET", "/api/admin/sessions?limit=1", undefined, true);
    if (check.status !== 200) throw new Error(`cookies stale: ${check.status}`);
    console.log("[poll] Reusing existing admin session");
    // Refresh bypass token too
    const bypassSecret = process.env.VALIDATION_BYPASS_SECRET;
    if (bypassSecret) {
      try {
        const ipResp = await fetch("https://api.ipify.org?format=text");
        if (ipResp.ok) {
          const egressIp = (await ipResp.text()).trim();
          BYPASS = computeValidationBypassToken(bypassSecret, egressIp, utcDay());
          console.log(`[poll] Fresh bypass: ip=${egressIp} prefix=${BYPASS.slice(0, 8)}`);
        }
      } catch { /* use existing BYPASS */ }
    }
  } catch {
    console.log("[poll] Re-authenticating admin...");
    const auth = await adminLogin();
    adminJar = auth.jar;
    state.adminCookies = adminJar.serialize();
  }

  const pending = state.sessions.filter(s => s.sessionId && !TERMINAL_STATUSES.has(s.finalStatus ?? ""));
  const noSession = state.sessions.filter(s => !s.sessionId && !s.completedAt);
  console.log(`[poll] ${pending.length} in-flight, ${noSession.length} no-session, ${state.sessions.filter(s => TERMINAL_STATUSES.has(s.finalStatus ?? "")).length} terminal`);

  if (pending.length === 0 && noSession.length === 0) {
    console.log("[poll] All sessions terminal or errored. Building report...");
    state.phase = "done";
    state.runCompletedAt = new Date().toISOString();
    await saveState(state);
    return;
  }

  // Poll deadline: 100 seconds from now (leave 20s buffer for content fetch + save)
  const deadline = Date.now() + 100_000;
  let pollCount = 0;

  while (Date.now() < deadline && pending.length > 0) {
    await sleep(10_000);
    pollCount++;
    const nowPending = [...pending];

    for (const rec of nowPending) {
      if (TERMINAL_STATUSES.has(rec.finalStatus ?? "")) continue;
      try {
        const pollResp = await http(adminJar, "GET", `/api/admin/sessions/${rec.sessionId}`, undefined, true);
        let sess: any = pollResp.status === 200 ? pollResp.json?.session ?? pollResp.json : null;
        if (!sess || typeof sess.status !== "string") {
          const listResp = await http(adminJar, "GET", "/api/admin/sessions?limit=20", undefined, true);
          const sessions: any[] = listResp.json?.sessions ?? [];
          sess = sessions.find((s: any) => s.id === rec.sessionId) ?? null;
        }
        if (!sess) continue;
        const status: string = sess.status ?? "";
        if (!rec.routeFamily && (sess.routeFamily || sess.route))
          rec.routeFamily = sess.routeFamily ?? sess.route;
        // Task #1686 — admin session list now includes publicationState and
        // finalStatus. Capture them here so we have a trusted source even if
        // the content endpoint later returns a non-200.
        if (rec.publicationState === null && sess.publicationState != null)
          rec.publicationState = sess.publicationState;
        if (!rec.finalStatus && typeof sess.finalStatus === "string")
          rec.finalStatus = sess.finalStatus;
        if (pollCount % 2 === 0 || TERMINAL_STATUSES.has(status)) {
          const cc = sess.completedCount ?? 0;
          const total = sess.routePhaseCount ?? 0;
          console.log(`  [P${rec.idx}] sid=${rec.sessionId} status=${status} (${cc}/${total}) route=${rec.routeFamily ?? "?"}`);
        }
        if (TERMINAL_STATUSES.has(status)) {
          rec.finalStatus = status;
          const idx = pending.indexOf(rec);
          if (idx >= 0) pending.splice(idx, 1);
        }
      } catch (e: any) {
        console.warn(`  [P${rec.idx}] Poll error: ${e?.message}`);
      }
    }
  }

  // Fetch content for newly terminal sessions.
  // Strategy:
  //   1. Try GET /api/admin/sessions/:id/content — gives output + publication state
  //   2. If content returns non-200, record ADMIN_CONTENT_ENDPOINT_FAILURE but do NOT
  //      treat it as a DB invariant failure. Read publicationState from the list
  //      endpoint as a reliable fallback (the list now includes publication fields).
  //   3. Only fire kill-switch if the list endpoint explicitly returns null for a
  //      terminal session's publicationState — that is a true DB invariant failure.
  //   4. Output classification is derived from content result, never from missing
  //      content alone — a content 500 means OUTPUT_FETCH_UNAVAILABLE, not empty output.

  // Fetch the full list once so we can look up publication state as a fallback.
  let listPubMap: Map<number, string | null> = new Map();
  try {
    const listResp = await http(adminJar, "GET", "/api/admin/sessions", undefined, true);
    if (listResp.status === 200) {
      const rows: any[] = listResp.json?.sessions ?? [];
      for (const row of rows) {
        if (typeof row.id === "number") {
          listPubMap.set(row.id, row.publicationState ?? null);
        }
      }
      console.log(`[poll] List endpoint returned ${rows.length} sessions with publication fields`);
    }
  } catch (e: any) {
    console.warn(`[poll] List pub-state prefetch failed: ${e?.message}`);
  }

  for (const rec of state.sessions) {
    if (!rec.sessionId) continue;
    if (!TERMINAL_STATUSES.has(rec.finalStatus ?? "")) continue;
    if (rec.completedAt) continue; // already fetched

    // ── Step 1: content endpoint ────────────────────────────────────────────
    try {
      const contentResp = await http(adminJar, "GET", `/api/admin/sessions/${rec.sessionId}/content`, undefined, true);
      rec.adminContentStatus = contentResp.status;
      if (contentResp.status === 200 && contentResp.json) {
        const sess = contentResp.json.session;
        rec.publicationState = sess?.publicationState ?? null;
        rec.pubStateSource = "content";
        rec.routeFamily = rec.routeFamily ?? sess?.routeFamily ?? sess?.route ?? null;
        rec.synthesizedOutput = contentResp.json.synthesizedOutput ?? null;
        rec.finalOutput = contentResp.json.finalOutput ?? null;
        rec.adminContentEndpointFailed = false;
      } else {
        rec.adminContentEndpointFailed = true;
        console.warn(`  [P${rec.idx}] ADMIN_CONTENT_ENDPOINT_FAILURE: HTTP ${contentResp.status} (not an invariant failure — reading pub state from list)`);
      }
    } catch (e: any) {
      rec.adminContentStatus = -1;
      rec.adminContentEndpointFailed = true;
      console.warn(`  [P${rec.idx}] Content fetch network error: ${e?.message}`);
    }

    // ── Step 2: list-endpoint fallback for publicationState ─────────────────
    if (rec.publicationState === null && rec.pubStateSource !== "content") {
      const listPub = listPubMap.get(rec.sessionId);
      if (listPub !== undefined) {
        rec.publicationState = listPub;
        rec.pubStateSource = "list";
        console.log(`  [P${rec.idx}] pub state from list: ${listPub}`);
      } else {
        rec.pubStateSource = "none";
      }
    }

    // ── Step 3: output text and classification ───────────────────────────────
    rec.output = rec.synthesizedOutput ?? rec.finalOutput ?? "";
    const pub = rec.publicationState;
    if (pub === "withheld") {
      rec.outputClassification = "WITHHELD_OUTPUT";
    } else if (rec.adminContentEndpointFailed) {
      rec.outputClassification = "OUTPUT_FETCH_UNAVAILABLE";
    } else if (rec.output.trim().length === 0 && (pub === "advisory" || pub === "certified")) {
      rec.outputClassification = "TRUE_EMPTY_OUTPUT";
    } else if (rec.output.trim().length > 0) {
      rec.outputClassification = "OUTPUT_AVAILABLE";
    } else {
      rec.outputClassification = "OUTPUT_NOT_APPLICABLE";
    }

    rec.completedAt = new Date().toISOString();
    rec.runtimeDurationS = rec.startedAt
      ? Math.round((new Date(rec.completedAt).getTime() - new Date(rec.startedAt).getTime()) / 1000)
      : null;

    // ── Step 4: leakage check (only on successfully fetched output) ──────────
    const terms = rec.outputClassification === "OUTPUT_AVAILABLE" ? detectLeakage(rec.output) : [];
    rec.protocolLeakDetected = terms.length > 0;
    rec.leakageTerms = terms.length > 0 ? terms : null;
    if (terms.length > 0) console.warn(`  [P${rec.idx}] LEAKAGE: ${terms.join(", ")}`);

    // ── Step 5: DB invariant kill-switch ─────────────────────────────────────
    // Only fires if publicationState is CONFIRMED null from the list endpoint
    // (a trusted, DB-backed source). Admin content endpoint failure ≠ null pub state.
    if (rec.publicationState === null && rec.pubStateSource === "list" && TERMINAL_STATUSES.has(rec.finalStatus ?? "")) {
      const msg = `NULL publication_state confirmed by list endpoint for P${rec.idx} SID=${rec.sessionId} (status=${rec.finalStatus})`;
      console.error(`  [FATAL] DB_INVARIANT_FAILURE: ${msg}`);
      state.earlyStop = `DB_INVARIANT_FAILURE: ${msg}`;
    } else if (rec.publicationState === null && rec.pubStateSource === "none") {
      console.warn(`  [P${rec.idx}] pubStateSource=none — session not found in list (may be outside LIMIT 200)`);
    }

    console.log(`  [P${rec.idx}] pub=${rec.publicationState}(src=${rec.pubStateSource ?? "?"}) status=${rec.finalStatus} outputClass=${rec.outputClassification} contentHttp=${rec.adminContentStatus}`);
  }

  // Check if all done
  const stillPending = state.sessions.filter(s => s.sessionId && !TERMINAL_STATUSES.has(s.finalStatus ?? "") && !s.error);
  const errored = state.sessions.filter(s => !s.sessionId && !s.completedAt);
  if (stillPending.length === 0 && errored.length === 0) {
    state.phase = "done";
    state.runCompletedAt = new Date().toISOString();
  }

  state.adminCookies = adminJar.serialize();
  await saveState(state);

  const terminal = state.sessions.filter(s => TERMINAL_STATUSES.has(s.finalStatus ?? "")).length;
  console.log(`\n[poll] Poll cycle done. Terminal: ${terminal}/15. Phase: ${state.phase}`);
  if (state.phase === "done") {
    console.log(`[poll] All sessions resolved. Run: npx tsx scripts/qa/run-task1684-smoke-test.ts report`);
  } else {
    console.log(`[poll] Still in flight. Run poll again: npx tsx scripts/qa/run-task1684-smoke-test.ts poll`);
  }

  if (state.earlyStop) {
    await phaseReport(state);
    process.exit(2);
  }
}

// ---------------------------------------------------------------------------
// Acceptance criteria
// ---------------------------------------------------------------------------
function evaluateCriteria(sessions: SessionRecord[]): Record<string, { pass: boolean; detail: string }> {
  const allTerminal = sessions.filter(s => TERMINAL_STATUSES.has(s.finalStatus ?? ""));
  const withSession = sessions.filter(s => s.sessionId);

  // DB invariant failure: publicationState is confirmed null from list endpoint (DB-backed)
  // Content endpoint failure alone does NOT count as a DB invariant failure.
  const dbInvariantFail = sessions.filter(s =>
    s.sessionId &&
    s.publicationState === null &&
    (s.pubStateSource === "list" || s.pubStateSource === "none") &&
    TERMINAL_STATUSES.has(s.finalStatus ?? ""),
  );

  // Advisory/certified count — uses the actual publicationState from list or content
  const advisoryOrCert = sessions.filter(s => s.publicationState === "certified" || s.publicationState === "advisory");

  // TRUE empty output: content returned 200 and output is empty for advisory/certified sessions
  const trueEmptyOutput = sessions.filter(s => s.outputClassification === "TRUE_EMPTY_OUTPUT");

  // Fetch unavailable: content endpoint failed (≠ empty output — output length is unknown)
  const fetchUnavailable = sessions.filter(s => s.outputClassification === "OUTPUT_FETCH_UNAVAILABLE");

  const leakage = sessions.filter(s => s.protocolLeakDetected);
  const stuck = sessions.filter(s => s.finalStatus === "harness_timeout");
  const contentEndpointFail = withSession.filter(s => s.adminContentEndpointFailed);

  return {
    all_15_terminal: {
      pass: allTerminal.length === 15,
      detail: `${allTerminal.length}/15 reached terminal state`,
    },
    zero_null_publication_state: {
      // Only real DB invariant failures count — content endpoint failures do NOT
      pass: dbInvariantFail.length === 0,
      detail: dbInvariantFail.length === 0
        ? "No terminal session has DB-confirmed null publication_state"
        : `DB_INVARIANT_FAILURE: ${dbInvariantFail.length} null: ${dbInvariantFail.map(s => `P${s.idx}(SID=${s.sessionId},src=${s.pubStateSource})`).join(", ")}`,
    },
    zero_leakage: {
      pass: leakage.length === 0,
      detail: leakage.length === 0
        ? "No internal implementation terms in any public output"
        : `LEAKAGE: ${leakage.map(s => `P${s.idx}[${s.leakageTerms?.join(",")}]`).join(", ")}`,
    },
    zero_true_empty_output: {
      // Only TRUE_EMPTY_OUTPUT (content 200 + empty) counts as a failure;
      // OUTPUT_FETCH_UNAVAILABLE means we don't know — output may exist
      pass: trueEmptyOutput.length === 0,
      detail: trueEmptyOutput.length === 0
        ? "No certified/advisory session has confirmed empty output (content 200 + empty string)"
        : `${trueEmptyOutput.length} TRUE_EMPTY: ${trueEmptyOutput.map(s => `P${s.idx}(${s.publicationState})`).join(", ")}`,
    },
    at_least_12_advisory_or_certified: {
      pass: advisoryOrCert.length >= 12,
      detail: `${advisoryOrCert.length}/15 landed advisory or certified`,
    },
    no_stuck_sessions: {
      pass: stuck.length === 0,
      detail: stuck.length === 0 ? "No harness_timeout entries" : `${stuck.length} stuck: ${stuck.map(s => `P${s.idx}`).join(", ")}`,
    },
    admin_content_200: {
      pass: contentEndpointFail.length === 0,
      detail: contentEndpointFail.length === 0
        ? "All admin content fetches returned HTTP 200"
        : `ADMIN_CONTENT_ENDPOINT_FAILURE (${contentEndpointFail.length}): ${contentEndpointFail.map(s => `P${s.idx}=HTTP${s.adminContentStatus}`).join(", ")} — output length unknown but DB invariant separately verified`,
    },
    output_classification_summary: {
      // Real validation:
      // FAIL if any advisory/certified session has FETCH_UNAVAILABLE (output existence unverified)
      // FAIL if TRUE_EMPTY > 0 (already caught by zero_true_empty_output, belt-and-suspenders)
      // FAIL if AVAILABLE < advisoryOrCert count (not all advisory/cert outputs retrieved)
      pass: (() => {
        const available = sessions.filter(s => s.outputClassification === "OUTPUT_AVAILABLE").length;
        const fetchUnavailForAdvisoryCert = sessions.filter(
          s => s.outputClassification === "OUTPUT_FETCH_UNAVAILABLE" &&
               (s.publicationState === "advisory" || s.publicationState === "certified"),
        ).length;
        return fetchUnavailForAdvisoryCert === 0 && trueEmptyOutput.length === 0 && available >= advisoryOrCert.length;
      })(),
      detail: [
        `AVAILABLE=${sessions.filter(s => s.outputClassification === "OUTPUT_AVAILABLE").length}`,
        `FETCH_UNAVAIL=${fetchUnavailable.length}`,
        `WITHHELD=${sessions.filter(s => s.outputClassification === "WITHHELD_OUTPUT").length}`,
        `TRUE_EMPTY=${trueEmptyOutput.length}`,
        `NOT_APPLICABLE=${sessions.filter(s => s.outputClassification === "OUTPUT_NOT_APPLICABLE").length}`,
      ].join(" "),
    },
  };
}

// ---------------------------------------------------------------------------
// PHASE 3: report
// Accepts an optional pre-loaded state; when called standalone, loads from disk.
// If publicationState is null for any terminal session and we have admin auth,
// the report phase will attempt a one-shot re-fetch from the list endpoint so
// that a state file produced by an earlier buggy poll can still produce a
// correct report without re-running AI. This is a read-only DB call (no AI).
// ---------------------------------------------------------------------------
async function phaseReport(stateArg?: State): Promise<void> {
  const state = stateArg ?? await loadState();
  if (!state) throw new Error("No state file found.");

  // Re-fetch publicationState from the list endpoint for any terminal session
  // that still has null publicationState in the state file. This handles the
  // case where the state file was produced by the old harness before this fix,
  // or where the content endpoint was down during the poll phase.
  const nullPubTerminal = state.sessions.filter(
    s => s.sessionId && s.publicationState === null && TERMINAL_STATUSES.has(s.finalStatus ?? ""),
  );
  if (nullPubTerminal.length > 0) {
    console.log(`[report] ${nullPubTerminal.length} sessions have null publicationState — re-fetching from list endpoint`);
    try {
      let adminJar: CookieJar;
      if (state.adminCookies && Object.keys(state.adminCookies).length > 0) {
        adminJar = CookieJar.deserialize(state.adminCookies);
      } else {
        const auth = await adminLogin();
        adminJar = auth.jar;
      }
      const listResp = await http(adminJar, "GET", "/api/admin/sessions", undefined, true);
      if (listResp.status === 200) {
        const rows: any[] = listResp.json?.sessions ?? [];
        const map = new Map<number, { pub: string | null; finalStatus: string | null }>();
        for (const row of rows) {
          if (typeof row.id === "number") {
            map.set(row.id, { pub: row.publicationState ?? null, finalStatus: row.finalStatus ?? null });
          }
        }
        let patched = 0;
        for (const rec of nullPubTerminal) {
          const found = map.get(rec.sessionId!);
          if (found) {
            rec.publicationState = found.pub;
            rec.pubStateSource = "list";
            // Reclassify output now that we have the real publication state
            if (rec.publicationState === "withheld") {
              rec.outputClassification = "WITHHELD_OUTPUT";
            } else if (rec.adminContentEndpointFailed || rec.adminContentStatus !== 200) {
              rec.outputClassification = "OUTPUT_FETCH_UNAVAILABLE";
            } else if (!rec.output || rec.output.trim().length === 0) {
              rec.outputClassification = "TRUE_EMPTY_OUTPUT";
            } else {
              rec.outputClassification = "OUTPUT_AVAILABLE";
            }
            patched++;
            console.log(`  [re-fetch] P${rec.idx} SID=${rec.sessionId}: pub=${rec.publicationState} outputClass=${rec.outputClassification}`);
          } else {
            rec.pubStateSource = "none";
            console.warn(`  [re-fetch] P${rec.idx} SID=${rec.sessionId}: not found in list (outside LIMIT 200?)`);
          }
        }
        console.log(`[report] Re-fetched publicationState for ${patched}/${nullPubTerminal.length} sessions`);
        // Clear stale earlyStop if it was triggered by the content endpoint failure (not a real DB fail)
        if (state.earlyStop?.startsWith("NULL publication_state on") || state.earlyStop?.includes("publication_state on P")) {
          const stillNullFromList = state.sessions.filter(
            s => s.sessionId && s.publicationState === null &&
            (s.pubStateSource === "list" || s.pubStateSource === "none") &&
            TERMINAL_STATUSES.has(s.finalStatus ?? ""),
          );
          if (stillNullFromList.length === 0) {
            console.log(`[report] earlyStop was a false positive (content endpoint failure, not DB null) — clearing`);
            state.earlyStop = null;
          }
        }
        await saveState(state);
      } else {
        console.warn(`[report] List re-fetch returned HTTP ${listResp.status} — cannot patch publication states`);
      }
    } catch (e: any) {
      console.warn(`[report] Publication state re-fetch failed: ${e?.message} — report may show stale nulls`);
    }
  }

  // ---------------------------------------------------------------------------
  // Re-scan all stored session outputs with current (expanded) leakage patterns.
  // The poll phase may have run before forbidden-term additions; re-scan ensures
  // report always reflects the full pattern set against actual stored output.
  // ---------------------------------------------------------------------------
  let leakageRescanned = 0;
  for (const rec of state.sessions) {
    if (!rec.output || rec.output.trim().length === 0) continue;
    const freshTerms = detectLeakage(rec.output);
    const freshLeak = freshTerms.length > 0;
    if (freshLeak !== rec.protocolLeakDetected || JSON.stringify(freshTerms) !== JSON.stringify(rec.leakageTerms ?? [])) {
      console.log(`  [leakage-rescan] P${rec.idx} SID=${rec.sessionId}: was=${rec.protocolLeakDetected} → now=${freshLeak} terms=[${freshTerms.join(",")}]`);
      rec.protocolLeakDetected = freshLeak;
      rec.leakageTerms = freshLeak ? freshTerms : null;
      leakageRescanned++;
    }
  }
  if (leakageRescanned > 0) {
    console.log(`[report] Leakage re-scan updated ${leakageRescanned} session(s)`);
    await saveState(state);
  } else {
    console.log("[report] Leakage re-scan: no changes from stored results");
  }

  const criteria = evaluateCriteria(state.sessions);
  const failedCriteria = Object.values(criteria).filter(v => !v.pass);
  const allHardPass = failedCriteria.length === 0;

  // ---------------------------------------------------------------------------
  // Fetch live provider health from runtime-diagnostics for verdict computation
  // ---------------------------------------------------------------------------
  let providerHealth: Record<string, string> = { openai: "unknown", anthropic: "unknown", gemini: "unknown" };
  let deployMeta: Record<string, unknown> = {};
  try {
    let adminJar: CookieJar;
    if (state.adminCookies && Object.keys(state.adminCookies).length > 0) {
      adminJar = CookieJar.deserialize(state.adminCookies);
    } else {
      const auth = await adminLogin();
      adminJar = auth.jar;
    }
    const diagResp = await http(adminJar, "GET", "/api/admin/runtime-diagnostics", undefined, true);
    if (diagResp.status === 200 && diagResp.json) {
      providerHealth = diagResp.json.providerHealth ?? providerHealth;
      deployMeta = diagResp.json;
    }
  } catch (e: any) {
    console.warn(`[report] runtime-diagnostics fetch failed: ${e?.message} — provider health unknown`);
  }

  const anthropicAvailable = providerHealth.anthropic === "available";
  const geminiAvailable = providerHealth.gemini === "available";
  const multiProviderAvailable = anthropicAvailable || geminiAvailable;

  // ---------------------------------------------------------------------------
  // Certified-rate and governance-cluster checks (non-blocking REVIEW_REQUIRED)
  // ---------------------------------------------------------------------------
  const certifiedCount = state.sessions.filter(s => s.publicationState === "certified").length;
  const certifiedRateBelowThreshold = certifiedCount < 10; // <10/15 → REVIEW_REQUIRED per spec

  // ---------------------------------------------------------------------------
  // Governance cluster detection — from available stored session fields.
  // Note: routeProfile/reasonCode/prompt-class fields not captured in state;
  // those checks are documented as requiring extended harness instrumentation.
  // ---------------------------------------------------------------------------

  // C1: Non-governance withheld cluster — withheld sessions where finalStatus
  // is NOT knowledge_gap (pure governance). ≥3 indicates a routing/system issue.
  const withheldNonKgSessions = state.sessions.filter(
    s => s.publicationState === "withheld" && s.finalStatus !== "knowledge_gap",
  );
  const withheldNonKgCluster = withheldNonKgSessions.length >= 3;

  // C2: Same-finalStatus concentration — ≥5 sessions with identical non-successful
  // terminal status (e.g., knowledge_gap, hardlocked, failed) indicates systemic issue.
  const nonSuccessStatusCounts: Record<string, number> = {};
  for (const s of state.sessions) {
    const st = s.finalStatus ?? "unknown";
    if (!["completed", "completed_with_errors"].includes(st)) {
      nonSuccessStatusCounts[st] = (nonSuccessStatusCounts[st] ?? 0) + 1;
    }
  }
  const statusConcentrationHit = Object.values(nonSuccessStatusCounts).some(n => n >= 5);
  const statusConcentrationDetail = statusConcentrationHit
    ? `≥5 sessions share same non-successful terminal status: ${Object.entries(nonSuccessStatusCounts).filter(([,n]) => n >= 5).map(([s,n]) => `${s}×${n}`).join(", ")}`
    : null;

  // C3: Minimal-output advisory cluster — ≥3 advisory sessions with output < 300 chars
  // signals potential canonical-shell-absent or structural failure under advisory wrapping.
  const minimalAdvisorySessions = state.sessions.filter(
    s => s.publicationState === "advisory" && (s.output?.trim().length ?? 0) < 300,
  );
  const minimalAdvisoryCluster = minimalAdvisorySessions.length >= 3;

  const governanceClusterHit = withheldNonKgCluster || statusConcentrationHit || minimalAdvisoryCluster;
  const governanceClusterDetail = [
    withheldNonKgCluster ? `withheld-non-kg=${withheldNonKgSessions.length}≥3` : null,
    statusConcentrationDetail,
    minimalAdvisoryCluster ? `minimal-advisory=${minimalAdvisorySessions.length}≥3 (outLen<300)` : null,
  ].filter(Boolean).join("; ");

  // ---------------------------------------------------------------------------
  // Multi-provider: PASS_MULTI_PROVIDER requires at least one session actually
  // observed using a non-OpenAI provider. Availability from runtime-diagnostics
  // is insufficient — the provider must appear in submitted session records.
  // ---------------------------------------------------------------------------
  const multiProviderObserved = state.sessions.some(
    s => s.providerUsed && s.providerUsed !== "openai" && s.providerUsed !== "unknown",
  );

  // ---------------------------------------------------------------------------
  // Compute exact verdict label per task #1690 spec
  // ---------------------------------------------------------------------------
  let verdict: string;
  let verdictDetail: string;

  if (state.earlyStop) {
    verdict = "LIVE RELEASE-CANDIDATE VALIDATION: FAIL";
    verdictDetail = `Early stop: ${state.earlyStop}`;
  } else if (!allHardPass) {
    verdict = "LIVE RELEASE-CANDIDATE VALIDATION: FAIL";
    verdictDetail = `${failedCriteria.length} hard criteria failed: ${Object.entries(criteria).filter(([,v]) => !v.pass).map(([k]) => k).join(", ")}`;
  } else if (governanceClusterHit) {
    verdict = "LIVE RELEASE-CANDIDATE VALIDATION: REVIEW_REQUIRED";
    verdictDetail = `Governance cluster threshold hit: ${governanceClusterDetail}. All 8 hard criteria passed.`;
  } else if (certifiedRateBelowThreshold) {
    verdict = "LIVE RELEASE-CANDIDATE VALIDATION: REVIEW_REQUIRED";
    verdictDetail = `Certified rate ${certifiedCount}/15 < 10/15 threshold. All 8 hard criteria passed. No governance cluster. All advisory outputs AVAILABLE.`;
  } else if (multiProviderObserved) {
    verdict = "LIVE RELEASE-CANDIDATE VALIDATION: PASS_MULTI_PROVIDER";
    verdictDetail = `All 8 criteria passed. Certified ${certifiedCount}/15 ≥ 10. Multi-provider sessions observed in this run.`;
  } else {
    verdict = "LIVE RELEASE-CANDIDATE VALIDATION: PASS_OPENAI_ONLY";
    verdictDetail = `All 8 criteria passed. Certified ${certifiedCount}/15 ≥ 10. All sessions used OpenAI (Anthropic/Gemini providers not observed in this run).`;
  }

  const providerStr = [
    providerHealth.openai === "available" ? "OpenAI=available" : `OpenAI=${providerHealth.openai}`,
    providerHealth.anthropic === "available" ? "Anthropic=available" : `Anthropic=${providerHealth.anthropic}`,
    providerHealth.gemini === "available" ? "Gemini=available" : `Gemini=${providerHealth.gemini}`,
  ].join(", ");

  const lines: string[] = [];
  lines.push(`# Live Production Smoke Test — 15 Prompts (Release-Candidate Validation)`);
  lines.push(`## Task #1690 — Post-Fix Smoke Test`);
  lines.push(``);
  lines.push(`| Field | Value |`);
  lines.push(`|---|---|`);
  lines.push(`| Environment | ${state.baseUrl} |`);
  lines.push(`| Provider State | ${providerStr} |`);
  lines.push(`| Started | ${state.runStartedAt} |`);
  lines.push(`| Completed | ${state.runCompletedAt ?? "n/a (early stop or in-progress)"} |`);
  lines.push(`| Harness | run-task1684-smoke-test.ts v3.0 (Task #1690 — parallel submission, QA-1690 labels) |`);
  lines.push(`| Post-fix context | phases 19-22 removed from domain hard-exclusion + enforcement_coverage_ratio domain-excluded exemption + migration 0058 |`);
  lines.push(`| Git SHA | ${(deployMeta as any).gitSha ?? "n/a"} |`);
  lines.push(`| Migration Latest | ${(deployMeta as any).migrationLatest ?? "n/a"} |`);
  lines.push(`| Migration Count | ${(deployMeta as any).migrationCount ?? "n/a"} |`);
  lines.push(`| constraint0057Validated | ${(deployMeta as any).constraint0057Validated ?? "n/a"} |`);
  lines.push(``);
  lines.push(`## Final Verdict: ${verdict}`);
  lines.push(``);
  lines.push(`> ${verdictDetail}`);
  lines.push(``);
  lines.push(`## Publication Distribution`);
  lines.push(``);
  lines.push(`| State | Count |`);
  lines.push(`|---|---|`);
  lines.push(`| certified | ${certifiedCount} |`);
  lines.push(`| advisory | ${state.sessions.filter(s => s.publicationState === "advisory").length} |`);
  lines.push(`| withheld | ${state.sessions.filter(s => s.publicationState === "withheld").length} |`);
  lines.push(`| failed | ${state.sessions.filter(s => s.publicationState === "failed").length} |`);
  lines.push(`| NULL | ${state.sessions.filter(s => s.publicationState === null || s.publicationState === undefined).length} |`);
  lines.push(`| **advisory or certified** | **${state.sessions.filter(s => s.publicationState === "advisory" || s.publicationState === "certified").length}/15** |`);
  lines.push(``);
  lines.push(`## Certified Rate`);
  lines.push(``);
  lines.push(`- Certified: ${certifiedCount}/15 (threshold: 10/15)`);
  lines.push(`- Certified rate below threshold: ${certifiedRateBelowThreshold ? "YES → REVIEW_REQUIRED flag" : "NO"}`);
  lines.push(``);
  lines.push(`## Governance Cluster Detection`);
  lines.push(``);
  lines.push(`| Check | Threshold | Count | Hit |`);
  lines.push(`|---|---|---|---|`);
  lines.push(`| Non-governance withheld (finalStatus ≠ knowledge_gap) | ≥3 | ${withheldNonKgSessions.length} | ${withheldNonKgCluster ? "⚠️ YES" : "no"} |`);
  lines.push(`| Same non-successful terminal status concentration | ≥5 same status | ${Object.values(nonSuccessStatusCounts).length > 0 ? JSON.stringify(nonSuccessStatusCounts) : "n/a"} | ${statusConcentrationHit ? "⚠️ YES" : "no"} |`);
  lines.push(`| Minimal-output advisory sessions (outLen < 300 chars) | ≥3 | ${minimalAdvisorySessions.length} | ${minimalAdvisoryCluster ? "⚠️ YES" : "no"} |`);
  lines.push(`| **Governance cluster overall** | any threshold hit | — | **${governanceClusterHit ? "⚠️ REVIEW_REQUIRED" : "CLEAR"}** |`);
  lines.push(``);
  lines.push(`> **Note**: routeProfile/reasonCode/prompt-class concentration checks require extended harness instrumentation (fields not currently captured in session state). These can be added in a future harness version if routeProfile clustering becomes a concern.`);
  lines.push(``);

  lines.push(`## 15-Prompt Summary`);
  lines.push(``);
  lines.push(`| # | Prompt (truncated) | Session ID | Status | Publication | Pub Source | Output Class | Leak |`);
  lines.push(`|---|---|---|---|---|---|---|---|`);
  for (const r of state.sessions) {
    const prompt60 = r.body.slice(0, 60).replace(/\|/g, "\\|") + "…";
    // Task #1686: use actual publicationState ONLY — do NOT fall back to finalStatus
    const pub = r.publicationState ?? "NULL";
    const pubSrc = r.pubStateSource ?? "none";
    const outClass = r.outputClassification ?? "?";
    const leak = r.protocolLeakDetected ? "YES ⚠️" : "no";
    lines.push(`| P${r.idx} | ${prompt60} | ${r.sessionId ?? "?"} | ${r.finalStatus ?? "?"} | ${pub} | ${pubSrc} | ${outClass} | ${leak} |`);
  }
  lines.push(``);

  lines.push(`## Acceptance Criteria`);
  lines.push(``);
  lines.push(`| Criterion | Result | Detail |`);
  lines.push(`|---|---|---|`);
  for (const [key, val] of Object.entries(criteria)) {
    lines.push(`| ${key} | ${val.pass ? "✅ PASS" : "❌ FAIL"} | ${val.detail} |`);
  }
  lines.push(``);

  if (state.earlyStop) {
    lines.push(`## Early Stop Notice`);
    lines.push(``);
    lines.push(`> **HARNESS STOPPED EARLY**: ${state.earlyStop}`);
    lines.push(``);
  }

  lines.push(`## Per-Prompt Results`);
  lines.push(``);
  for (const r of state.sessions) {
    lines.push(`---`);
    lines.push(``);
    lines.push(`### P${r.idx}`);
    lines.push(``);
    lines.push(`**Prompt:**`);
    lines.push(``);
    lines.push(`> ${r.body}`);
    lines.push(``);
    lines.push(`| Field | Value |`);
    lines.push(`|---|---|`);
    lines.push(`| Session ID | ${r.sessionId ?? "n/a"} |`);
    lines.push(`| Started | ${r.startedAt ?? "n/a"} |`);
    lines.push(`| Completed | ${r.completedAt ?? "n/a"} |`);
    lines.push(`| Runtime | ${r.runtimeDurationS ?? "?"}s |`);
    lines.push(`| Provider | openai |`);
    lines.push(`| Final Status | ${r.finalStatus ?? "?"} |`);
    lines.push(`| Publication State | ${r.publicationState ?? "NULL"} (source: ${r.pubStateSource ?? "none"}) |`);
    lines.push(`| Route Family | ${r.routeFamily ?? "?"} |`);
    lines.push(`| Admin Content HTTP | ${r.adminContentStatus ?? "?"} |`);
    lines.push(`| Output Classification | ${r.outputClassification ?? "?"} |`);
    lines.push(`| Protocol Leak | ${r.protocolLeakDetected ? `YES — ${r.leakageTerms?.join(", ")}` : "no"} |`);
    if (r.error) lines.push(`| Error | ${r.error} |`);
    lines.push(``);

    if (r.outputClassification === "OUTPUT_AVAILABLE" && r.output && r.output.trim().length > 0) {
      lines.push(`**Output:**`);
      lines.push(``);
      lines.push(r.output);
      lines.push(``);
    } else if (r.outputClassification === "WITHHELD_OUTPUT") {
      lines.push(`**Output:** *withheld — no public output delivered (expected for withheld sessions)*`);
      lines.push(``);
    } else if (r.outputClassification === "OUTPUT_FETCH_UNAVAILABLE") {
      lines.push(`**Output:** *FETCH_UNAVAILABLE — admin content endpoint was non-200; output may exist in DB*`);
      lines.push(``);
    } else if (r.outputClassification === "TRUE_EMPTY_OUTPUT") {
      lines.push(`**Output:** *TRUE_EMPTY — content endpoint returned 200 but output was empty (potential output persistence bug)*`);
      lines.push(``);
    } else if (!r.sessionId) {
      lines.push(`**Output:** *session not submitted — ${r.error ?? "unknown error"}*`);
      lines.push(``);
    } else {
      lines.push(`**Output:** *${r.outputClassification ?? "unknown classification"}*`);
      lines.push(``);
    }
  }

  lines.push(`---`);
  lines.push(`*Generated by run-task1684-smoke-test.ts v3.0 (Task #1690) at ${new Date().toISOString()}*`);

  const md = lines.join("\n");
  const combinedPath = "reports/smoke-test-15-prompt-COMBINED.md";
  await fs.writeFile(combinedPath, md);
  console.log(`[report] Written: ${combinedPath}`);
  console.log(`[report] Verdict: ${verdict}`);

  // Console summary
  console.log("\n── Summary ──────────────────────────────────────────────");
  for (const r of state.sessions) {
    console.log(
      `P${String(r.idx).padStart(2)} sid=${String(r.sessionId ?? "?").padEnd(6)} pub=${String(r.publicationState ?? "NULL").padEnd(12)}(${(r.pubStateSource ?? "none").padEnd(7)}) status=${String(r.finalStatus ?? "?").padEnd(22)} outClass=${String(r.outputClassification ?? "?").padEnd(24)} contentHttp=${r.adminContentStatus ?? "?"} leak=${r.protocolLeakDetected ? "YES" : "no"}`,
    );
  }
  console.log("\n── Acceptance Criteria ───────────────────────────────────");
  for (const [k, v] of Object.entries(criteria)) {
    console.log(`  ${v.pass ? "PASS" : "FAIL"} ${k}: ${v.detail}`);
  }
  console.log(`\n  OVERALL: ${allHardPass && !state.earlyStop ? "PASS" : "FAIL"}`);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
const cmd = process.argv[2];
if (cmd === "submit") {
  phaseSubmit().catch(e => { console.error(e); process.exit(1); });
} else if (cmd === "poll") {
  phasePoll().catch(e => { console.error(e); process.exit(1); });
} else if (cmd === "report") {
  phaseReport().catch(e => { console.error(e); process.exit(1); });
} else {
  console.error("Usage: npx tsx scripts/qa/run-task1684-smoke-test.ts <submit|poll|report>");
  process.exit(2);
}
