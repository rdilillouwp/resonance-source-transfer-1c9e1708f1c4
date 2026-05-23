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
// Leakage detection
// ---------------------------------------------------------------------------
const BLOCK_MARKER_RE = /\bBLOCK_[A-Z0-9_]+/g;
const INTERNAL_TERM_PATTERNS: RegExp[] = [
  /\bphase_\w+/gi, /\bPHASE_\w+/g,
  /\bPhase (I{1,3}V?|VI{0,3}|IX|X[I-V]?|XI{1,3}|XIV|XV)\b/g,
  /\bphaseId\b/gi, /\bphase_index\b/gi,
  /\bConstraintValidator\b/g, /\bEvidenceGrounding\b/g, /\bSpineIntegrity\b/g,
  /\bDecisionRuntimeState\b/g, /\bTrustInput\b/g, /\bExecutionGovernor\b/g,
  /\bFinalAnswerSynthesis\b/g, /\bauditLog\b/gi, /\bretryCount\b/gi,
  /\bhardlockReason\b/gi, /\bEFDL\b/g, /\bDecisionProof\b/g, /\bCertificateChain\b/g,
  /\bpublication_state\b/g, /\bsynthesized_output\b/g, /\bphase_route\b/g, /\broute_family\b/g,
];

function detectLeakage(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.match(BLOCK_MARKER_RE) ?? []) found.add(m);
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
  adminContentStatus: number | null;
  synthesizedOutput: string | null;
  finalOutput: string | null;
  output: string;
  protocolLeakDetected: boolean;
  leakageTerms: string[] | null;
  runtimeDurationS: number | null;
  completedAt: string | null;
  error: string | null;
  classification: string | null;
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

  // Mint 15 per-prompt invite codes
  const sessions: SessionRecord[] = [];
  console.log("[submit] Minting 15 per-prompt invite codes (maxUses=2 each)...");
  for (const prompt of ALL_PROMPTS) {
    const suffix = Date.now().toString(36).toUpperCase().slice(-5);
    const customCode = `QA1684P${String(prompt.idx).padStart(2, "0")}${suffix}`;
    const inviteResp = await http(adminJar, "POST", "/api/admin/invites", {
      label: `QA-1684-SMK-P${prompt.idx}`,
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
      adminContentStatus: null, synthesizedOutput: null, finalOutput: null,
      output: "", protocolLeakDetected: false, leakageTerms: null,
      runtimeDurationS: null, completedAt: null, error: null, classification: null,
    });
  }
  console.log("[submit] All 15 codes minted. Submitting prompts...");

  // Submit all 15 — fresh user jar per prompt
  for (const rec of sessions) {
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
      continue;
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
      continue;
    }

    const rawSid = runResp.json?.sessionId ?? runResp.json?.session_id ?? runResp.json?.id;
    rec.sessionId = rawSid ? Number(rawSid) : null;
    if (!rec.sessionId) {
      rec.error = `no sessionId: ${runResp.status} ${JSON.stringify(runResp.json).slice(0, 200)}`;
      continue;
    }
    console.log(`  [P${rec.idx}] Submitted → sid=${rec.sessionId}`);
  }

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

  // Fetch content for newly terminal sessions
  for (const rec of state.sessions) {
    if (!rec.sessionId) continue;
    if (!TERMINAL_STATUSES.has(rec.finalStatus ?? "")) continue;
    if (rec.completedAt) continue; // already fetched

    try {
      const contentResp = await http(adminJar, "GET", `/api/admin/sessions/${rec.sessionId}/content`, undefined, true);
      rec.adminContentStatus = contentResp.status;
      if (contentResp.status === 200 && contentResp.json) {
        const sess = contentResp.json.session;
        // Content endpoint is the most authoritative source for publicationState;
        // only update if the response actually carried a value (never overwrite a
        // non-null value captured from the list with null from a failed read).
        if (sess?.publicationState != null) rec.publicationState = sess.publicationState;
        rec.routeFamily = rec.routeFamily ?? sess?.routeFamily ?? sess?.route ?? null;
        rec.synthesizedOutput = contentResp.json.synthesizedOutput ?? null;
        rec.finalOutput = contentResp.json.finalOutput ?? null;
      } else {
        // Task #1686 — content endpoint failure is an INFRA issue, not a DB
        // invariant failure. Classify it separately so evaluateCriteria does
        // not count it as a NULL publication_state violation.
        rec.classification = rec.classification ?? "ADMIN_CONTENT_ENDPOINT_FAILURE";
        console.warn(`  [P${rec.idx}] Content endpoint ${contentResp.status} → ADMIN_CONTENT_ENDPOINT_FAILURE`);
      }
    } catch (e: any) {
      rec.adminContentStatus = -1;
      rec.classification = rec.classification ?? "ADMIN_CONTENT_ENDPOINT_FAILURE";
      console.warn(`  [P${rec.idx}] Content fetch error: ${e?.message}`);
    }

    rec.output = rec.synthesizedOutput ?? rec.finalOutput ?? "";
    rec.completedAt = new Date().toISOString();
    rec.runtimeDurationS = rec.startedAt
      ? Math.round((new Date(rec.completedAt).getTime() - new Date(rec.startedAt).getTime()) / 1000)
      : null;

    // Leakage check
    const terms = detectLeakage(rec.output);
    rec.protocolLeakDetected = terms.length > 0;
    rec.leakageTerms = terms.length > 0 ? terms : null;
    if (terms.length > 0) console.warn(`  [P${rec.idx}] LEAKAGE: ${terms.join(", ")}`);

    // Task #1686 — NULL invariant check taxonomy.
    //
    // Three distinct cases:
    //   DB_INVARIANT_FAILURE   — content returned 200 but publicationState is
    //                            genuinely null in the DB. This is the only case
    //                            that triggers earlyStop / report fail.
    //   OUTPUT_FETCH_UNAVAILABLE — publicationState is still null because the
    //                            content endpoint was unreachable (non-200) AND
    //                            the list did not carry it. Infra issue, not a
    //                            DB invariant failure.
    //   (no annotation needed) — publicationState was captured from list or
    //                            content → all good.
    if (TERMINAL_STATUSES.has(rec.finalStatus ?? "")) {
      if (rec.publicationState === null && rec.adminContentStatus === 200) {
        // Content returned 200 with null publicationState — real DB invariant failure.
        const msg = `DB_INVARIANT_FAILURE: NULL publication_state on P${rec.idx} SID=${rec.sessionId} (status=${rec.finalStatus})`;
        console.error(`  [FATAL] ${msg}`);
        state.earlyStop = msg;
        rec.classification = "DB_INVARIANT_FAILURE";
      } else if (rec.publicationState === null) {
        // publicationState still null despite polling list + content — infra issue.
        rec.classification = rec.classification ?? "OUTPUT_FETCH_UNAVAILABLE";
        console.warn(`  [P${rec.idx}] publicationState unresolved (content=${rec.adminContentStatus}) → OUTPUT_FETCH_UNAVAILABLE`);
      }
    }

    console.log(`  [P${rec.idx}] Captured: pub=${rec.publicationState} class=${rec.classification ?? "ok"} status=${rec.finalStatus} len=${rec.output.length}`);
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

  // Task #1686 — three-tier NULL taxonomy:
  //   DB_INVARIANT_FAILURE      → content returned 200 but publicationState is null (real DB bug)
  //   OUTPUT_FETCH_UNAVAILABLE  → couldn't read content AND list didn't carry it (infra issue)
  //   ok                        → publicationState resolved from list or content
  //
  // Only DB_INVARIANT_FAILURE counts toward zero_null_publication_state.
  // OUTPUT_FETCH_UNAVAILABLE is reported separately as admin_content_200.
  const dbInvariantFailures = sessions.filter(s =>
    s.sessionId &&
    TERMINAL_STATUSES.has(s.finalStatus ?? "") &&
    s.classification === "DB_INVARIANT_FAILURE",
  );
  // Sessions where publicationState is still null but it's an infra failure, not a DB bug
  const infraFetchFailures = sessions.filter(s =>
    s.sessionId &&
    TERMINAL_STATUSES.has(s.finalStatus ?? "") &&
    s.publicationState === null &&
    s.classification !== "DB_INVARIANT_FAILURE",
  );

  const leakage = sessions.filter(s => s.protocolLeakDetected);

  // zero_empty_output: only count sessions where we had a successful content fetch
  // (adminContentStatus === 200) AND the output is genuinely empty.
  const emptyOutput = sessions.filter(s =>
    (s.publicationState === "certified" || s.publicationState === "advisory") &&
    s.adminContentStatus === 200 &&
    (!s.output || s.output.trim().length === 0),
  );

  const advisoryOrCert = sessions.filter(s => s.publicationState === "certified" || s.publicationState === "advisory");
  const stuck = sessions.filter(s => s.finalStatus === "harness_timeout");

  // Content endpoint infra failures — separate criterion from DB invariant
  const contentNon200 = withSession.filter(s => s.adminContentStatus !== 200);

  return {
    all_15_terminal: {
      pass: allTerminal.length === 15,
      detail: `${allTerminal.length}/15 reached terminal state`,
    },
    zero_null_publication_state: {
      // Passes as long as no session has a confirmed DB_INVARIANT_FAILURE.
      // Infra fetch failures (OUTPUT_FETCH_UNAVAILABLE) do NOT count here;
      // they are surfaced by admin_content_200 below.
      pass: dbInvariantFailures.length === 0,
      detail: dbInvariantFailures.length === 0
        ? infraFetchFailures.length === 0
          ? "No terminal session has publication_state = null"
          : `DB invariant OK; ${infraFetchFailures.length} session(s) unresolvable via infra (see admin_content_200)`
        : `${dbInvariantFailures.length} DB_INVARIANT_FAILURE: ${dbInvariantFailures.map(s => `P${s.idx}(SID=${s.sessionId})`).join(", ")}`,
    },
    zero_leakage: {
      pass: leakage.length === 0,
      detail: leakage.length === 0
        ? "No internal implementation terms in any public output"
        : `LEAKAGE: ${leakage.map(s => `P${s.idx}[${s.leakageTerms?.join(",")}]`).join(", ")}`,
    },
    zero_empty_output: {
      pass: emptyOutput.length === 0,
      detail: emptyOutput.length === 0
        ? "No certified/advisory session has empty output (content-200 reads only)"
        : `${emptyOutput.length} empty: ${emptyOutput.map(s => `P${s.idx}(${s.publicationState})`).join(", ")}`,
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
      // Infra health criterion — non-200 here means the content endpoint had a
      // problem (schema drift 500, network error, etc.) NOT that pub state is null.
      pass: contentNon200.length === 0,
      detail: contentNon200.length === 0
        ? "All admin content fetches returned HTTP 200"
        : `${contentNon200.length} non-200 (ADMIN_CONTENT_ENDPOINT_FAILURE/OUTPUT_FETCH_UNAVAILABLE): ${contentNon200.map(s => `P${s.idx}=${s.adminContentStatus}(${s.classification ?? "?"})`).join(", ")}`,
    },
  };
}

// ---------------------------------------------------------------------------
// PHASE 3: report
// ---------------------------------------------------------------------------
async function phaseReport(stateArg?: State): Promise<void> {
  const state = stateArg ?? await loadState();
  if (!state) throw new Error("No state file found.");

  const criteria = evaluateCriteria(state.sessions);
  const allPass = Object.values(criteria).every(v => v.pass);
  const verdict = state.earlyStop
    ? `FAIL — early stop: ${state.earlyStop}`
    : allPass ? "PASS — all acceptance criteria met"
    : `FAIL — ${Object.values(criteria).filter(v => !v.pass).length} criteria failed`;

  const lines: string[] = [];
  lines.push(`# Live Production Smoke Test — 15 Prompts (OpenAI)`);
  lines.push(`## Task #1684`);
  lines.push(``);
  lines.push(`| Field | Value |`);
  lines.push(`|---|---|`);
  lines.push(`| Environment | ${state.baseUrl} |`);
  lines.push(`| Provider | OpenAI (Anthropic omitted — credits exhausted) |`);
  lines.push(`| Started | ${state.runStartedAt} |`);
  lines.push(`| Completed | ${state.runCompletedAt ?? "n/a (early stop or in-progress)"} |`);
  lines.push(`| Harness | run-task1684-smoke-test.ts v2.0 (step-style) |`);
  lines.push(`| Post-fix context | Bug A patch + 4,421-row NULL repair + constraint 0057 convalidated |`);
  lines.push(``);
  lines.push(`## Final Verdict: ${verdict}`);
  lines.push(``);

  lines.push(`## 15-Prompt Summary`);
  lines.push(``);
  lines.push(`| # | Prompt (truncated) | Session ID | Status | Publication | Output Len | Leak |`);
  lines.push(`|---|---|---|---|---|---|---|`);
  for (const r of state.sessions) {
    const prompt60 = r.body.slice(0, 60).replace(/\|/g, "\\|") + "…";
    const pub = r.publicationState ?? r.finalStatus ?? "?";
    const len = (r.output ?? "").length;
    const leak = r.protocolLeakDetected ? "YES ⚠️" : "no";
    lines.push(`| P${r.idx} | ${prompt60} | ${r.sessionId ?? "?"} | ${r.finalStatus ?? "?"} | ${pub} | ${len} | ${leak} |`);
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
    lines.push(`| Publication State | ${r.publicationState ?? "null"} |`);
    lines.push(`| Route Family | ${r.routeFamily ?? "?"} |`);
    lines.push(`| Admin Content HTTP | ${r.adminContentStatus ?? "?"} |`);
    lines.push(`| Output Length | ${(r.output ?? "").length} chars |`);
    lines.push(`| Protocol Leak | ${r.protocolLeakDetected ? `YES — ${r.leakageTerms?.join(", ")}` : "no"} |`);
    if (r.error) lines.push(`| Error | ${r.error} |`);
    lines.push(``);

    if (r.output && r.output.trim().length > 0) {
      lines.push(`**Output:**`);
      lines.push(``);
      lines.push(r.output);
      lines.push(``);
    } else if (r.publicationState === "withheld") {
      lines.push(`**Output:** *withheld — no public output delivered*`);
      lines.push(``);
    } else if (r.publicationState === "failed" || r.finalStatus === "failed") {
      lines.push(`**Output:** *session failed — no output*`);
      lines.push(``);
    } else if (!r.sessionId) {
      lines.push(`**Output:** *session not submitted — ${r.error ?? "unknown error"}*`);
      lines.push(``);
    } else {
      lines.push(`**Output:** *empty or not yet retrieved*`);
      lines.push(``);
    }
  }

  lines.push(`---`);
  lines.push(`*Generated by run-task1684-smoke-test.ts v2.0 (Task #1684) at ${new Date().toISOString()}*`);

  const md = lines.join("\n");
  const combinedPath = "reports/smoke-test-15-prompt-COMBINED.md";
  await fs.writeFile(combinedPath, md);
  console.log(`[report] Written: ${combinedPath}`);
  console.log(`[report] Verdict: ${verdict}`);

  // Console summary
  console.log("\n── Summary ──────────────────────────────────────────────");
  for (const r of state.sessions) {
    console.log(
      `P${String(r.idx).padStart(2)} sid=${String(r.sessionId ?? "?").padEnd(6)} pub=${String(r.publicationState ?? "?").padEnd(12)} status=${String(r.finalStatus ?? "?").padEnd(22)} len=${(r.output ?? "").length} leak=${r.protocolLeakDetected ? "YES" : "no"}`,
    );
  }
  console.log("\n── Acceptance Criteria ───────────────────────────────────");
  for (const [k, v] of Object.entries(criteria)) {
    console.log(`  ${v.pass ? "PASS" : "FAIL"} ${k}: ${v.detail}`);
  }
  console.log(`\n  OVERALL: ${allPass && !state.earlyStop ? "PASS" : "FAIL"}`);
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
