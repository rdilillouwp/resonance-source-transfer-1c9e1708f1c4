#!/usr/bin/env tsx
/**
 * Task #1244 — Live 10-prompt publish matrix harness.
 *
 * Step-style resumable HTTP-only orchestrator. Submits every grounded
 * persona prompt from `shared/qa/grounded-prompts.ts`, waits for the
 * pipeline to settle, reads the admin /content + admin /adaptive-intelligence
 * payloads, and emits a markdown matrix at:
 *
 *     .local/qa/<timestamp>/PUBLISH_MATRIX.md
 *     PUBLISH_MATRIX.md   (root snapshot — copied on `done`)
 *
 * Columns (per Task #1244 plan §"What & Why" #3):
 *   lockedRouteFamily | synthesizedOutput.length |
 *   verified_phase_output_rescue_used | finalPublicAnswerSource |
 *   publicationState | publicationReasonCode | synthesisFailureClass |
 *   standardOutput_used
 *
 * Hard acceptance rules (per Task #1244 plan §"Done looks like"):
 *   1. Zero rows with publicationReasonCode == WITHHELD_MISSING_CORE_OUTPUT
 *      when a substantive verified-phase body existed.
 *   2. Zero rows with synthesisFailureClass == candidate_generation_empty
 *      when a route-verified phase body would have passed
 *      validateSynthesisCandidate.
 *   3. Every published row's finalPublicAnswerSource is one of:
 *      canonical_synthesized_output | validated_public_decision_output |
 *      verified_phase_output | advisory_recovery.
 *   4. standardOutput_used is false on every row.
 *   5. Any legitimate withhold carries a specific non-empty blocker code
 *      with detail — never the generic withhold envelope alone.
 *
 * Evidence rule (mirrors Task #1221 harness):
 *   - Public flow only for the run itself; admin HTTP readback ONLY for
 *     /api/admin/sessions/:id/content and
 *     /api/admin/sessions/:id/adaptive-intelligence.
 *   - No project module imports beyond the read-only data module
 *     `shared/qa/grounded-prompts.ts`.
 *
 * Usage:
 *   QA_OUT_DIR=.local/qa/$(date -u +%Y%m%dT%H%M%SZ) \
 *   VALIDATION_BYPASS_TOKEN=... ADMIN_EMAIL=... ADMIN_PASSWORD=... \
 *   tsx scripts/qa/run-publish-matrix.ts step
 *
 *   # `loop` keeps stepping until done or QA_LOOP_TOTAL_MS expires.
 *   # `reset` deletes the orchestrator state.
 */
import { promises as fs } from "node:fs";
import * as fsSync from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { GROUNDED_PROMPTS } from "../../shared/qa/grounded-prompts";
// Rule #2 of the §"Done looks like" hard-acceptance set requires checking
// whether a route-verified phase body would have passed
// `validateSynthesisCandidate` before classifying a session's
// `synthesisFailureClass == candidate_generation_empty` as a violation.
// `shared/synthesis-failure.ts` is a pure-data + pure-function module
// (no runtime side-effects, no DB / HTTP / project-runtime imports), so
// using it does not violate the harness's evidence rule (mirrors the
// allowance for `shared/qa/grounded-prompts.ts`).
import {
  validateSynthesisCandidate,
  type SynthesisRouteFamily,
} from "../../shared/synthesis-failure";

// ---------------------------------------------------------------------------
// constants
// ---------------------------------------------------------------------------
const BASE = process.env.LIVE_BASE_URL ?? "https://urbanwolfprotocol.com";
// Filesystem + secret env vars are validated lazily inside `main()` so the
// module remains import-safe for the matrix-derivation sanity test
// (`tests/unit/publish-matrix-derivation.test.ts`), which only consumes
// the pure `deriveRow`/`pick*` exports and never issues an HTTP call.
const OUT_DIR = process.env.QA_OUT_DIR ?? "";
const RAW_DIR = OUT_DIR ? path.join(OUT_DIR, "raw") : "";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const BYPASS = process.env.VALIDATION_BYPASS_TOKEN ?? "";

const STEP_BUDGET_MS = Number(process.env.QA_STEP_BUDGET_MS ?? 95_000);
const POLL_INTERVAL_MS = Number(process.env.QA_POLL_INTERVAL_MS ?? 5_000);
const HARD_TIMEOUT_MS = Number(process.env.QA_HARD_TIMEOUT_MS ?? 12 * 60 * 1000);

const STATE_PATH = OUT_DIR ? path.join(OUT_DIR, "_orchestrator.json") : "";
const MATRIX_PATH = OUT_DIR ? path.join(OUT_DIR, "PUBLISH_MATRIX.md") : "";
const ROOT_SNAPSHOT_PATH = path.join(process.cwd(), "PUBLISH_MATRIX.md");

/** Asserts the live-run env vars are set and prepares the output dir.
 *  Called only from `main()` — keeping it out of module top-level lets
 *  unit tests import `deriveRow` without supplying QA env. */
function assertLiveRunEnv(): void {
  if (!OUT_DIR) throw new Error("QA_OUT_DIR is required");
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("ADMIN_EMAIL + ADMIN_PASSWORD required");
  if (!BYPASS) throw new Error("VALIDATION_BYPASS_TOKEN required");
  fsSync.mkdirSync(RAW_DIR, { recursive: true });
}

const PROMPTS = GROUNDED_PROMPTS.map(p => ({
  idx: p.idx,
  body: p.body,
  // `expectedRouteFamily` is part of the `GroundedPrompt` interface in
  // `shared/qa/grounded-prompts.ts`; no cast needed.
  expectedRouteFamily: p.expectedRouteFamily ?? null,
}));

// ---------------------------------------------------------------------------
// HTTP helpers (cookie jar + fetch wrapper)
// ---------------------------------------------------------------------------
class CookieJar {
  private store: Map<string, string>;
  constructor(initial?: Record<string, string> | null) {
    this.store = new Map(initial ? Object.entries(initial) : []);
  }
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
    return new CookieJar(o ?? null);
  }
}

// Node 20+ exposes `getSetCookie()` on the WHATWG `Headers` class for
// proper handling of multiple `Set-Cookie` headers, but the lib.dom.d.ts
// shipped with TypeScript does not yet declare it. A NARROW typed cast
// (NOT `any`) keeps the optional method discoverable while preserving
// type safety on every other Headers method.
type HeadersWithGetSetCookie = Headers & { getSetCookie?: () => string[] };

function readSetCookieList(headers: Headers): string[] {
  const out: string[] = [];
  const fn = (headers as HeadersWithGetSetCookie).getSetCookie;
  if (typeof fn === "function") {
    const arr = fn.call(headers);
    if (Array.isArray(arr)) return arr;
  }
  headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") out.push(value);
  });
  return out;
}

interface HttpResp<T = unknown> {
  status: number;
  headers: Record<string, string>;
  json: T | string | null;
  raw: string;
}

async function http<T = unknown>(
  jar: CookieJar,
  method: string,
  pathOnly: string,
  body?: unknown,
  opts: { isAdmin?: boolean; timeoutMs?: number } = {},
): Promise<HttpResp<T>> {
  const url = `${BASE}${pathOnly}`;
  const headers: Record<string, string> = {
    accept: "application/json",
    "content-type": "application/json",
    "x-validation-bypass": BYPASS,
    cookie: jar.toHeader(),
  };
  const csrf = jar.get("resonance_csrf") ?? jar.get("csrf-token") ?? jar.get("XSRF-TOKEN");
  if (csrf) headers["x-csrf-token"] = csrf;
  // Sensitive (admin) routes additionally require an explicit Origin/Referer
  // header that matches the deployed host (server/lib/csrf.ts:172-186).
  // Setting Origin to BASE satisfies the same-origin gate without weakening
  // any other check.
  if (opts.isAdmin) {
    headers["origin"] = BASE;
    headers["referer"] = `${BASE}/`;
  }
  const ctrl = new AbortController();
  const tt = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30_000);
  let resp: Response;
  try {
    resp = await fetch(url, {
      method,
      headers,
      body: body == null ? undefined : JSON.stringify(body),
      redirect: "manual",
      signal: ctrl.signal,
    });
  } finally { clearTimeout(tt); }
  jar.ingest(readSetCookieList(resp.headers));
  const raw = await resp.text();
  let parsed: T | string | null = raw;
  try { parsed = raw ? (JSON.parse(raw) as T) : null; } catch { /* keep raw on parse failure */ }
  const hdrObj: Record<string, string> = {};
  resp.headers.forEach((v, k) => { hdrObj[k] = v; });
  return { status: resp.status, headers: hdrObj, json: parsed, raw };
}

async function seedCsrf(jar: CookieJar): Promise<void> {
  await http(jar, "GET", "/api/auth/csrf");
}

async function loginAdmin(): Promise<CookieJar> {
  const jar = new CookieJar();
  await seedCsrf(jar);
  const resp = await http(jar, "POST", "/api/auth/login", {
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
  }, { isAdmin: true });
  if (resp.status !== 200) {
    throw new Error(`admin login failed: ${resp.status} ${typeof resp.json === "string" ? resp.json : JSON.stringify(resp.json)}`);
  }
  return jar;
}

// ---------------------------------------------------------------------------
// API response shapes — narrow interfaces of ONLY the fields this harness
// reads. Every response is parsed as `JsonObject` and then property access
// produces `unknown` which we coerce via the small `pick*` helpers below.
// ---------------------------------------------------------------------------

interface InviteMintResponse {
  id?: number | string;
  code?: string;
}

interface RunSubmissionResponse {
  sessionId?: number | string;
  session_id?: number | string;
  id?: number | string;
}

/** Loose helper: read a string property off an unknown value. */
function pickString(v: unknown, key: string): string | null {
  if (!v || typeof v !== "object") return null;
  const raw = (v as Record<string, unknown>)[key];
  return typeof raw === "string" ? raw : null;
}

/** Loose helper: read a number property (or numeric string) off an unknown value. */
function pickNumberLike(v: unknown, key: string): number | null {
  if (!v || typeof v !== "object") return null;
  const raw = (v as Record<string, unknown>)[key];
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim() !== "") {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Loose helper: read a boolean property off an unknown value. */
function pickBool(v: unknown, key: string): boolean | null {
  if (!v || typeof v !== "object") return null;
  const raw = (v as Record<string, unknown>)[key];
  return typeof raw === "boolean" ? raw : null;
}

/** Loose helper: read an object property off an unknown value (returns null
 *  when the property is absent or not an object). */
function pickObject(v: unknown, key: string): Record<string, unknown> | null {
  if (!v || typeof v !== "object") return null;
  const raw = (v as Record<string, unknown>)[key];
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

async function mintInvite(adminJar: CookieJar): Promise<{ id: number; code: string }> {
  const customCode = `T1244${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const resp = await http<InviteMintResponse>(adminJar, "POST", "/api/admin/invites", {
    label: "TASK-1244-PUBLISH-MATRIX",
    maxUses: 50,
    customCode,
    adaptiveCalibrationEnabled: true,
  }, { isAdmin: true });
  if (resp.status !== 200 && resp.status !== 201) {
    throw new Error(`invite mint failed: ${resp.status} ${JSON.stringify(resp.json)}`);
  }
  const idRaw = pickNumberLike(resp.json, "id");
  if (idRaw === null) {
    throw new Error(`invite mint succeeded but response had no numeric id: ${JSON.stringify(resp.json)}`);
  }
  return { id: idRaw, code: pickString(resp.json, "code") ?? customCode };
}

async function redeemInvite(jar: CookieJar, code: string): Promise<HttpResp<unknown>> {
  return http<unknown>(jar, "POST", "/api/public/invite/redeem", { code, termsAccepted: true });
}

async function submitRun(jar: CookieJar, input: string): Promise<{ sessionId: number | null; resp: HttpResp<RunSubmissionResponse> }> {
  const resp = await http<RunSubmissionResponse>(jar, "POST", "/api/public/run", { input, provider: "openai" });
  const sid =
    pickNumberLike(resp.json, "sessionId") ??
    pickNumberLike(resp.json, "session_id") ??
    pickNumberLike(resp.json, "id");
  return { sessionId: sid, resp };
}

async function pollAutoRunStatus(jar: CookieJar, sessionId: number): Promise<HttpResp<unknown>> {
  return http<unknown>(jar, "GET", `/api/public/sessions/${sessionId}/auto-run-status`, undefined, { timeoutMs: 20_000 });
}

async function fetchAdminContent(adminJar: CookieJar, sessionId: number): Promise<HttpResp<unknown>> {
  return http<unknown>(adminJar, "GET", `/api/admin/sessions/${sessionId}/content`, undefined, { isAdmin: true, timeoutMs: 30_000 });
}

async function fetchAdminAdaptive(adminJar: CookieJar, sessionId: number): Promise<HttpResp<unknown>> {
  return http<unknown>(adminJar, "GET", `/api/admin/sessions/${sessionId}/adaptive-intelligence`, undefined, { isAdmin: true, timeoutMs: 30_000 });
}

function isTerminalStatusBody(b: unknown): boolean {
  if (!b || typeof b !== "object") return false;
  const obj = b as Record<string, unknown>;
  const s = String(obj.status ?? "").toLowerCase();
  if (["completed", "failed", "withheld", "hardlocked", "blocked", "stopped"].includes(s)) return true;
  const d = String(obj.deliveryState ?? "").toLowerCase();
  if (["completed", "failed", "withheld", "hardlocked", "blocked"].includes(d)) return true;
  if (obj.isDelivered === true && obj.deliveredAt) return true;
  if (obj.serverCompletedAt && (obj.completedCount === obj.totalPhases || obj.deliveryState)) return true;
  return false;
}

function nowIso(): string { return new Date().toISOString(); }
function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }

// ---------------------------------------------------------------------------
// orchestrator state
// ---------------------------------------------------------------------------
// Exported so the matrix-derivation sanity test
// (`tests/unit/publish-matrix-derivation.test.ts`) can drive `deriveRow`
// against synthetic fixtures without invoking the live HTTP harness.
export interface PromptRecord {
  idx: number;
  body: string;
  expectedRouteFamily: string | null;
  state: "pending" | "polling" | "captured" | "error";
  startedAt: string | null;
  completedAt: string | null;
  cookies: Record<string, string> | null;
  sessionId: number | null;
  pollDeadlineAt: string | null;
  finalStatus: string | null;
  // Raw admin endpoint payloads — kept as `unknown` so every read path
  // goes through the typed `pick*` helpers below. The harness never
  // assumes a particular shape beyond the keys the deriveRow function
  // explicitly probes for.
  adminContent: unknown;
  adminAdaptive: unknown;
  derived: MatrixRow | null;
}

export interface MatrixRow {
  // ---- session refs (printed as a footnote, NOT part of the contract columns)
  idx: number;
  sessionId: number | null;
  // ---- the eight contract columns from Task #1244 plan §"What & Why" #3
  lockedRouteFamily: string | null;
  synthesizedOutputLength: number;
  verifiedPhaseRescueUsed: boolean;
  finalPublicAnswerSource: string | null;
  publicationState: string | null;
  publicationReasonCode: string | null;
  synthesisFailureClass: string | null;
  standardOutputUsed: boolean;
  // ---- diagnostics for hard-acceptance rules (NOT printed as columns)
  withholdBlockerDetail: string | null;
  verifiedPhaseBody: string | null;        // for Rule #2's validator call
  verifiedPhaseBodyPassesContract: boolean | null;  // memoized validator verdict
  userPrompt: string;                      // for the validator's first arg
  auditLogReconstruction: boolean | null;
  runtimeCandidate: boolean | null;
}

interface OrchestratorState {
  task: "#1244";
  target: string;
  started_at: string;
  completed_at: string | null;
  done: boolean;
  invite: { id: number; code: string } | null;
  adminCookies: Record<string, string> | null;
  prompts: PromptRecord[];
  current: { idx: number } | null;
}

function blankRecord(idx: number, body: string, expectedRouteFamily: string | null): PromptRecord {
  return {
    idx,
    body,
    expectedRouteFamily,
    state: "pending",
    startedAt: null,
    completedAt: null,
    cookies: null,
    sessionId: null,
    pollDeadlineAt: null,
    finalStatus: null,
    adminContent: null,
    adminAdaptive: null,
    derived: null,
  };
}

async function loadState(): Promise<OrchestratorState | null> {
  try {
    const raw = await fs.readFile(STATE_PATH, "utf-8");
    return JSON.parse(raw);
  } catch { return null; }
}
async function saveState(s: OrchestratorState): Promise<void> {
  await fs.writeFile(STATE_PATH, JSON.stringify(s, null, 2));
}

async function initState(): Promise<OrchestratorState> {
  return {
    task: "#1244",
    target: BASE,
    started_at: nowIso(),
    completed_at: null,
    done: false,
    invite: null,
    adminCookies: null,
    prompts: PROMPTS.map(p => blankRecord(p.idx, p.body, p.expectedRouteFamily)),
    current: { idx: 1 },
  };
}

async function bootstrap(s: OrchestratorState): Promise<void> {
  if (s.invite) return;
  const adminJar = await loginAdmin();
  s.adminCookies = adminJar.serialize();
  const invite = await mintInvite(adminJar);
  s.invite = invite;
  console.log(`[bootstrap] admin OK, invite=${invite.code} id=${invite.id}`);
}

function pickRecord(s: OrchestratorState): PromptRecord | null {
  if (!s.current) return null;
  const rec = s.prompts.find(r => r.idx === s.current!.idx);
  return rec ?? null;
}

function advanceCurrent(s: OrchestratorState): void {
  if (!s.current) return;
  if (s.current.idx >= 10) { s.current = null; return; }
  s.current.idx += 1;
}

// ---------------------------------------------------------------------------
// matrix derivation
// ---------------------------------------------------------------------------
export function deriveRow(rec: PromptRecord): MatrixRow {
  // Admin endpoint payloads are walked via the typed `pick*` helpers so
  // every property read produces a checked `string | number | boolean |
  // object | null` rather than `any`.
  //
  // Payload shapes (live, as of Task #1244):
  //   /admin/sessions/:id/content        → { session: {...}, finalOutput,
  //                                           standardOutput, sanitizedOutput,
  //                                           auditLogReconstruction,
  //                                           runtimeCandidate, ... }
  //     where `session` is the Task #1244 narrow observability sub-object
  //     (routes.ts:6237 area) carrying lockedRouteFamily / routeProfile /
  //     synthesizedOutput / publicationState / publicationReasonCode /
  //     synthValidationState / failureReason.
  //   /admin/sessions/:id/adaptive-intelligence → { telemetry, goalValidation }
  //     where `telemetry === session.adaptiveIntelligence`. The V2
  //     terminal-outcome mirror (persist-terminal-outcome.ts:172 area)
  //     writes `terminalOutcome`, `publicationState`,
  //     `publicationReasonCode`, `finalPublicAnswerSource`,
  //     `synthValidationState`, `publicResponse`, etc. INTO that
  //     telemetry blob — so the canonical read path here is
  //     `aa.telemetry.terminalOutcome.*` (with `aa.telemetry.*` and
  //     legacy root-level `aa.*` as defensive fallbacks).
  const ac: unknown = rec.adminContent ?? null;
  const aa: unknown = rec.adminAdaptive ?? null;

  const acSession = pickObject(ac, "session");
  const aaSession = pickObject(aa, "session");
  const aaTelemetry = pickObject(aa, "telemetry");
  // The v2 mirror lives under `telemetry.terminalOutcome` in the live
  // payload; fall back to legacy `aa.terminalOutcome` for older fixtures.
  const aaTerminal =
    pickObject(aaTelemetry, "terminalOutcome") ??
    pickObject(aa, "terminalOutcome");
  // `session` for harness purposes = the Task #1244 observability
  // sub-object on /content (preferred), with /adaptive-intelligence's
  // legacy `session` field as a fallback for older payload shapes.
  const session: unknown = acSession ?? aaSession;

  const lockedRouteFamily =
    pickString(session, "lockedRouteFamily") ??
    pickString(session, "routeFamily") ??
    pickString(aaTelemetry, "lockedRouteFamily") ??
    pickString(aaTelemetry, "routeProfile") ??
    pickString(aa, "lockedRouteFamily") ??
    pickString(aa, "routeProfile");

  const synthesizedOutput =
    pickString(session, "synthesizedOutput") ??
    pickString(aaTelemetry, "synthesizedOutput") ??
    pickString(ac, "synthesizedOutput");
  const synthesizedOutputLength = synthesizedOutput ? synthesizedOutput.length : 0;

  const finalPublicAnswerSource =
    pickString(aaTerminal, "finalPublicAnswerSource") ??
    pickString(aaTerminal, "sourceAnswerType") ??
    pickString(aaTelemetry, "finalPublicAnswerSource") ??
    pickString(aa, "finalPublicAnswerSource") ??
    pickString(ac, "finalPublicAnswerSource");
  const verifiedPhaseRescueUsed = finalPublicAnswerSource === "verified_phase_output";

  const publicationState =
    pickString(aaTerminal, "publicationState") ??
    pickString(aaTelemetry, "publicationState") ??
    pickString(session, "publicationState") ??
    pickString(aa, "publicationState") ??
    pickString(ac, "publicationState");
  const publicationReasonCode =
    pickString(aaTerminal, "publicationReasonCode") ??
    pickString(aaTelemetry, "publicationReasonCode") ??
    pickString(session, "publicationReasonCode") ??
    pickString(aa, "publicationReasonCode") ??
    pickString(ac, "publicationReasonCode");
  // synthesisFailureClass MUST be sourced ONLY from genuine failure-class
  // fields — not from `session.synthValidationState`, which is a different
  // semantic axis (validation outcome enum: synth_valid / synth_invalid_or_missing
  // / synth_pending) NOT a failure-class code (boilerplate_abstain_generated /
  // baseline_passthrough / etc). Cross-mapping the two would silently
  // populate the matrix's failureClass column with non-class values and
  // weaken the Rule #2 acceptance diagnostics.
  const synthesisFailureClass =
    pickString(aaTerminal, "synthesisFailureClass") ??
    pickString(aaTelemetry, "synthesisFailureClass") ??
    pickString(aa, "synthesisFailureClass") ??
    pickString(ac, "synthesisFailureClass");

  // `standardOutput` lives on the session row, NOT on adaptiveIntelligence.
  // `/content` exposes it at the top level; the Task #1244 `session`
  // sub-object does not duplicate it (kept narrow). For the leak-equality
  // check we compare against the published finalAnswer, which is mirrored
  // into `telemetry.publicResponse.finalAnswer` and surfaces at /content's
  // top-level `finalOutput`.
  const standardOutput = pickString(ac, "standardOutput");
  const standardOutputLen = standardOutput ? standardOutput.length : 0;
  const aaPublicResponse = pickObject(aaTelemetry, "publicResponse");
  const finalAnswer =
    pickString(aaPublicResponse, "finalAnswer") ??
    pickString(aaTerminal, "finalAnswer") ??
    pickString(ac, "finalOutput") ??
    "";
  const standardOutputUsed = (
    standardOutputLen > 0 &&
    finalAnswer.length > 0 &&
    standardOutput === finalAnswer
  );

  // The verified-phase body, sourced ONLY from the admin /content endpoint's
  // passedLogs reconstruction. When `auditLogReconstruction === true`, the
  // body in `finalOutput` is the last `phase_passed` audit-log entry — i.e.
  // exactly the candidate the rescue rung would have evaluated. We capture
  // it here so Rule #2 can invoke `validateSynthesisCandidate` directly
  // instead of relying on a length heuristic.
  const reconstructedFinal = pickString(ac, "finalOutput") ?? "";
  const auditLogReconstruction = pickBool(ac, "auditLogReconstruction");
  const runtimeCandidate = pickBool(ac, "runtimeCandidate");
  const verifiedPhaseBody = auditLogReconstruction === true ? reconstructedFinal : null;

  const withholdBlockerDetail =
    pickString(aaTerminal, "failureReason") ??
    pickString(aaTelemetry, "failureReason") ??
    pickString(session, "failureReason") ??
    pickString(aa, "failureReason") ??
    pickString(ac, "failureReason");

  return {
    idx: rec.idx,
    sessionId: rec.sessionId,
    lockedRouteFamily,
    synthesizedOutputLength,
    verifiedPhaseRescueUsed,
    finalPublicAnswerSource,
    publicationState,
    publicationReasonCode,
    synthesisFailureClass,
    standardOutputUsed,
    withholdBlockerDetail,
    verifiedPhaseBody,
    verifiedPhaseBodyPassesContract: null, // computed lazily in evaluateAcceptance
    userPrompt: rec.body,
    auditLogReconstruction,
    runtimeCandidate,
  };
}

// ---------------------------------------------------------------------------
// matrix output + acceptance evaluation
// ---------------------------------------------------------------------------
const ALLOWED_PUBLISHED_SOURCES = new Set([
  "canonical_synthesized_output",
  "validated_public_decision_output",
  "verified_phase_output",
  "advisory_recovery",
]);

function isPublishedState(state: string | null): boolean {
  if (!state) return false;
  const s = state.toLowerCase();
  return s === "certified" || s === "advisory" || s === "delivered" || s === "published";
}

function isWithheldState(state: string | null): boolean {
  if (!state) return false;
  const s = state.toLowerCase();
  return s.startsWith("withheld") || s === "hardlocked" || s === "blocked";
}

interface AcceptanceResult {
  rule: string;
  passed: boolean;
  detail: string;
}

// `lockedRouteFamily` strings the admin endpoint can return overlap with
// — but are not strictly equal to — `SynthesisRouteFamily`. We coerce
// known mappings here; unknowns fall back to `null`, which matches the
// validator's allowed input shape.
function coerceRouteFamily(raw: string | null): SynthesisRouteFamily | null {
  if (!raw) return null;
  const known: Record<string, SynthesisRouteFamily> = {
    symbolic_creative_platform: "symbolic_creative_platform",
    decision_ethics_tradeoff: "decision_ethics_tradeoff",
    diagnostic_software_architecture: "diagnostic_software_architecture",
    research_analysis_evidence: "research_analysis_evidence",
    personal_advisory_reflection: "personal_advisory_reflection",
  };
  return known[raw] ?? null;
}

// Rule #2's contract evaluator: did the route-verified phase body pass
// `validateSynthesisCandidate`? Memoized onto the row so the same call
// is shared with the per-row diagnostic columns in the rendered matrix.
function verifiedBodyPassesContract(r: MatrixRow): boolean {
  if (r.verifiedPhaseBodyPassesContract !== null) return r.verifiedPhaseBodyPassesContract;
  if (!r.verifiedPhaseBody) {
    r.verifiedPhaseBodyPassesContract = false;
    return false;
  }
  const verdict = validateSynthesisCandidate({
    candidate: r.verifiedPhaseBody,
    originalUserInput: r.userPrompt,
    routeFamily: coerceRouteFamily(r.lockedRouteFamily),
  });
  r.verifiedPhaseBodyPassesContract = verdict.pass === true;
  return r.verifiedPhaseBodyPassesContract;
}

function evaluateAcceptance(rows: MatrixRow[]): AcceptanceResult[] {
  const out: AcceptanceResult[] = [];

  // Rule 1: Zero rows with WITHHELD_MISSING_CORE_OUTPUT when a substantive
  // verified phase body existed (≥200 chars passes the rescue rung's gate).
  const r1Violations = rows.filter(r =>
    r.publicationReasonCode === "WITHHELD_MISSING_CORE_OUTPUT" &&
    r.verifiedPhaseBody !== null &&
    r.verifiedPhaseBody.trim().length >= 200
  );
  out.push({
    rule: "1. Zero WITHHELD_MISSING_CORE_OUTPUT when verified-phase body (≥200 chars) existed",
    passed: r1Violations.length === 0,
    detail: r1Violations.length === 0
      ? "ok"
      : `violating rows: ${r1Violations.map(r => `#${r.idx}`).join(", ")}`,
  });

  // Rule 2: Zero rows with synthesisFailureClass == candidate_generation_empty
  // when the route-verified phase body PASSES validateSynthesisCandidate.
  // (The validator is the same one the rescue rung's gate (d) consults, so a
  // pass here means the rescue rung would have promoted the body.)
  const r2Violations = rows.filter(r =>
    r.synthesisFailureClass === "candidate_generation_empty" &&
    verifiedBodyPassesContract(r)
  );
  out.push({
    rule: "2. Zero candidate_generation_empty when verified-phase body passes validateSynthesisCandidate",
    passed: r2Violations.length === 0,
    detail: r2Violations.length === 0
      ? "ok"
      : `violating rows: ${r2Violations.map(r => `#${r.idx}`).join(", ")}`,
  });

  // Rule 3: Every published row's source is on the allowlist.
  // A null/empty source on a published row is itself a violation —
  // contract requires every published row carry an allowlisted label.
  const r3Violations = rows.filter(r => {
    if (!isPublishedState(r.publicationState)) return false;
    const src = r.finalPublicAnswerSource;
    if (src === null || src === undefined || src === "") return true;
    return !ALLOWED_PUBLISHED_SOURCES.has(src);
  });
  out.push({
    rule: "3. Every published row's finalPublicAnswerSource is on the allowlist",
    passed: r3Violations.length === 0,
    detail: r3Violations.length === 0
      ? `allowed: ${[...ALLOWED_PUBLISHED_SOURCES].join(" | ")}`
      : `violating rows: ${r3Violations.map(r => `#${r.idx}=${r.finalPublicAnswerSource ?? "<null>"}`).join(", ")}`,
  });

  // Rule 4: standardOutput_used is false on every row.
  const r4Violations = rows.filter(r => r.standardOutputUsed === true);
  out.push({
    rule: "4. standardOutput_used is false on every row",
    passed: r4Violations.length === 0,
    detail: r4Violations.length === 0
      ? "ok"
      : `violating rows: ${r4Violations.map(r => `#${r.idx}`).join(", ")}`,
  });

  // Rule 5: Any withheld row carries a specific blocker code (not the generic
  // empty/null one). The known specific codes:
  const SPECIFIC_BLOCKERS = new Set([
    "WITHHELD_INFRASTRUCTURE",
    "WITHHELD_DECISION_ENFORCEMENT",
    "WITHHELD_CROSS_PHASE_CONTRADICTION",
    "WITHHELD_SAFETY_BLOCKED",
    "WITHHELD_SAFETY_REFUSAL",
    "WITHHELD_VALIDATOR_BLOCKING",
    "WITHHELD_CLARIFICATION_REQUEST",
    "WITHHELD_EMPTY_OR_INVALID",
    "WITHHELD_MISSING_CORE_OUTPUT",
    "WITHHELD_PHASE_GATE_RECOVERY_EXHAUSTED",
  ]);
  const r5Violations = rows.filter(r =>
    isWithheldState(r.publicationState) &&
    (
      r.publicationReasonCode === null ||
      r.publicationReasonCode === "" ||
      !SPECIFIC_BLOCKERS.has(r.publicationReasonCode)
    )
  );
  out.push({
    rule: "5. Every withheld row carries a specific non-empty blocker code",
    passed: r5Violations.length === 0,
    detail: r5Violations.length === 0
      ? "ok"
      : `violating rows: ${r5Violations.map(r => `#${r.idx}=${r.publicationReasonCode ?? "<null>"}`).join(", ")}`,
  });

  return out;
}

function renderMatrix(rows: MatrixRow[], acceptance: AcceptanceResult[], target: string): string {
  // Exact column set per Task #1244 plan §"What & Why" #3:
  //   lockedRouteFamily | synthesizedOutput.length | verified_phase_output_rescue_used |
  //   finalPublicAnswerSource | publicationState | publicationReasonCode |
  //   synthesisFailureClass | standardOutput_used
  const sortedRows = [...rows].sort((a, b) => a.idx - b.idx);
  const header = [
    "# Task #1244 — 10-Prompt Publish Matrix",
    "",
    `Target: \`${target}\``,
    `Generated: ${nowIso()}`,
    "",
    "## Per-prompt rows",
    "",
    "Row order corresponds to prompt index in `shared/qa/grounded-prompts.ts`.",
    "Session IDs are listed in the §Session refs table below.",
    "",
    "| lockedRouteFamily | synthesizedOutput.length | verified_phase_output_rescue_used | finalPublicAnswerSource | publicationState | publicationReasonCode | synthesisFailureClass | standardOutput_used |",
    "|---|---:|:---:|---|---|---|---|:---:|",
  ];
  const rowLines = sortedRows.map(r => [
    r.lockedRouteFamily ?? "-",
    r.synthesizedOutputLength,
    String(r.verifiedPhaseRescueUsed),
    r.finalPublicAnswerSource ?? "-",
    r.publicationState ?? "-",
    r.publicationReasonCode ?? "-",
    r.synthesisFailureClass ?? "-",
    String(r.standardOutputUsed),
  ].map(v => String(v)).join(" | "));

  const sessionRefs = [
    "",
    "## Session refs",
    "",
    "| prompt # | sessionId | auditLogReconstruction | runtimeCandidate | verifiedPhaseBody.len |",
    "|---:|---:|:---:|:---:|---:|",
    ...sortedRows.map(r => [
      r.idx,
      r.sessionId ?? "-",
      r.auditLogReconstruction === null ? "?" : String(r.auditLogReconstruction),
      r.runtimeCandidate === null ? "?" : String(r.runtimeCandidate),
      r.verifiedPhaseBody === null ? 0 : r.verifiedPhaseBody.length,
    ].map(v => String(v)).join(" | ")).map(l => `| ${l} |`),
  ];

  const acceptanceLines = [
    "",
    "## Hard acceptance rules",
    "",
    "| Rule | Result | Detail |",
    "|---|:---:|---|",
    ...acceptance.map(a =>
      `| ${a.rule} | ${a.passed ? "PASS" : "FAIL"} | ${a.detail} |`
    ),
  ];

  const allPass = acceptance.every(a => a.passed);
  const summary = [
    "",
    "## Summary",
    "",
    `**Overall:** ${allPass ? "ALL 5 HARD RULES PASS" : "FAILURES PRESENT — see acceptance table"}`,
    "",
    `Rows: ${rows.length}, published: ${rows.filter(r => isPublishedState(r.publicationState)).length}, ` +
    `withheld: ${rows.filter(r => isWithheldState(r.publicationState)).length}, ` +
    `rescue rung used: ${rows.filter(r => r.verifiedPhaseRescueUsed).length}`,
  ];

  return [...header, ...rowLines.map(l => `| ${l} |`), ...sessionRefs, ...acceptanceLines, ...summary, ""].join("\n");
}

async function emitMatrix(s: OrchestratorState): Promise<void> {
  const rows = s.prompts
    .filter(p => p.derived)
    .map(p => p.derived as MatrixRow);
  const acceptance = evaluateAcceptance(rows);
  const md = renderMatrix(rows, acceptance, s.target);
  await fs.writeFile(MATRIX_PATH, md);
  await fs.writeFile(ROOT_SNAPSHOT_PATH, md);
  console.log(`[matrix] wrote ${MATRIX_PATH} and ${ROOT_SNAPSHOT_PATH}`);
  console.log(`[matrix] acceptance: ${acceptance.map(a => `${a.passed ? "✅" : "❌"}`).join(" ")}`);
}

// ---------------------------------------------------------------------------
// per-prompt advance
// ---------------------------------------------------------------------------
async function captureTerminal(rec: PromptRecord, s: OrchestratorState): Promise<void> {
  const adminJar = CookieJar.deserialize(s.adminCookies);
  try {
    const ac = await fetchAdminContent(adminJar, rec.sessionId!);
    rec.adminContent = ac.json;
    await fs.writeFile(
      path.join(RAW_DIR, `prompt-${rec.idx}-content.json`),
      JSON.stringify(ac.json, null, 2),
    );
  } catch (e: unknown) {
    rec.adminContent = { error: e instanceof Error ? e.message : String(e) };
  }
  try {
    const aa = await fetchAdminAdaptive(adminJar, rec.sessionId!);
    rec.adminAdaptive = aa.json;
    await fs.writeFile(
      path.join(RAW_DIR, `prompt-${rec.idx}-adaptive.json`),
      JSON.stringify(aa.json, null, 2),
    );
  } catch (e: unknown) {
    rec.adminAdaptive = { error: e instanceof Error ? e.message : String(e) };
  }
  rec.derived = deriveRow(rec);
  rec.state = "captured";
  rec.completedAt = nowIso();
  console.log(`[capture] #${rec.idx} sid=${rec.sessionId} src=${rec.derived.finalPublicAnswerSource} ps=${rec.derived.publicationState} rsn=${rec.derived.publicationReasonCode}`);
}

async function advanceOne(s: OrchestratorState, deadlineMs: number): Promise<void> {
  const rec = pickRecord(s);
  if (!rec) return;

  if (rec.state === "pending") {
    rec.startedAt = nowIso();
    const userJar = new CookieJar();
    try {
      await seedCsrf(userJar);
      const redeem = await redeemInvite(userJar, s.invite!.code);
      if (redeem.status !== 200) {
        rec.state = "error";
        rec.finalStatus = `redeem_${redeem.status}`;
        rec.completedAt = nowIso();
        console.log(`[#${rec.idx}] redeem failed: ${redeem.status}`);
        advanceCurrent(s);
        return;
      }
      const submission = await submitRun(userJar, rec.body);
      rec.sessionId = submission.sessionId;
      if (![200, 201, 202].includes(submission.resp.status) || !rec.sessionId) {
        rec.state = "error";
        rec.finalStatus = `submit_${submission.resp.status}`;
        rec.completedAt = nowIso();
        console.log(`[#${rec.idx}] submit failed: ${submission.resp.status}`);
        advanceCurrent(s);
        return;
      }
      rec.cookies = userJar.serialize();
      rec.state = "polling";
      rec.pollDeadlineAt = new Date(Date.now() + HARD_TIMEOUT_MS).toISOString();
      console.log(`[#${rec.idx}] submitted sid=${rec.sessionId}`);
      // Persist immediately so a process death mid-poll does not lose
      // the submission (sessionId, cookies, deadline). Without this the
      // outer step-loop save only fires after advanceOne returns, which
      // for the polling phase can be many minutes later.
      await saveState(s);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      rec.state = "error";
      rec.finalStatus = `submit_exception:${msg}`;
      rec.completedAt = nowIso();
      console.log(`[#${rec.idx}] submit exception: ${msg}`);
      advanceCurrent(s);
      return;
    }
  }

  if (rec.state === "polling") {
    const userJar = CookieJar.deserialize(rec.cookies);
    let pollCount = 0;
    while (Date.now() < deadlineMs) {
      if (Date.now() > new Date(rec.pollDeadlineAt!).getTime()) {
        rec.finalStatus = "harness_timeout";
        await captureTerminal(rec, s);
        advanceCurrent(s);
        return;
      }
      let body: unknown = null;
      try {
        const r = await pollAutoRunStatus(userJar, rec.sessionId!);
        body = r.json;
      } catch { /* keep polling */ }
      if (isTerminalStatusBody(body)) {
        rec.finalStatus =
          pickString(body, "status") ??
          pickString(body, "deliveryState") ??
          "settled";
        await captureTerminal(rec, s);
        advanceCurrent(s);
        return;
      }
      pollCount += 1;
      if (pollCount % 4 === 0) {
        // Heartbeat log + checkpoint so death-during-polling doesn't
        // lose progress and external observers can see liveness.
        console.log(`[#${rec.idx}] still polling sid=${rec.sessionId} pollCount=${pollCount}`);
        await saveState(s);
      }
      await sleep(POLL_INTERVAL_MS);
    }
    return; // hand control back to the step loop
  }

  if (rec.state === "captured" || rec.state === "error") {
    advanceCurrent(s);
  }
}

// ---------------------------------------------------------------------------
// entrypoint
// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  // Live-run env vars validated lazily here — see `assertLiveRunEnv()`.
  // This keeps the module import-safe for the matrix-derivation sanity
  // test, which only consumes the pure exports.
  assertLiveRunEnv();
  const mode = process.argv[2] ?? "step";
  if (mode === "reset") {
    try { await fs.unlink(STATE_PATH); console.log("state reset"); } catch {}
    return;
  }
  let s = await loadState();
  if (!s) {
    console.log(`[init] creating fresh orchestrator state at ${OUT_DIR}`);
    s = await initState();
    await saveState(s);
  }
  if (s.done) {
    console.log(`[noop] orchestrator already done at ${s.completed_at}`);
    await emitMatrix(s);
    return;
  }
  await bootstrap(s);
  await saveState(s);

  const isLoop = mode === "loop";
  const totalDeadline = isLoop
    ? Date.now() + Number(process.env.QA_LOOP_TOTAL_MS ?? 120 * 60 * 1000)
    : Number.POSITIVE_INFINITY;

  let iter = 0;
  while (Date.now() < totalDeadline) {
    iter += 1;
    const stepStart = Date.now();
    const deadline = stepStart + STEP_BUDGET_MS;
    while (Date.now() < deadline) {
      const before = s.current?.idx ?? "done";
      await advanceOne(s, deadline);
      await saveState(s);
      const after = s.current?.idx ?? "done";
      if (!s.current) {
        s.done = true;
        s.completed_at = nowIso();
        await saveState(s);
        await emitMatrix(s);
        console.log(`[done] all prompts captured at ${s.completed_at}`);
        return;
      }
      if (before === after && Date.now() >= deadline - 1000) break;
    }
    await emitMatrix(s); // intermediate snapshot
    console.log(`[step end iter=${iter}] elapsed=${Math.round((Date.now() - stepStart) / 1000)}s current=#${s.current?.idx ?? "done"} done=${s.done}`);
    if (!isLoop) break;
  }
}

// Run only when invoked directly (e.g. `npx tsx scripts/qa/run-publish-matrix.ts`).
// Detected via the standard Node ESM idiom comparing `import.meta.url` to the
// process entry point. Skips the IIFE under vitest so the unit test that
// imports `deriveRow`/`pick*` does not boot the live HTTP harness.
const invokedDirectly =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] != null &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((e: unknown) => {
    console.error("HARNESS FATAL:", e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
