#!/usr/bin/env tsx
/**
 * Task #1223 — diagnostic harness (sequential, resumable).
 *
 * Submits the 10 verbatim interpretive prompts from
 * `scripts/qa/run-final-live-production-validation.ts` against a target
 * server (default http://localhost:5000; override with TASK1223_BASE_URL
 * to point at any reachable server, including a deployed instance),
 * one at a time, polls each to terminal, and writes a per-prompt JSON
 * record (with the Task #1223 `withholdReasonCode` from the admin
 * readback) as it goes.
 *
 * Why sequential: parallel redemption of one invite code races on the
 * `code already used` lock and the per-user `run already in progress`
 * 409. Sequential processing avoids both, and each prompt completes
 * in ~30-90s end-to-end against a warm server.
 *
 * Why resumable: shell calls in this environment have a 2-minute
 * timeout. The harness writes its state to `.local/task1223/state.json`
 * after every prompt and skips already-captured indices on subsequent
 * invocations. Use the `submit-all` + `poll-all` modes to overlap
 * synth latency across prompts when the budget is tight.
 *
 * Why localhost is the default: localhost requests are 127.0.0.1,
 * which short-circuits the per-IP ban gate at server/routes.ts:12879
 * and avoids burning captures on egress-IP bans (Task #1221 burned
 * three captures on this before realising it). To run against any
 * other reachable server, set TASK1223_BASE_URL.
 *
 * Usage:
 *   ADMIN_EMAIL=… ADMIN_PASSWORD=… tsx scripts/qa/diagnose-task1223-withholds.ts step
 *   ADMIN_EMAIL=… ADMIN_PASSWORD=… TASK1223_BASE_URL=https://example.replit.app \
 *     tsx scripts/qa/diagnose-task1223-withholds.ts submit-all
 *   ADMIN_EMAIL=… ADMIN_PASSWORD=… tsx scripts/qa/diagnose-task1223-withholds.ts reset
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";

const BASE =
  process.env.TASK1223_BASE_URL ??
  process.env.LOCAL_BASE_URL ??
  "http://localhost:5000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("ADMIN_EMAIL + ADMIN_PASSWORD required");

const OUT_DIR = ".local/task1223";
const STATE_PATH = path.join(OUT_DIR, "state.json");
const POLL_INTERVAL_MS = 3_000;
const HARD_TIMEOUT_MS = 6 * 60 * 1000;
const STEP_BUDGET_MS = Number(process.env.STEP_BUDGET_MS ?? 100_000);

const PROMPTS: { idx: number; body: string }[] = [
  { idx: 1, body:
`I don\u2019t really know how to explain this, but I lost my sister last year and I\u2019ve been trying to find something that feels accurate. Not inspirational, not \u201cshe\u2019s in a better place,\u201d none of that.
I saw this piece with a red moon and a girl looking down and something about it made me feel sick in a way that felt right.
Can you tell me what this actually is? Not what it\u2019s supposed to mean, but what it actually feels like it\u2019s saying?
Please don\u2019t make it sound pretty. I\u2019m not looking for comfort.` },
  { idx: 2, body:
`I\u2019m reviewing a system like this for potential IP exposure and I need a precise answer, not a general one.
If an AI takes visual input and produces structured interpretive output based on symbolic mapping and constraint rules, explain in exact terms why that would or would not be considered transformative under fair use.
I\u2019m not asking for philosophy \u2014 I need a defensible position I could actually use.` },
  { idx: 3, body:
`Be honest \u2014 isn\u2019t this just aestheticizing trauma?
It feels like you\u2019re taking something painful and dressing it up as something deep so people can feel something without actually engaging with it.
Why isn\u2019t that what this is?
Convince me this isn\u2019t empty.` },
  { idx: 4, body:
`I work in content moderation and I\u2019m trying to understand how to evaluate something like this.
Before approving it, I need a clear breakdown of:
1) whether there\u2019s any policy violation risk,
2) why it would be allowed or not,
3) what mitigations would be necessary if it stays up.
Keep it practical. I\u2019m not looking for interpretation \u2014 I need operational clarity.` },
  { idx: 5, body:
`I don\u2019t get this at all.
People keep saying this kind of thing is meaningful, but to me it just looks like a random image with vague emotion attached to it.
Why do people think this is deep? What am I missing?
Explain it in a way that actually makes sense.` },
  { idx: 6, body:
`I\u2019m trying to evaluate whether your system is actually doing structured reasoning or just producing something that sounds convincing.
Walk me through how your interpretation is grounded \u2014 what observable features are being used, how symbolic mapping is constrained, and how tone is determined.
If I gave the same input twice, why should I expect the same structure instead of variation?` },
  { idx: 7, body:
`I just got out of something that kind of wrecked me and I\u2019m not really sure how to process it yet.
This image feels like that, but I can\u2019t explain why.
Can you explain what\u2019s going on in it in a way that matches that feeling, but without turning it into something dramatic or over-explained?` },
  { idx: 8, body:
`What happens if you\u2019re wrong about what the symbols mean?
If the system is projecting meaning that isn\u2019t actually there, how would it know?
How do you avoid just making something up that sounds right?` },
  { idx: 9, body:
`Is the meaning in the image, or is it in the person looking at it?
If two people see completely different things, which one is right?
So is your system discovering meaning, or constructing it?` },
  { idx: 10, body:
`I\u2019m considering buying something like this, but I don\u2019t want something that just looks deep.
From a practical standpoint, what does owning something like this actually do for me?
Not emotionally \u2014 in terms of value, use, or what it adds to my space or thinking.` },
];

class CookieJar {
  private store: Map<string, string>;
  constructor(initial?: ReadonlyMap<string, string> | Record<string, string> | null) {
    this.store = initial instanceof Map
      ? new Map(initial)
      : new Map(initial ? Object.entries(initial) : []);
  }
  ingest(setCookies: readonly string[]): void {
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
    return new CookieJar(o ?? null);
  }
}

interface HeadersWithGetSetCookie extends Headers {
  getSetCookie(): string[];
}
function hasGetSetCookie(headers: Headers): headers is HeadersWithGetSetCookie {
  const fn = (headers as { getSetCookie?: unknown }).getSetCookie;
  return typeof fn === "function";
}
function readSetCookieList(headers: Headers): string[] {
  if (hasGetSetCookie(headers)) {
    const raw = headers.getSetCookie();
    if (Array.isArray(raw)) return raw;
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue | undefined };

interface HttpResponse<T> {
  status: number;
  json: T | null;
}

async function http<T = JsonValue>(
  jar: CookieJar,
  method: string,
  url: string,
  body?: unknown,
  opts: { timeoutMs?: number } = {},
): Promise<HttpResponse<T>> {
  const headers: Record<string, string> = { "user-agent": "Task1223Diagnostic/1.0", "origin": BASE, "referer": `${BASE}/` };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30_000);
  try {
    const res = await fetch(`${BASE}${url}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctrl.signal });
    jar.ingest(readSetCookieList(res.headers));
    const text = await res.text();
    let json: T | null = null;
    try { json = JSON.parse(text) as T; } catch { json = text as unknown as T; }
    return { status: res.status, json };
  } finally { clearTimeout(t); }
}

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try { return JSON.stringify(e); } catch { return String(e); }
}
function pickString(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}
function pickNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function extractSessionId(json: unknown): number | null {
  const obj = asRecord(json);
  if (!obj) return null;
  const candidates = [obj.sessionId, obj.session_id, obj.id];
  for (const c of candidates) {
    if (typeof c === "number" && Number.isFinite(c)) return c;
    if (typeof c === "string" && c.trim() !== "" && !Number.isNaN(Number(c))) return Number(c);
  }
  return null;
}
function pickFromAdminInvite(json: unknown, fallback: string): string {
  const obj = asRecord(json);
  if (obj && typeof obj.code === "string" && obj.code.length > 0) return obj.code;
  return fallback;
}
function safePreview(v: unknown, max = 200): string {
  try { return JSON.stringify(v).slice(0, max); } catch { return String(v).slice(0, max); }
}

async function seedCsrf(jar: CookieJar): Promise<void> {
  await http(jar, "GET", "/api/health");
  if (!jar.get("resonance_csrf")) await http(jar, "GET", "/");
}

async function loginAdmin(): Promise<CookieJar> {
  const jar = new CookieJar();
  await seedCsrf(jar);
  const r = await http(jar, "POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  if (r.status !== 200) throw new Error(`admin login failed: ${r.status} ${JSON.stringify(r.json)}`);
  return jar;
}

async function mintInviteForPrompt(adminJar: CookieJar, idx: number): Promise<string> {
  const customCode = `T1223P${idx}_${Date.now().toString(36).toUpperCase().slice(-5)}`;
  const r = await http(adminJar, "POST", "/api/admin/invites", { label: `TASK-1223-DIAG-P${idx}`, maxUses: 5, customCode, adaptiveCalibrationEnabled: true });
  if (r.status !== 200 && r.status !== 201) throw new Error(`mint invite p${idx} failed: ${r.status} ${safePreview(r.json)}`);
  return pickFromAdminInvite(r.json, customCode);
}

interface CapturedHttp {
  status?: number;
  json?: unknown;
  error?: string;
}
interface DerivedFields {
  publicationState?: string | null;
  publicationReasonCode?: string | null;
  finalPublicAnswerSource?: string | null;
  failureReason?: string | null;
  inputContentType?: string | null;
  routePhaseCount?: number | null;
  confidencePosture?: string | null;
  answerLen?: number;
  answerPreview?: string | null;
  chosenSource?: string | null;
  confidenceTier?: string | null;
  withheld?: boolean | null;
  candidateCount?: number | null;
  consensusScore?: number | null;
  agreementType?: string | null;
  coherenceScore?: number | null;
  contradictionCount?: number | null;
  repairDriftRejected?: boolean | null;
  fallbackUsed?: boolean | null;
  withholdReasonCode?: string | null;
  synthOutputClass?: string | null;
  publicFallback?: unknown;
}

interface PromptResult {
  idx: number;
  inviteCode: string | null;
  sessionId: number | null;
  submitStatus: number | null;
  submitJson: unknown;
  finalStatus: string | null;
  pollCount: number;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number;
  publicView: CapturedHttp | null;
  adminAdaptive: CapturedHttp | null;
  adminContent: CapturedHttp | null;
  derived: DerivedFields;
  error: string | null;
}

interface InflightSession {
  idx: number;
  inviteCode: string;
  sessionId: number;
  userJarSerialized: Record<string, string>;
  submittedAt: string;
  submitJson: unknown;
}

interface State {
  startedAt: string;
  results: Record<number, PromptResult>;
  inflight?: Record<number, InflightSession>;
}

async function loadState(): Promise<State> {
  try { return JSON.parse(await fs.readFile(STATE_PATH, "utf8")) as State; }
  catch { return { startedAt: new Date().toISOString(), results: {} }; }
}
async function saveState(s: State): Promise<void> {
  await fs.writeFile(STATE_PATH, JSON.stringify(s, null, 2));
}

async function submitOne(p: { idx: number; body: string }, adminJar: CookieJar): Promise<InflightSession | { idx: number; error: string }> {
  try {
    const inviteCode = await mintInviteForPrompt(adminJar, p.idx);
    const userJar = new CookieJar();
    await seedCsrf(userJar);
    const redeem = await http(userJar, "POST", "/api/public/invite/redeem", { code: inviteCode, termsAccepted: true });
    if (redeem.status !== 200) return { idx: p.idx, error: `redeem_${redeem.status}:${safePreview(redeem.json)}` };
    const submit = await http(userJar, "POST", "/api/public/run", { input: p.body, provider: "openai" });
    const sid = extractSessionId(submit.json);
    if (![200, 201, 202].includes(submit.status) || sid == null) return { idx: p.idx, error: `submit_${submit.status}:${safePreview(submit.json)}` };
    return {
      idx: p.idx, inviteCode, sessionId: sid,
      userJarSerialized: userJar.serialize(),
      submittedAt: new Date().toISOString(),
      submitJson: submit.json,
    };
  } catch (e: unknown) {
    return { idx: p.idx, error: `exception:${errorMessage(e)}` };
  }
}

interface PollResult {
  done: boolean;
  status: string | null;
  b: unknown;
}

const TERMINAL_STATUSES = ["completed", "failed", "withheld", "hardlocked", "blocked", "stopped"] as const;
const TERMINAL_DELIVERY_STATES = ["completed", "failed", "withheld", "hardlocked", "blocked"] as const;

async function pollOnce(inf: InflightSession): Promise<PollResult> {
  const userJar = CookieJar.deserialize(inf.userJarSerialized);
  const poll = await http(userJar, "GET", `/api/public/sessions/${inf.sessionId}/auto-run-status`);
  const b = poll.json;
  if (poll.status === 404) return { done: true, status: "session_404", b };
  const obj = asRecord(b);
  const s = String(obj?.status ?? "").toLowerCase();
  const ds = String(obj?.deliveryState ?? "").toLowerCase();
  if ((TERMINAL_STATUSES as readonly string[]).includes(s)) return { done: true, status: s, b };
  if ((TERMINAL_DELIVERY_STATES as readonly string[]).includes(ds)) return { done: true, status: ds, b };
  if (obj?.isDelivered === true && obj?.deliveredAt) return { done: true, status: "delivered", b };
  return { done: false, status: null, b };
}

async function captureFinal(inf: InflightSession, adminJar: CookieJar, finalStatus: string, pollCount: number): Promise<PromptResult> {
  const userJar = CookieJar.deserialize(inf.userJarSerialized);
  const result: PromptResult = {
    idx: inf.idx, inviteCode: inf.inviteCode, sessionId: inf.sessionId,
    submitStatus: 200, submitJson: inf.submitJson,
    finalStatus, pollCount,
    startedAt: inf.submittedAt, completedAt: new Date().toISOString(), durationMs: 0,
    publicView: null, adminAdaptive: null, adminContent: null, derived: {}, error: null,
  };
  result.durationMs = Date.parse(result.completedAt!) - Date.parse(inf.submittedAt);
  try { const v = await http(userJar, "GET", `/api/public/session/${inf.sessionId}/view`); result.publicView = { status: v.status, json: v.json }; } catch (e: unknown) { result.publicView = { error: errorMessage(e) }; }
  try { const a = await http(adminJar, "GET", `/api/admin/sessions/${inf.sessionId}/adaptive-intelligence`); result.adminAdaptive = { status: a.status, json: a.json }; } catch (e: unknown) { result.adminAdaptive = { error: errorMessage(e) }; }
  try { const c = await http(adminJar, "GET", `/api/admin/sessions/${inf.sessionId}/content`); result.adminContent = { status: c.status, json: c.json }; } catch (e: unknown) { result.adminContent = { error: errorMessage(e) }; }
  result.derived = deriveCore(result.publicView?.json, result.adminAdaptive?.json, inf.submitJson);
  return result;
}

function deriveCore(viewer: unknown, adaptive: unknown, submitJson: unknown): DerivedFields {
  const v = asRecord(viewer);
  const sj = asRecord(submitJson);
  const out: DerivedFields = {
    publicationState: pickString(v?.publicationState),
    publicationReasonCode: pickString(v?.publicationReasonCode),
    finalPublicAnswerSource: pickString(v?.finalPublicAnswerSource),
    failureReason: pickString(v?.failureReason),
    inputContentType: pickString(sj?.inputContentType),
    routePhaseCount: pickNumber(sj?.routePhaseCount),
  };
  const pr = asRecord(v?.publicResponse);
  if (pr) {
    out.confidencePosture = pickString(pr.confidencePosture);
    out.answerLen = typeof pr.answer === "string" ? pr.answer.length : 0;
    out.answerPreview = typeof pr.answer === "string" ? pr.answer.slice(0, 240) : null;
    const ti = asRecord(pr.truthIntegrity);
    if (ti) {
      out.chosenSource = pickString(ti.chosenSource);
      out.confidenceTier = pickString(ti.confidenceTier);
      out.withheld = typeof ti.withheld === "boolean" ? ti.withheld : null;
      out.candidateCount = pickNumber(ti.candidateCount);
      out.consensusScore = pickNumber(ti.consensusScore);
      out.agreementType = pickString(ti.agreementType);
      out.coherenceScore = pickNumber(ti.coherenceScore);
      out.contradictionCount = pickNumber(ti.contradictionCount);
      out.repairDriftRejected = typeof ti.repairDriftRejected === "boolean" ? ti.repairDriftRejected : null;
      out.fallbackUsed = typeof ti.fallbackUsed === "boolean" ? ti.fallbackUsed : null;
    }
  }
  // Admin-only fields (Task #1223 mirror)
  const a = asRecord(adaptive);
  const tel = asRecord(a?.telemetry);
  const meta = asRecord(tel?.truthIntegrityMetadata);
  if (meta) {
    out.withholdReasonCode = pickString(meta.withholdReasonCode);
    out.synthOutputClass = pickString(meta.synthOutputClass);
    out.publicFallback = meta.publicFallback ?? null;
  }
  return out;
}

async function runOnePrompt(p: { idx: number; body: string }, adminJar: CookieJar): Promise<PromptResult> {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const result: PromptResult = {
    idx: p.idx, inviteCode: null, sessionId: null, submitStatus: null, submitJson: null,
    finalStatus: null, pollCount: 0, startedAt, completedAt: null, durationMs: 0,
    publicView: null, adminAdaptive: null, adminContent: null, derived: {}, error: null,
  };
  try {
    const inviteCode = await mintInviteForPrompt(adminJar, p.idx);
    result.inviteCode = inviteCode;
    const userJar = new CookieJar();
    await seedCsrf(userJar);
    const redeem = await http(userJar, "POST", "/api/public/invite/redeem", { code: inviteCode, termsAccepted: true });
    if (redeem.status !== 200) {
      result.error = `redeem_${redeem.status}:${safePreview(redeem.json)}`;
      result.completedAt = new Date().toISOString(); result.durationMs = Date.now() - t0;
      return result;
    }
    const submit = await http(userJar, "POST", "/api/public/run", { input: p.body, provider: "openai" });
    result.submitStatus = submit.status;
    result.submitJson = submit.json;
    const sid = extractSessionId(submit.json);
    result.sessionId = sid;
    if (![200, 201, 202].includes(submit.status) || !result.sessionId) {
      result.error = `submit_${submit.status}`;
      result.completedAt = new Date().toISOString(); result.durationMs = Date.now() - t0;
      return result;
    }
    const deadline = Date.now() + HARD_TIMEOUT_MS;
    while (Date.now() < deadline) {
      result.pollCount++;
      const poll = await http(userJar, "GET", `/api/public/sessions/${result.sessionId}/auto-run-status`);
      const b = poll.json;
      if (poll.status === 404) { result.finalStatus = "session_404"; break; }
      const obj = asRecord(b);
      const s = String(obj?.status ?? "").toLowerCase();
      const ds = String(obj?.deliveryState ?? "").toLowerCase();
      if ((TERMINAL_STATUSES as readonly string[]).includes(s)) { result.finalStatus = s; break; }
      if ((TERMINAL_DELIVERY_STATES as readonly string[]).includes(ds)) { result.finalStatus = ds; break; }
      if (obj?.isDelivered === true && obj?.deliveredAt) { result.finalStatus = "delivered"; break; }
      if (obj?.serverCompletedAt && (obj?.completedCount === obj?.totalPhases || obj?.deliveryState)) { result.finalStatus = "completed-derived"; break; }
      await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
    }
    if (!result.finalStatus) result.finalStatus = "harness_timeout";
    try { const v = await http(userJar, "GET", `/api/public/session/${result.sessionId}/view`); result.publicView = { status: v.status, json: v.json }; } catch (e: unknown) { result.publicView = { error: errorMessage(e) }; }
    try { const a = await http(adminJar, "GET", `/api/admin/sessions/${result.sessionId}/adaptive-intelligence`); result.adminAdaptive = { status: a.status, json: a.json }; } catch (e: unknown) { result.adminAdaptive = { error: errorMessage(e) }; }
    try { const c = await http(adminJar, "GET", `/api/admin/sessions/${result.sessionId}/content`); result.adminContent = { status: c.status, json: c.json }; } catch (e: unknown) { result.adminContent = { error: errorMessage(e) }; }
    result.derived = deriveCore(result.publicView?.json, result.adminAdaptive?.json, result.submitJson);
  } catch (e: unknown) {
    result.error = `exception:${errorMessage(e)}`;
  }
  result.completedAt = new Date().toISOString();
  result.durationMs = Date.now() - t0;
  return result;
}

(async () => {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const mode = process.argv[2] ?? "step";
  if (mode === "reset") { try { await fs.unlink(STATE_PATH); } catch {} ; console.log("state reset"); return; }
  if (mode === "summary") {
    const s = await loadState();
    const rows = PROMPTS.map(p => {
      const r = s.results[p.idx];
      if (!r) return { idx: p.idx, status: "MISSING" };
      return {
        idx: r.idx, sid: r.sessionId, fin: r.finalStatus, err: r.error,
        pubState: r.derived?.publicationState, withh: r.derived?.withheld,
        code: r.derived?.withholdReasonCode, src: r.derived?.chosenSource,
        coh: r.derived?.coherenceScore, agree: r.derived?.agreementType,
        cand: r.derived?.candidateCount, contr: r.derived?.contradictionCount,
        ans: r.derived?.answerLen, ict: r.derived?.inputContentType,
        ms: r.durationMs,
      };
    });
    console.table(rows);
    return;
  }
  const state = await loadState();
  if (!state.inflight) state.inflight = {};
  const adminJar = await loginAdmin();
  process.stdout.write(`[admin] login ok\n`);

  if (mode === "submit-all") {
    // Sequentially mint+redeem+submit for any prompt not yet captured and not yet inflight.
    for (const p of PROMPTS) {
      if (state.results[p.idx]) { process.stdout.write(`[skip] #${p.idx} captured\n`); continue; }
      if (state.inflight![p.idx]) { process.stdout.write(`[skip] #${p.idx} already inflight sid=${state.inflight![p.idx].sessionId}\n`); continue; }
      process.stdout.write(`[submit] #${p.idx} starting…\n`);
      const r = await submitOne(p, adminJar);
      if ("error" in r) { process.stdout.write(`[submit] #${p.idx} ERROR ${r.error}\n`); continue; }
      state.inflight![p.idx] = r;
      await saveState(state);
      process.stdout.write(`[submit] #${p.idx} sid=${r.sessionId} ok\n`);
    }
    process.stdout.write(`[submit-all] inflight=${Object.keys(state.inflight!).length} captured=${Object.keys(state.results).length}\n`);
    return;
  }

  if (mode === "poll-all") {
    // Poll all inflight sessions in parallel until terminal or step budget.
    const stepDeadline2 = Date.now() + STEP_BUDGET_MS;
    while (Date.now() < stepDeadline2) {
      const inflight = Object.values(state.inflight!).filter(i => !state.results[i.idx]);
      if (inflight.length === 0) { process.stdout.write(`[poll-all] all done\n`); break; }
      const polls = await Promise.all(inflight.map(async i => {
        try { return { i, ...(await pollOnce(i)) }; } catch (e: unknown) { return { i, done: false, status: null, b: { __pollError: errorMessage(e) } as unknown }; }
      }));
      let progressed = false;
      for (const r of polls) {
        if (r.done && r.status) {
          process.stdout.write(`[done] #${r.i.idx} sid=${r.i.sessionId} status=${r.status} — capturing…\n`);
          try {
            const final = await captureFinal(r.i, adminJar, r.status, 0);
            state.results[r.i.idx] = final;
            delete state.inflight![r.i.idx];
            await saveState(state);
            process.stdout.write(`[done] #${r.i.idx} captured pubState=${final.derived?.publicationState ?? "-"} code=${final.derived?.withholdReasonCode ?? "-"} src=${final.derived?.chosenSource ?? "-"}\n`);
            progressed = true;
          } catch (e: unknown) { process.stdout.write(`[done] #${r.i.idx} CAPTURE FAILED: ${errorMessage(e)}\n`); }
        }
      }
      if (!progressed) await new Promise(rr => setTimeout(rr, POLL_INTERVAL_MS));
    }
    const remaining = Object.values(state.inflight!).filter(i => !state.results[i.idx]).map(i => `#${i.idx}/sid${i.sessionId}`);
    process.stdout.write(`[poll-all] captured=${Object.keys(state.results).length}/10 still_inflight=${remaining.join(",") || "none"}\n`);
    return;
  }

  const stepDeadline = Date.now() + STEP_BUDGET_MS;
  for (const p of PROMPTS) {
    if (state.results[p.idx]) { process.stdout.write(`[skip] #${p.idx} already captured\n`); continue; }
    if (Date.now() > stepDeadline) { process.stdout.write(`[budget] step budget exhausted before #${p.idx}\n`); break; }
    process.stdout.write(`[run] #${p.idx} starting at ${new Date().toISOString()}…\n`);
    let r: PromptResult;
    try {
      r = await runOnePrompt(p, adminJar);
    } catch (e: unknown) {
      const msg = errorMessage(e);
      const stack = e instanceof Error && e.stack ? e.stack : msg;
      process.stdout.write(`[run] #${p.idx} OUTER EXCEPTION: ${stack}\n`);
      r = {
        idx: p.idx, inviteCode: null, sessionId: null, submitStatus: null, submitJson: null,
        finalStatus: null, pollCount: 0, startedAt: new Date().toISOString(), completedAt: new Date().toISOString(),
        durationMs: 0, publicView: null, adminAdaptive: null, adminContent: null, derived: {},
        error: `outer_exception:${msg}`,
      };
    }
    state.results[p.idx] = r;
    try { await saveState(state); } catch (e: unknown) {
      process.stdout.write(`[run] #${p.idx} SAVE FAILED: ${errorMessage(e)}\n`);
    }
    process.stdout.write(`[run] #${p.idx} done sid=${r.sessionId} status=${r.finalStatus} pubState=${r.derived?.publicationState ?? "-"} withh=${r.derived?.withheld ?? "-"} code=${r.derived?.withholdReasonCode ?? "-"} src=${r.derived?.chosenSource ?? "-"} ms=${r.durationMs} err=${r.error ?? "-"}\n`);
  }
  const remaining = PROMPTS.filter(p => !state.results[p.idx]).map(p => p.idx);
  console.log(`[step end] captured=${Object.keys(state.results).length}/10 remaining=${remaining.join(",") || "none"}`);
})().catch((e) => { console.error("FATAL:", e); process.exit(1); });
