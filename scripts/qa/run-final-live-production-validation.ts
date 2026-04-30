#!/usr/bin/env tsx
/**
 * Task #1221 — Final Live Production Validation (resumable HTTP-only harness)
 *
 * EVIDENCE RULE (strict, per spec):
 *   - Imports zero project modules. Only Node built-ins.
 *   - Public flow only:
 *        POST /api/public/invite/redeem
 *        POST /api/public/run
 *        GET  /api/public/sessions/:id/auto-run-status
 *        GET  /api/public/session/:id/view
 *   - Admin HTTP readback used ONLY for:
 *        GET  /api/admin/sessions/:id/content              -> synthesizedOutput
 *        GET  /api/admin/sessions/:id/adaptive-intelligence -> terminalOutcome.finalAnswer
 *
 * Runs as a step-style orchestrator. The Replit sandbox kills detached
 * processes after ~100-120s of idle, so each invocation does at most
 * `STEP_BUDGET_MS` of work, persists state, and exits. Bash loop calls
 * the script repeatedly until `done:true` appears in `_orchestrator.json`.
 *
 * Usage:
 *   QA_OUT_DIR=... VALIDATION_BYPASS_TOKEN=... ADMIN_EMAIL=... ADMIN_PASSWORD=... \
 *     tsx scripts/qa/run-final-live-production-validation.ts step
 */
import { promises as fs } from "node:fs";
import * as fsSync from "node:fs";
import * as path from "node:path";

// ---------------------------------------------------------------------------
// constants
// ---------------------------------------------------------------------------
const BASE = process.env.LIVE_BASE_URL ?? "https://urbanwolfprotocol.com";
const OUT_DIR = process.env.QA_OUT_DIR!;
if (!OUT_DIR) throw new Error("QA_OUT_DIR is required");
const RAW_DIR = path.join(OUT_DIR, "raw");
fsSync.mkdirSync(RAW_DIR, { recursive: true });

const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
const BYPASS = process.env.VALIDATION_BYPASS_TOKEN!;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("ADMIN_EMAIL + ADMIN_PASSWORD required");
if (!BYPASS) throw new Error("VALIDATION_BYPASS_TOKEN required");

const STEP_BUDGET_MS = Number(process.env.QA_STEP_BUDGET_MS ?? 95_000);
const POLL_INTERVAL_MS = Number(process.env.QA_POLL_INTERVAL_MS ?? 5_000);
const HARD_TIMEOUT_MS = Number(process.env.QA_HARD_TIMEOUT_MS ?? 12 * 60 * 1000); // 12-min cap per session

// ---------------------------------------------------------------------------
// 10 verbatim persona prompts (UNCHANGED — no labels, no test framing).
// ---------------------------------------------------------------------------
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
  serialize(): Record<string, string> { return Object.fromEntries(this.store.entries()); }
  static deserialize(o: Record<string, string> | undefined | null): CookieJar {
    const j = new CookieJar();
    if (o) for (const [k, v] of Object.entries(o)) (j as any).store.set(k, v);
    return j;
  }
}

function readSetCookieList(headers: Headers): string[] {
  const raw = (headers as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

interface HttpResp<T = unknown> { status: number; json: T | string | null; text: string; headers: Record<string, string>; }

async function http<T = unknown>(
  jar: CookieJar, method: string, url: string, body?: unknown, opts: { isAdmin?: boolean; timeoutMs?: number } = {},
): Promise<HttpResp<T>> {
  const headers: Record<string, string> = {
    "user-agent": "QA-Task1221-FinalLiveProductionValidation/1.0",
    "origin": BASE, "referer": `${BASE}/`,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  if (!opts.isAdmin) headers["x-validation-bypass"] = BYPASS;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30_000);
  try {
    const res = await fetch(`${BASE}${url}`, {
      method, headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    jar.ingest(readSetCookieList(res.headers));
    const text = await res.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch { /* keep text */ }
    const headerObj: Record<string, string> = {};
    res.headers.forEach((v, k) => { headerObj[k] = v; });
    return { status: res.status, json, text, headers: headerObj };
  } finally { clearTimeout(t); }
}

async function seedCsrf(jar: CookieJar): Promise<void> {
  // Production /api/health returns 404 but still issues the resonance_csrf cookie via the global middleware.
  // Either way, a GET / will set it as a fallback.
  await http(jar, "GET", "/api/health");
  if (!jar.get("resonance_csrf")) await http(jar, "GET", "/");
  if (!jar.get("resonance_csrf")) throw new Error("CSRF cookie was not seeded by /api/health or /");
}

async function loginAdmin(): Promise<CookieJar> {
  const jar = new CookieJar();
  await seedCsrf(jar);
  const resp = await http(jar, "POST", "/api/auth/login", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, { isAdmin: true });
  if (resp.status !== 200) throw new Error(`admin login failed: ${resp.status} ${typeof resp.json === "string" ? resp.json : JSON.stringify(resp.json)}`);
  return jar;
}

async function mintBatteryInvite(adminJar: CookieJar): Promise<{ id: number; code: string; raw: any }> {
  const customCode = `T1221${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const body = { label: "TASK-1221-FINAL-LIVE-PROD-VALIDATION", maxUses: 100, customCode, adaptiveCalibrationEnabled: true };
  const resp = await http<any>(adminJar, "POST", "/api/admin/invites", body, { isAdmin: true });
  if (resp.status !== 200 && resp.status !== 201) throw new Error(`admin invite mint failed: ${resp.status} ${JSON.stringify(resp.json)}`);
  const j: any = resp.json;
  return { id: j.id, code: j.code ?? customCode, raw: j };
}

async function redeemInvite(jar: CookieJar, code: string): Promise<HttpResp> {
  return http(jar, "POST", "/api/public/invite/redeem", { code, termsAccepted: true });
}

async function submitRun(jar: CookieJar, input: string): Promise<{ sessionId: number | null; resp: HttpResp }> {
  const resp = await http<any>(jar, "POST", "/api/public/run", { input, provider: "openai" });
  const j: any = resp.json;
  const sid = (j && typeof j === "object" && (j.sessionId ?? j.session_id ?? j.id)) ?? null;
  return { sessionId: sid != null ? Number(sid) : null, resp };
}

async function pollAutoRunStatus(jar: CookieJar, sessionId: number): Promise<HttpResp<any>> {
  return http<any>(jar, "GET", `/api/public/sessions/${sessionId}/auto-run-status`, undefined, { timeoutMs: 20_000 });
}
async function fetchViewer(jar: CookieJar, sessionId: number): Promise<HttpResp<any>> {
  return http<any>(jar, "GET", `/api/public/session/${sessionId}/view`, undefined, { timeoutMs: 30_000 });
}
async function fetchAdminContent(adminJar: CookieJar, sessionId: number): Promise<HttpResp<any>> {
  return http<any>(adminJar, "GET", `/api/admin/sessions/${sessionId}/content`, undefined, { isAdmin: true, timeoutMs: 30_000 });
}
async function fetchAdminAdaptive(adminJar: CookieJar, sessionId: number): Promise<HttpResp<any>> {
  return http<any>(adminJar, "GET", `/api/admin/sessions/${sessionId}/adaptive-intelligence`, undefined, { isAdmin: true, timeoutMs: 30_000 });
}

// ---------------------------------------------------------------------------
// terminal detection on auto-run-status payload
// ---------------------------------------------------------------------------
function isTerminalStatusBody(b: any): boolean {
  if (!b || typeof b !== "object") return false;
  const s = String(b.status ?? "").toLowerCase();
  if (["completed", "failed", "withheld", "hardlocked", "blocked", "stopped"].includes(s)) return true;
  // Also: deliveryState or isDelivered settled
  const d = String(b.deliveryState ?? "").toLowerCase();
  if (["completed", "failed", "withheld", "hardlocked", "blocked"].includes(d)) return true;
  if (b.isDelivered === true && b.deliveredAt) return true;
  // A done session usually has a non-null serverCompletedAt
  if (b.serverCompletedAt && (b.completedCount === b.totalPhases || b.deliveryState)) return true;
  return false;
}

function progressKey(b: any): string {
  if (!b || typeof b !== "object") return "_";
  return JSON.stringify({
    s: b.status, ds: b.deliveryState, ps: b.publicationState, isD: b.isDelivered,
    cc: b.completedCount, ec: b.executingCount, cpi: b.currentPhaseIndex, tp: b.totalPhases,
    sca: b.serverCompletedAt, dat: b.deliveredAt, ua: b.updatedAt,
  });
}

function deriveSummary(viewerJson: any) {
  const out: any = {};
  if (!viewerJson || typeof viewerJson !== "object") return out;
  out.publicationState = viewerJson.publicationState ?? viewerJson.publication_state ?? null;
  out.publicationReasonCode = viewerJson.publicationReasonCode ?? null;
  out.finalPublicAnswerSource = viewerJson.finalPublicAnswerSource ?? null;
  out.baselineSourceType = viewerJson.baselineSourceType ?? null;
  out.failureReason = viewerJson.failureReason ?? null;
  out.outputStatus = viewerJson.outputStatus ?? null;
  out.deliveryState = viewerJson.deliveryState ?? null;
  out.terminalAssessment = viewerJson.terminalAssessment ?? null;
  out.publicOutcome = viewerJson.publicOutcome ?? viewerJson.public_outcome ?? null;
  const pr = viewerJson.publicResponse;
  if (pr && typeof pr === "object") {
    out.confidencePosture = pr.confidencePosture ?? null;
    out.answerLen = typeof pr.answer === "string" ? pr.answer.length : 0;
    out.answer = typeof pr.answer === "string" ? pr.answer : null;
    if (pr.truthIntegrity) {
      out.chosenSource = pr.truthIntegrity.chosenSource ?? null;
      out.confidenceTier = pr.truthIntegrity.confidenceTier ?? null;
      out.withheld = pr.truthIntegrity.withheld ?? null;
    }
  }
  out.protocolOutputLen = typeof viewerJson.protocolOutput === "string" ? viewerJson.protocolOutput.length : 0;
  out.protocolOutput = typeof viewerJson.protocolOutput === "string" ? viewerJson.protocolOutput : null;
  out.standardOutputLen = typeof viewerJson.standardOutput === "string" ? viewerJson.standardOutput.length : 0;
  out.standardOutput = typeof viewerJson.standardOutput === "string" ? viewerJson.standardOutput : null;
  return out;
}

// ---------------------------------------------------------------------------
// orchestrator state shape (persisted to disk)
// ---------------------------------------------------------------------------
interface OrchestratorState {
  task: "#1221";
  target: string;
  egress_ip: string | null;
  utc_day: string;
  bypass_token_prefix: string;
  started_at: string;
  completed_at: string | null;
  done: boolean;
  invite: { id: number; code: string; raw: any } | null;
  adminCookies: Record<string, string> | null;
  primaries: PromptRecord[];
  reruns: PromptRecord[];
  consistency: any[] | null;
  current: { phase: "primary" | "rerun-6" | "rerun-9" | "done"; idx: number } | null;
}

interface PromptRecord {
  idx: number;
  isRerun: "primary" | "rerun-6" | "rerun-9";
  state: "pending" | "submitted" | "polling" | "terminal" | "captured" | "error";
  startedAt: string | null;
  submittedBody: string;
  cookies: Record<string, string> | null;   // serialized jar (so polling resumes across invocations)
  redeem: { status: number; json: any } | null;
  run: { status: number; json: any } | null;
  sessionId: number | null;
  pollHistory: Array<{ ts: string; status: number; phase?: any; ds?: any; cc?: any; sca?: any; ua?: any }>;
  pollDeadlineAt: string | null;            // when to give up if non-terminal
  lastProgressKey: string | null;
  lastProgressAt: string | null;
  finalStatus: string | null;
  viewer: { status: number; json: any; headers: Record<string, string> } | null;
  adminContent: { status: number; json: any } | null;
  adminAdaptive: { status: number; json: any } | null;
  derived: any;
  completedAt: string | null;
  durationMs: number;
  infraRetries: Array<{ ts: string; reason: string }>;
}

const STATE_PATH = path.join(OUT_DIR, "_orchestrator.json");

async function loadState(): Promise<OrchestratorState | null> {
  try {
    const txt = await fs.readFile(STATE_PATH, "utf8");
    return JSON.parse(txt) as OrchestratorState;
  } catch { return null; }
}
async function saveState(s: OrchestratorState): Promise<void> {
  await fs.writeFile(STATE_PATH, JSON.stringify(s, null, 2));
  // also project public-facing files
  await fs.writeFile(path.join(OUT_DIR, "_state.json"), JSON.stringify({
    task: s.task, target: s.target, egress_ip: s.egress_ip, utc_day: s.utc_day,
    bypass_token_prefix: s.bypass_token_prefix, started_at: s.started_at, completed_at: s.completed_at,
    httpEvidencePaths: [
      "POST /api/public/invite/redeem",
      "POST /api/public/run",
      "GET  /api/public/sessions/:id/auto-run-status",
      "GET  /api/public/session/:id/view",
      "GET  /api/admin/sessions/:id/content (admin readback for synthesizedOutput)",
      "GET  /api/admin/sessions/:id/adaptive-intelligence (admin readback for terminalOutcome.finalAnswer)",
    ],
    forbidden_evidence_check: {
      module_imports: ["node:fs", "node:path"],
      no_drizzle: true, no_storage: true, no_runtime_builders: true, no_db_client: true,
    },
    primaries_summary: s.primaries.map(r => ({
      idx: r.idx, sessionId: r.sessionId, state: r.state, finalStatus: r.finalStatus,
      publicationState: r.derived?.publicationState, chosenSource: r.derived?.chosenSource,
      confidencePosture: r.derived?.confidencePosture, confidenceTier: r.derived?.confidenceTier,
      viewerHttp: r.viewer?.status, adminContentHttp: r.adminContent?.status, adminAdaptiveHttp: r.adminAdaptive?.status,
      infraRetries: r.infraRetries.length, durationMs: r.durationMs,
    })),
    reruns_summary: s.reruns.map(r => ({
      idx: r.idx, isRerun: r.isRerun, sessionId: r.sessionId, state: r.state, finalStatus: r.finalStatus,
      publicationState: r.derived?.publicationState, chosenSource: r.derived?.chosenSource,
      confidencePosture: r.derived?.confidencePosture, confidenceTier: r.derived?.confidenceTier,
    })),
    current: s.current,
  }, null, 2));
  await fs.writeFile(path.join(OUT_DIR, "responses.json"), JSON.stringify(s.primaries, null, 2));
  await fs.writeFile(path.join(OUT_DIR, "rerun.json"), JSON.stringify(s.reruns, null, 2));
}

function blankRecord(idx: number, isRerun: PromptRecord["isRerun"], body: string): PromptRecord {
  return {
    idx, isRerun, state: "pending", startedAt: null, submittedBody: body,
    cookies: null, redeem: null, run: null, sessionId: null,
    pollHistory: [], pollDeadlineAt: null, lastProgressKey: null, lastProgressAt: null,
    finalStatus: null, viewer: null, adminContent: null, adminAdaptive: null,
    derived: {}, completedAt: null, durationMs: 0, infraRetries: [],
  };
}

async function initState(): Promise<OrchestratorState> {
  const startedAt = new Date().toISOString();
  const utcDay = new Date().toISOString().slice(0, 10);
  const s: OrchestratorState = {
    task: "#1221", target: BASE, egress_ip: process.env.QA_EGRESS_IP ?? null,
    utc_day: utcDay, bypass_token_prefix: BYPASS.slice(0, 8),
    started_at: startedAt, completed_at: null, done: false,
    invite: null, adminCookies: null,
    primaries: PROMPTS.map(p => blankRecord(p.idx, "primary", p.body)),
    reruns: [
      blankRecord(6, "rerun-6", PROMPTS.find(p => p.idx === 6)!.body),
      blankRecord(9, "rerun-9", PROMPTS.find(p => p.idx === 9)!.body),
    ],
    consistency: null,
    current: { phase: "primary", idx: 1 },
  };
  return s;
}

function nowIso(): string { return new Date().toISOString(); }
function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }

async function bootstrap(s: OrchestratorState): Promise<void> {
  if (s.invite) return;
  const adminJar = await loginAdmin();
  s.adminCookies = adminJar.serialize();
  const invite = await mintBatteryInvite(adminJar);
  s.invite = { id: invite.id, code: invite.code, raw: invite.raw };
  await fs.writeFile(path.join(OUT_DIR, "_invite.json"), JSON.stringify({
    minted_at: nowIso(),
    invite_code: invite.code,
    invite_id: invite.id,
    raw_response: invite.raw,
    note: "Admin HTTP mint via /api/admin/invites; cookie-based admin auth (ADMIN_EMAIL/PASSWORD).",
  }, null, 2));
  console.log(`[bootstrap] admin OK, invite=${invite.code} id=${invite.id}`);
}

function pickRecord(s: OrchestratorState): { rec: PromptRecord; bucket: PromptRecord[] } | null {
  if (!s.current) return null;
  if (s.current.phase === "done") return null;
  if (s.current.phase === "primary") {
    const rec = s.primaries.find(r => r.idx === s.current!.idx);
    if (rec) return { rec, bucket: s.primaries };
  } else if (s.current.phase === "rerun-6") {
    const rec = s.reruns.find(r => r.isRerun === "rerun-6");
    if (rec) return { rec, bucket: s.reruns };
  } else if (s.current.phase === "rerun-9") {
    const rec = s.reruns.find(r => r.isRerun === "rerun-9");
    if (rec) return { rec, bucket: s.reruns };
  }
  return null;
}

function advanceCurrent(s: OrchestratorState): void {
  if (!s.current) return;
  if (s.current.phase === "primary") {
    if (s.current.idx < 10) { s.current.idx += 1; return; }
    s.current = { phase: "rerun-6", idx: 6 }; return;
  }
  if (s.current.phase === "rerun-6") { s.current = { phase: "rerun-9", idx: 9 }; return; }
  if (s.current.phase === "rerun-9") { s.current = { phase: "done", idx: 0 }; return; }
}

async function captureTerminal(rec: PromptRecord, s: OrchestratorState): Promise<void> {
  const userJar = CookieJar.deserialize(rec.cookies);
  // viewer
  try {
    const v = await fetchViewer(userJar, rec.sessionId!);
    rec.viewer = { status: v.status, json: v.json, headers: v.headers };
    rec.derived = deriveSummary(v.json);
  } catch (e: any) {
    rec.viewer = { status: -1, json: { error: e?.message ?? String(e) }, headers: {} };
  }
  // admin readback for fields not on public viewer
  const adminJar = CookieJar.deserialize(s.adminCookies);
  try {
    const ac = await fetchAdminContent(adminJar, rec.sessionId!);
    rec.adminContent = { status: ac.status, json: ac.json };
  } catch (e: any) {
    rec.adminContent = { status: -1, json: { error: e?.message ?? String(e) } };
  }
  try {
    const aa = await fetchAdminAdaptive(adminJar, rec.sessionId!);
    rec.adminAdaptive = { status: aa.status, json: aa.json };
  } catch (e: any) {
    rec.adminAdaptive = { status: -1, json: { error: e?.message ?? String(e) } };
  }
  rec.state = "captured";
  rec.completedAt = nowIso();
  rec.durationMs = rec.startedAt ? new Date(rec.completedAt).getTime() - new Date(rec.startedAt).getTime() : 0;
  console.log(`[capture] sid=${rec.sessionId} viewer=${rec.viewer?.status} adminContent=${rec.adminContent?.status} adminAdaptive=${rec.adminAdaptive?.status} ps=${rec.derived?.publicationState ?? "-"} src=${rec.derived?.chosenSource ?? "-"}`);
}

async function advanceOne(s: OrchestratorState, deadlineMs: number): Promise<void> {
  const picked = pickRecord(s);
  if (!picked) return;
  const { rec } = picked;

  if (rec.state === "pending") {
    // Fresh user jar + redeem + submit
    rec.startedAt = nowIso();
    const userJar = new CookieJar();
    try {
      await seedCsrf(userJar);
      const redeem = await redeemInvite(userJar, s.invite!.code);
      rec.redeem = { status: redeem.status, json: redeem.json };
      if (redeem.status !== 200) {
        rec.state = "error";
        rec.finalStatus = `redeem_${redeem.status}`;
        rec.completedAt = nowIso();
        console.log(`[#${rec.idx} ${rec.isRerun}] redeem failed: ${redeem.status} -> mark error`);
        return;
      }
      const submission = await submitRun(userJar, rec.submittedBody);
      rec.run = { status: submission.resp.status, json: submission.resp.json };
      rec.sessionId = submission.sessionId;
      if (![200, 201, 202].includes(submission.resp.status) || !rec.sessionId) {
        rec.state = "error";
        rec.finalStatus = `submit_${submission.resp.status}`;
        rec.completedAt = nowIso();
        console.log(`[#${rec.idx} ${rec.isRerun}] submit failed: ${submission.resp.status}`);
        return;
      }
      rec.cookies = userJar.serialize();
      rec.state = "polling";
      rec.pollDeadlineAt = new Date(Date.now() + HARD_TIMEOUT_MS).toISOString();
      console.log(`[#${rec.idx} ${rec.isRerun}] submitted sid=${rec.sessionId}`);
    } catch (e: any) {
      rec.state = "error";
      rec.finalStatus = `submit_exception:${e?.message ?? String(e)}`;
      rec.completedAt = nowIso();
      console.log(`[#${rec.idx} ${rec.isRerun}] submit exception: ${e?.message}`);
      return;
    }
  }

  if (rec.state === "polling") {
    const userJar = CookieJar.deserialize(rec.cookies);
    while (Date.now() < deadlineMs) {
      if (Date.now() > new Date(rec.pollDeadlineAt!).getTime()) {
        rec.finalStatus = "harness_timeout";
        rec.state = "terminal";
        break;
      }
      let resp: HttpResp<any>;
      try { resp = await pollAutoRunStatus(userJar, rec.sessionId!); }
      catch (e: any) {
        rec.pollHistory.push({ ts: nowIso(), status: -1, phase: e?.message ?? String(e) });
        await sleep(POLL_INTERVAL_MS);
        continue;
      }
      const b = resp.json && typeof resp.json === "object" ? resp.json as any : {};
      rec.pollHistory.push({
        ts: nowIso(), status: resp.status,
        phase: b.currentPhaseIndex, ds: b.deliveryState, cc: b.completedCount,
        sca: b.serverCompletedAt, ua: b.updatedAt,
      });
      const pk = progressKey(b);
      if (pk !== rec.lastProgressKey) { rec.lastProgressKey = pk; rec.lastProgressAt = nowIso(); }

      if (resp.status === 404) { rec.finalStatus = "session_404"; rec.state = "terminal"; break; }
      if (isTerminalStatusBody(b)) { rec.finalStatus = String(b.status ?? b.deliveryState ?? "terminal"); rec.state = "terminal"; break; }
      if (resp.status >= 500) { /* 5xx — keep retrying */ }
      await sleep(POLL_INTERVAL_MS);
    }
    rec.cookies = userJar.serialize();
  }

  if (rec.state === "terminal") {
    await captureTerminal(rec, s);
  }

  if (rec.state === "captured" || rec.state === "error") {
    advanceCurrent(s);
  }
}

async function buildConsistency(s: OrchestratorState): Promise<void> {
  s.consistency = [6, 9].map(idx => {
    const primary = s.primaries.find(r => r.idx === idx);
    const rerun = s.reruns.find(r => r.idx === idx);
    if (!primary || !rerun) return { idx, error: "missing record" };
    const pd = primary.derived ?? {};
    const rd = rerun.derived ?? {};
    return {
      idx,
      primary_session: primary.sessionId,
      rerun_session: rerun.sessionId,
      fields: {
        publicationState: { primary: pd.publicationState ?? null, rerun: rd.publicationState ?? null, match: (pd.publicationState ?? null) === (rd.publicationState ?? null) },
        chosenSource:     { primary: pd.chosenSource ?? null,     rerun: rd.chosenSource ?? null,     match: (pd.chosenSource ?? null) === (rd.chosenSource ?? null) },
        confidencePosture:{ primary: pd.confidencePosture ?? null, rerun: rd.confidencePosture ?? null, match: (pd.confidencePosture ?? null) === (rd.confidencePosture ?? null) },
        confidenceTier:   { primary: pd.confidenceTier ?? null,   rerun: rd.confidenceTier ?? null,   match: (pd.confidenceTier ?? null) === (rd.confidenceTier ?? null) },
      },
    };
  });
  await fs.writeFile(path.join(OUT_DIR, "consistency.json"), JSON.stringify(s.consistency, null, 2));
}

// ---------------------------------------------------------------------------
// main: step
// ---------------------------------------------------------------------------
(async () => {
  const mode = process.argv[2] ?? "step";
  let s = await loadState();
  if (!s) {
    console.log(`[init] creating fresh orchestrator state`);
    s = await initState();
    await saveState(s);
  }
  if (s.done) {
    console.log(`[noop] orchestrator already done at ${s.completed_at}`);
    return;
  }
  await bootstrap(s);
  await saveState(s);

  if (mode === "step") {
    const stepStart = Date.now();
    const deadline = stepStart + STEP_BUDGET_MS;
    while (Date.now() < deadline) {
      const before = s.current ? `${s.current.phase}#${s.current.idx}` : "done";
      await advanceOne(s, deadline);
      await saveState(s);
      const after = s.current ? `${s.current.phase}#${s.current.idx}` : "done";
      if (s.current?.phase === "done") {
        s.done = true;
        s.completed_at = nowIso();
        await buildConsistency(s);
        await saveState(s);
        console.log(`[done] all prompts captured at ${s.completed_at}`);
        break;
      }
      // If we just advanced, keep going within budget. If we're still on the same record (mid-poll), we already exhausted budget inside advanceOne.
      if (before === after && Date.now() >= deadline - 1000) break;
    }
    console.log(`[step end] elapsed=${Math.round((Date.now() - stepStart) / 1000)}s current=${s.current?.phase ?? "done"}#${s.current?.idx ?? 0} done=${s.done}`);
  } else if (mode === "reset") {
    try { await fs.unlink(STATE_PATH); } catch {}
    console.log("state reset");
  }
})().catch((e) => {
  console.error("HARNESS FATAL:", e);
  process.exit(1);
});
