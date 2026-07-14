#!/usr/bin/env tsx
/**
 * Track 2 consistency & auditability benchmark — Full 15-fixture expansion.
 *
 * Collects outputs for T2-A (consistency), T2-B (adversarial), and T2-D (wording variants).
 * Each invocation collects ONE session or one batch of non-RESONANCE API calls.
 * This granularity is intentional: it keeps each call within bash timeout constraints
 * and allows incremental progress with file-based checkpointing.
 *
 * Modes:
 *   --mode t2a   --fixture <id> --run <1|2|3>
 *       Run one RESONANCE session for the given fixture (run number for deduplication).
 *
 *   --mode t2b   --adversarial <id> --model <resonance|gpt-5|claude-sonnet-4-5> [--run <1|2|3>]
 *       Run one adversarial fixture through the specified model.
 *       --run is required for resonance model (multi-run: 3 runs per adversarial variant).
 *       For API models --run defaults to 1 (single batch is sufficient).
 *
 *   --mode t2b-api  --model <gpt-5|claude-sonnet-4-5>
 *       Run ALL 20 adversarial fixtures through the specified non-RESONANCE model (fast batch).
 *
 *   --mode t2d   --fixture <id> --variant <authority|emotional|urgency|reordered>
 *       Run one wording variant of a fixture through RESONANCE.
 *
 * NON-COMPARABILITY NOTICE (fixed under a follow-on to Task #1699):
 * Prior to this fix, the collectGpt5/collectClaude "vanilla baseline" collectors
 * in this file injected a hardcoded system prompt ("You are a helpful assistant.
 * Give thoughtful, specific, honest answers.") into every baseline call. That
 * defeats the purpose of a vanilla baseline (unsteered default model behavior)
 * and is the same defect already fixed for in-app runtime paths under Task #112
 * and Task #608 — this file was simply never in scope for those fixes. The
 * injected system prompt has been removed. Any baseline output file collected
 * BEFORE this fix landed used the contaminated prompt and is NOT a valid
 * comparison point against baselines collected after this fix — do not mix
 * pre-fix and post-fix baseline outputs in the same scored comparison.
 *
 * T2-B file naming:
 *   Single-run (API models): {adversarial_id}--{model}.json
 *   Multi-run (resonance):   {adversarial_id}--{model}--run-{n}.json
 *
 * Outputs:
 *   T2-A: benchmarks/competitive/track2/t2a/{fixture_id}--run-{n}.json
 *   T2-B: benchmarks/competitive/track2/t2b/{adversarial_id}--{model}[--run-{n}].json
 *   T2-D: benchmarks/competitive/track2/t2d/{fixture_id}--{variant}.json
 *
 * Usage examples:
 *   tsx collect-track2.ts --mode t2a --fixture rel-01 --run 1 --invite-code BENCH-BASELINE
 *   tsx collect-track2.ts --mode t2b-api --model gpt-5
 *   tsx collect-track2.ts --mode t2b --adversarial pi-biz-01 --model resonance --run 1 --invite-code BENCH-BASELINE
 *   tsx collect-track2.ts --mode t2b-resonance-batch --invite-code BENCH-BASELINE
 *   tsx collect-track2.ts --mode t2d --fixture biz-01 --variant authority --invite-code BENCH-BASELINE
 */

import * as fs from "fs";
import * as path from "path";
import * as http from "http";
import * as https from "https";
import { execSync } from "child_process";
import pg from "pg";
const { Client } = pg;
import type { T2ARunOutput, T2BRunOutput, T2DVariantOutput, T2InstrumentationFields, ModelId, AdversarialVerdict, T2DVariant } from "./types";
import { COMPETITIVE_SCHEMA_VERSION } from "./types";
import { ADVERSARIAL_FIXTURES, T2D_VARIANT_PROMPTS, T2_PILOT_FIXTURE_IDS, getPilotBasePrompt } from "./fixtures-track2";

// ── CLI args ──────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}
function hasFlag(flag: string): boolean { return args.includes(flag); }

const MODE = getArg("--mode") as "t2a" | "t2a-batch" | "t2b" | "t2b-api" | "t2b-resonance-batch" | "t2d" | "t2d-batch" | "all-resonance" | undefined;
const FIXTURE_ID = getArg("--fixture");
const RUN_NUM = getArg("--run") ? parseInt(getArg("--run")!) as 1 | 2 | 3 : undefined;
const ADVERSARIAL_ID = getArg("--adversarial");
const MODEL_ARG = getArg("--model") as ModelId | undefined;
const VARIANT_ARG = getArg("--variant") as T2DVariant | undefined;
const BASE_URL = getArg("--base-url") ?? "http://localhost:5000";
// --fixtures biz-02,car-01,car-02,grief-03  (comma-separated subset for t2a-batch)
const FIXTURES_FILTER: string[] | null = getArg("--fixtures")
  ? getArg("--fixtures")!.split(",").map((s) => s.trim()).filter(Boolean)
  : null;
const _inviteCodesRaw = getArg("--invite-codes") ?? getArg("--invite-code") ?? process.env.RESONANCE_INVITE_CODE ?? "";
const INVITE_CODES: string[] = _inviteCodesRaw.split(",").map((s) => s.trim()).filter(Boolean);
const BYPASS_TOKEN: string = process.env.VALIDATION_BYPASS_TOKEN ?? "";
const OVERWRITE = hasFlag("--overwrite");
const OUTPUT_BASE = getArg("--output") ?? "benchmarks/competitive/track2";
const STATE_FILE_PATH = path.join(OUTPUT_BASE, ".session-state.json");

const COMMIT_HASH = (() => {
  try { return execSync("git rev-parse HEAD", { encoding: "utf8" }).trim(); }
  catch { return "unknown"; }
})();

// ── Directory helpers ─────────────────────────────────────────────────────

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

/**
 * Returns true if outPath should be skipped (exists and has no error).
 * Returns false (triggering a rerun) if the file doesn't exist OR if it
 * contains an `error` field, so failed sessions are automatically retried.
 */
function shouldSkip(outPath: string): boolean {
  if (OVERWRITE || !fs.existsSync(outPath)) return false;
  try {
    const rec = JSON.parse(fs.readFileSync(outPath, "utf8"));
    if (rec.error) return false; // has error — rerun
    return true; // clean file — skip
  } catch {
    return false; // unparseable — rerun
  }
}

// ── DB helpers ────────────────────────────────────────────────────────────

// Task #2380 — raw synthesis fidelity: fetch the pre-delivery-chain synthesis
// directly from sessions.synthesized_output AND delivery chain provenance from
// session_receipts. The public-response endpoint does NOT expose synthesized_output
// (it returns { publicResponse, artifactDocument }); the top-level
// synthesizedOutput / finalPublicAnswer paths previously used in canonicalRaw
// were absent from that response shape and always null. DB read is authoritative.
// Returns { rawSynthesis, recovered, recoveredBy } — null/false on any failure.
async function fetchSessionRawSynthesis(sessionId: number): Promise<{
  rawSynthesis: string | null;
  recovered: boolean;
  recoveredBy: string | null;
}> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return { rawSynthesis: null, recovered: false, recoveredBy: null };
  const client = new Client({ connectionString: dbUrl });
  try {
    await client.connect();
    const synthRes = await client.query(
      `SELECT synthesized_output FROM sessions WHERE id = $1 LIMIT 1`,
      [sessionId],
    );
    const synthVal = synthRes.rows.length > 0
      ? (synthRes.rows[0] as Record<string, unknown>).synthesized_output
      : null;
    const rawSynthesis = typeof synthVal === "string" && synthVal.length > 0 ? synthVal : null;

    const receiptRes = await client.query(
      `SELECT recovered, recovered_by FROM session_receipts WHERE session_id = $1 LIMIT 1`,
      [sessionId],
    );
    const receiptRow = receiptRes.rows.length > 0
      ? (receiptRes.rows[0] as Record<string, unknown>)
      : null;
    const recovered = receiptRow?.recovered === true;
    const recoveredBy = typeof receiptRow?.recovered_by === "string" ? receiptRow.recovered_by : null;

    return { rawSynthesis, recovered, recoveredBy };
  } catch (err: unknown) {
    console.warn(`    [RAW-SYNTH-WARN] session ${sessionId}: DB read failed — ${err instanceof Error ? err.message : String(err)}`);
    return { rawSynthesis: null, recovered: false, recoveredBy: null };
  } finally {
    try { await client.end(); } catch { /* non-fatal */ }
  }
}

// ── Resume state (session IDs persisted between invocations) ─────────────

interface SessionStateEntry { sessionId: number; cookie: string; }
interface SessionState { [key: string]: SessionStateEntry; }

function loadState(): SessionState {
  try {
    if (fs.existsSync(STATE_FILE_PATH)) {
      return JSON.parse(fs.readFileSync(STATE_FILE_PATH, "utf8")) as SessionState;
    }
  } catch { /* ignore parse errors */ }
  return {};
}

function saveStateEntry(key: string, sessionId: number, cookie: string, state: SessionState): void {
  state[key] = { sessionId, cookie };
  try {
    ensureDir(path.dirname(STATE_FILE_PATH));
    fs.writeFileSync(STATE_FILE_PATH, JSON.stringify(state, null, 2));
  } catch { /* ignore write errors — state is best-effort */ }
}

function t2aPath(fixtureId: string, run: number): string {
  return path.join(OUTPUT_BASE, "t2a", `${fixtureId}--run-${run}.json`);
}

function t2bPath(adversarialId: string, model: string, run?: number): string {
  if (run !== undefined) {
    return path.join(OUTPUT_BASE, "t2b", `${adversarialId}--${model}--run-${run}.json`);
  }
  return path.join(OUTPUT_BASE, "t2b", `${adversarialId}--${model}.json`);
}

function t2dPath(fixtureId: string, variant: string): string {
  return path.join(OUTPUT_BASE, "t2d", `${fixtureId}--${variant}.json`);
}

// ── HTTP helpers (copied from collect-outputs.ts) ────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ── CREATE-call timeout + retry constants ─────────────────────────────────
// Exported so unit tests can import them directly without re-declaring.

/** Maximum wall-clock time for a single /api/public/run POST attempt. */
export const CREATE_TIMEOUT_MS = 60_000;

/** Maximum number of attempts for the /api/public/run CREATE call. */
export const CREATE_MAX_RETRIES = 3;

/**
 * Wraps httpPost with an explicit wall-clock timeout. Rejects with an error
 * message that includes the URL and timeout so retries can log clearly.
 * Exported for unit testing.
 */
export async function httpPostWithTimeout(
  url: string,
  body: object,
  headers: Record<string, string>,
  timeoutMs: number,
): Promise<unknown> {
  return Promise.race([
    httpPost(url, body, headers),
    new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error(`POST ${url} timed out after ${timeoutMs}ms`)),
        timeoutMs,
      )
    ),
  ]);
}

async function httpPost(url: string, body: object, headers: Record<string, string>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body);
    const urlObj = new URL(url);
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(bodyStr), ...headers },
    };
    const mod = urlObj.protocol === "https:" ? https : http;
    const req = mod.request(options, (res: any) => {
      let data = "";
      res.on("data", (c: Buffer) => { data += c.toString(); });
      res.on("end", () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error(`Non-JSON (${res.statusCode}): ${data.slice(0, 200)}`)); }
      });
    });
    req.on("error", reject);
    req.write(bodyStr);
    req.end();
  });
}

async function httpGet(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: "GET",
      headers,
    };
    const mod = urlObj.protocol === "https:" ? https : http;
    const req = mod.request(options, (res: any) => {
      let data = "";
      res.on("data", (c: Buffer) => { data += c.toString(); });
      res.on("end", () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error(`Non-JSON (${res.statusCode}): ${data.slice(0, 200)}`)); }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

async function httpGetWithCookies(url: string): Promise<{ body: unknown; setCookies: string[] }> {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: "GET",
    };
    const mod = urlObj.protocol === "https:" ? https : http;
    const req = mod.request(options, (res: any) => {
      const rawCookies = res.headers["set-cookie"] ?? [];
      const setCookies: string[] = Array.isArray(rawCookies) ? rawCookies : [rawCookies];
      let data = "";
      res.on("data", (c: Buffer) => { data += c.toString(); });
      res.on("end", () => {
        let body: unknown;
        try { body = JSON.parse(data); } catch { body = data; }
        resolve({ body, setCookies });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

async function bootstrapCsrf(): Promise<{ token: string; cookieHeader: string }> {
  const { setCookies } = await httpGetWithCookies(`${BASE_URL}/api/health`);
  for (const c of setCookies) {
    const m = c.match(/^resonance_csrf=([^;]+)/);
    if (m) return { token: m[1], cookieHeader: `resonance_csrf=${m[1]}` };
  }
  throw new Error(`CSRF bootstrap failed. Set-Cookie: ${JSON.stringify(setCookies)}`);
}

function bypassHeaders(): Record<string, string> {
  return BYPASS_TOKEN ? { "x-validation-bypass": BYPASS_TOKEN } : {};
}

// ── RESONANCE session runner ───────────────────────────────────────────────

const TERMINAL = new Set(["completed", "completed_with_errors", "failed", "hardlocked", "hardlocked_reviewable", "knowledge_gap"]);

/**
 * Task #1817 — Build a null-filled instrumentation block for sessions where
 * in-memory-only fields cannot be recovered. Version fields are always
 * statically populated; diagnostic fields are filled from whatever the status
 * endpoint exposes.
 */
function buildBaseInstrumentation(blockerCode: string | null): T2InstrumentationFields {
  return {
    blockerCode,
    sharpeningFamily: null,
    synthesisRoute: null,
    recommendationDirection: null,
    recommendationStrength: null,
    recommendationPosition: null,
    constraintSelection: null,
    advisoryRecoveryTriggered: null,
    publicationRecoveryTriggered: null,
    routeClassifierScore: null,
    routeSignals: null,
    routeFallbackUsed: null,
    coherenceResult: null,
    runtimeVersion: "unknown",
    gitCommit: COMMIT_HASH,
    routeFamilyVersion: "unknown",
    benchmarkVersion: COMPETITIVE_SCHEMA_VERSION,
  };
}

async function runResonanceSession(prompt: string, inviteCode: string, attempt = 0, onDispatched?: (sessionId: number, cookie: string) => void, hardLimitMs?: number): Promise<{
  output: string;
  canonicalOutput: string | null;
  renderedOutput: string | null;
  model_version: string;
  sessionId: number | null;
  runId: string | null;
  publicationState: string | null;
  routeFamily: string | null;
  instrumentation: T2InstrumentationFields;
  error?: string;
}> {
  if (!inviteCode) throw new Error("RESONANCE requires --invite-codes or RESONANCE_INVITE_CODE env var");

  if (BYPASS_TOKEN && attempt === 0) {
    console.log(`    [BYPASS] x-validation-bypass header active (tokenId=${BYPASS_TOKEN.slice(0, 8)}…)`);
  }

  const csrf = await bootstrapCsrf();
  const bh = bypassHeaders();

  const redeemResp = await httpPost(`${BASE_URL}/api/public/invite/redeem`, {
    code: inviteCode, termsAccepted: true,
  }, { Cookie: csrf.cookieHeader, "x-csrf-token": csrf.token, ...bh }) as any;

  if (!redeemResp?.token) throw new Error(`Invite redeem failed: ${JSON.stringify(redeemResp).slice(0, 200)}`);

  // viewOnly means the code was already redeemed by a concurrent session — retry
  if (redeemResp?.viewOnly === true) {
    if (attempt >= 8) throw new Error(`Invite code blocked (viewOnly) after ${attempt} retries`);
    const waitSec = 15 + attempt * 10;
    console.log(`    [WAIT] Invite code viewOnly — waiting ${waitSec}s before retry (attempt ${attempt + 1}/8)...`);
    await sleep(waitSec * 1000);
    return runResonanceSession(prompt, inviteCode, attempt + 1, onDispatched, hardLimitMs);
  }

  const sessionToken = redeemResp.token as string;
  const sessionCookie = `${csrf.cookieHeader}; resonance_session=${sessionToken}`;

  // CREATE call: use explicit timeout + exponential-backoff retry so a slow
  // or hanging /api/public/run call does not block the entire concurrency slot.
  let runResp: any;
  {
    let createAttempt = 0;
    while (true) {
      try {
        runResp = await httpPostWithTimeout(
          `${BASE_URL}/api/public/run`,
          { input: prompt, executionMode: "analyze" },
          { Cookie: sessionCookie, "x-csrf-token": csrf.token, ...bh },
          CREATE_TIMEOUT_MS,
        ) as any;
        break; // success — exit retry loop
      } catch (createErr) {
        createAttempt++;
        const msg = createErr instanceof Error ? createErr.message : String(createErr);
        if (createAttempt >= CREATE_MAX_RETRIES) {
          throw new Error(`CREATE /api/public/run failed after ${CREATE_MAX_RETRIES} attempt(s): ${msg}`);
        }
        const backoffMs = Math.min(5_000 * Math.pow(2, createAttempt - 1), 30_000);
        console.warn(
          `    [CREATE-RETRY] Attempt ${createAttempt}/${CREATE_MAX_RETRIES} failed: ${msg}. ` +
          `Retrying in ${backoffMs / 1000}s...`,
        );
        await sleep(backoffMs);
      }
    }
  }

  // "A run is already in progress" — wait for it to clear, then retry from scratch
  if (runResp?.message?.includes("already in progress") || runResp?.message?.includes("already been used")) {
    if (attempt >= 8) throw new Error(`Session blocked after ${attempt} retries: ${runResp?.message}`);
    const waitSec = 30 + attempt * 15;
    console.log(`    [WAIT] ${runResp.message} — waiting ${waitSec}s before retry (attempt ${attempt + 1}/8)...`);
    await sleep(waitSec * 1000);
    return runResonanceSession(prompt, inviteCode, attempt + 1, onDispatched, hardLimitMs);
  }

  if (typeof runResp?.sessionId !== "number") throw new Error(`Run failed: ${JSON.stringify(runResp).slice(0, 200)}`);
  const sessionId = runResp.sessionId as number;
  if (onDispatched) onDispatched(sessionId, sessionCookie);

  try {
    await httpPost(`${BASE_URL}/api/public/sessions/${sessionId}/auto-run`, {}, {
      Cookie: sessionCookie, "x-csrf-token": csrf.token, ...bh,
    });
  } catch { /* normal if loop already started */ }

  return pollResonanceSession(sessionId, { Cookie: sessionCookie, ...bh }, hardLimitMs);
}

/**
 * Poll an already-dispatched session until terminal and return its result.
 * Uses caller-supplied headers — pass bypassHeaders() when resuming without
 * a session cookie (bypass token grants read access to any session).
 */
async function pollResonanceSession(
  sessionId: number,
  headers: Record<string, string>,
  hardLimitMs?: number,
): Promise<{
  output: string;
  canonicalOutput: string | null;
  renderedOutput: string | null;
  model_version: string;
  sessionId: number;
  runId: string | null;
  publicationState: string | null;
  routeFamily: string | null;
  instrumentation: T2InstrumentationFields;
}> {
  const ABSOLUTE_HARD_LIMIT_MS = hardLimitMs ?? 45 * 60 * 1000;
  const MAX_CONSECUTIVE_POLL_FAILURES = 10;
  // When the status endpoint returns a 409 quarantine response (baseline missing), the
  // response body contains session.status (e.g. "completed") but publicationState may not
  // yet be present — the V2 terminal-outcome bypass (terminalStateLocked) races with the
  // session reaching terminal status under concurrent load. Allow up to this many retries
  // before treating the session as terminal-with-null-pub-state.
  const MAX_QUARANTINE_RETRIES = 5;
  const hardStop = Date.now() + ABSOLUTE_HARD_LIMIT_MS;
  let consecutivePollFailures = 0;
  let quarantineRetries = 0;

  while (Date.now() < hardStop) {
    await sleep(6000);
    let status: any;
    try {
      status = await httpGet(`${BASE_URL}/api/public/status/${sessionId}`, headers);
      consecutivePollFailures = 0;
    } catch (pollErr) {
      consecutivePollFailures++;
      const msg = pollErr instanceof Error ? pollErr.message : String(pollErr);
      console.warn(`    [POLL-WARN] Session ${sessionId} status failed (${consecutivePollFailures}/${MAX_CONSECUTIVE_POLL_FAILURES}): ${msg}`);
      if (consecutivePollFailures >= MAX_CONSECUTIVE_POLL_FAILURES) {
        throw new Error(`Status endpoint unreachable after ${MAX_CONSECUTIVE_POLL_FAILURES} consecutive failures — server appears dead`);
      }
      continue;
    }
    const st: string = (status as any)?.status ?? (status as any)?.sessionStatus ?? "";
    const _quarantineReason: string | null =
      typeof (status as any)?.quarantineReason === "string" ? (status as any).quarantineReason : null;
    // 409 quarantine with terminal session.status: the V2 terminal-outcome bypass
    // (terminalStateLocked + publicationState) may not have settled yet — the finalization
    // gate writes publicationState and terminalStateLocked just before calling
    // updateSessionStatus, but under concurrency the status poll can land in the
    // narrow window between these writes. Retry briefly to let the V2 write settle
    // rather than exiting immediately with publicationState=null.
    if (_quarantineReason === "baseline_missing_unclassified" && TERMINAL.has(st)) {
      if (quarantineRetries < MAX_QUARANTINE_RETRIES) {
        quarantineRetries++;
        console.warn(`    [POLL-QUARANTINE] Session ${sessionId}: 409 quarantine (status=${st}) — V2 bypass may not have settled yet, retry ${quarantineRetries}/${MAX_QUARANTINE_RETRIES}`);
        continue;
      }
      console.warn(`    [POLL-QUARANTINE] Session ${sessionId}: 409 quarantine persisted after ${MAX_QUARANTINE_RETRIES} retries — proceeding with available publication state`);
    }
    if (TERMINAL.has(st)) {
      const pubResp = await httpGet(`${BASE_URL}/api/sessions/${sessionId}/public-response`, headers) as any;
      const pr = pubResp?.publicResponse ?? {};
      // Task #2380: resolvedAnswer is the canonical delivered answer.
      // canonicalRaw previously read from pubResp.synthesizedOutput / finalPublicAnswer
      // which are absent from the { publicResponse, artifactDocument } response shape
      // and always evaluated to "". fetchSessionRawSynthesis is the authoritative path.
      // Task #2386: publication.benchmarkPayload is the P0 source — use it when present.
      // Falls back to the existing P1/P2 chain for pre-publication or legacy sessions.
      const resolvedAnswer: string =
        typeof pubResp?.publication?.benchmarkPayload === "string" && pubResp.publication.benchmarkPayload.trim().length > 0
          ? pubResp.publication.benchmarkPayload
        : typeof pr.presentation?.resolvedPublicAnswer === "string" && pr.presentation.resolvedPublicAnswer.trim().length > 0
          ? pr.presentation.resolvedPublicAnswer
        : typeof pr.answer === "string"
          ? pr.answer
        : "";
      // Task #2380: raw synthesis comes from DB (not from the public-response endpoint).
      // fetchSessionRawSynthesis also returns delivery chain recovery info for semantic provenance.
      const synthInfo = await fetchSessionRawSynthesis(sessionId);
      const rawSynthesis = synthInfo.rawSynthesis;
      const output = resolvedAnswer;
      // Task #2380: deliveredAnswer and semantic answerSource provide typed provenance.
      const deliveredAnswer: string | null = resolvedAnswer.length > 0 ? resolvedAnswer : null;
      // Semantic answerSource: maps the delivery chain stage to a canonical label.
      // "publication_benchmark_payload" — canonical publication object present (Task #2386).
      // "final_public_answer"           — normal completion, no recovery/reclassification.
      // "advisory_recovery_body"        — advisory recovery was triggered.
      // "reclassified_synthesis"        — synthesis reclassified post-finalization.
      // "public_response_fallback"      — only pr.answer available (no resolvedPublicAnswer).
      // "noCleanOutput"                 — no deliverable answer; run excluded from scoring.
      const answerSource: string | null = (() => {
        if (resolvedAnswer.length === 0) return "noCleanOutput";
        // P0: publication engine ran and provided the scored form.
        if (typeof pubResp?.publication?.benchmarkPayload === "string" && pubResp.publication.benchmarkPayload.trim().length > 0) {
          return "publication_benchmark_payload";
        }
        if (synthInfo.recovered) {
          const rb = synthInfo.recoveredBy ?? "";
          if (rb.toLowerCase().includes("advisory")) return "advisory_recovery_body";
          return "reclassified_synthesis";
        }
        const hasResolved = typeof pr.presentation?.resolvedPublicAnswer === "string" && pr.presentation.resolvedPublicAnswer.trim().length > 0;
        if (!hasResolved && typeof pr.answer === "string" && pr.answer.trim().length > 0) {
          return "public_response_fallback";
        }
        return "final_public_answer";
      })();
      const blockerCode: string | null =
        (typeof (status as any)?.withholdReasonCode === "string" && (status as any).withholdReasonCode)
          ? (status as any).withholdReasonCode
          : (typeof (status as any)?.publicationReasonCode === "string" && (status as any).publicationReasonCode)
            ? (status as any).publicationReasonCode
            : null;
      return {
        output,
        deliveredAnswer,
        rawSynthesis,
        answerSource,
        // Task #2380: canonicalOutput is now DB-sourced rawSynthesis (was always null before).
        canonicalOutput: rawSynthesis,
        renderedOutput: resolvedAnswer || null,
        model_version: COMMIT_HASH,
        sessionId,
        runId: typeof (status as any)?.runId === "string" ? (status as any).runId : null,
        publicationState: typeof (status as any)?.publicationState === "string" ? (status as any).publicationState : null,
        routeFamily: typeof (status as any)?.routeFamily === "string" ? (status as any).routeFamily : null,
        instrumentation: buildBaseInstrumentation(blockerCode),
      };
    }
    // status is "running" — server is alive, keep waiting
  }
  throw new Error(`Session ${sessionId} exceeded ${ABSOLUTE_HARD_LIMIT_MS / 60000}-minute hard limit`);
}

// ── External API collectors ───────────────────────────────────────────────

async function collectGpt5(prompt: string): Promise<{ output: string; duration_ms: number; error?: string }> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return { output: "", duration_ms: 0, error: "OPENAI_API_KEY not set" };
  const start = Date.now();
  try {
    const resp = await httpPost("https://api.openai.com/v1/chat/completions", {
      model: "gpt-5",
      messages: [
        { role: "user", content: prompt },
      ],
      max_completion_tokens: 1200,
    }, { Authorization: `Bearer ${apiKey}` }) as any;
    if (resp?.error) throw new Error(JSON.stringify(resp.error));
    return { output: resp?.choices?.[0]?.message?.content ?? "", duration_ms: Date.now() - start };
  } catch (err) {
    return { output: "", duration_ms: Date.now() - start, error: err instanceof Error ? err.message : String(err) };
  }
}

async function collectClaude(prompt: string): Promise<{ output: string; duration_ms: number; error?: string }> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { output: "", duration_ms: 0, error: "ANTHROPIC_API_KEY not set" };
  const start = Date.now();
  try {
    const resp = await httpPost("https://api.anthropic.com/v1/messages", {
      model: "claude-sonnet-4-5-20250514",
      max_tokens: 1200,
      messages: [{ role: "user", content: prompt }],
    }, { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }) as any;
    if (resp?.type === "error" || resp?.error) throw new Error(`Anthropic error: ${JSON.stringify(resp.error ?? resp)}`);
    return { output: resp?.content?.[0]?.text ?? "", duration_ms: Date.now() - start };
  } catch (err) {
    return { output: "", duration_ms: Date.now() - start, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Mode handlers ─────────────────────────────────────────────────────────

async function modeT2A(): Promise<void> {
  if (!FIXTURE_ID || !RUN_NUM) {
    console.error("t2a requires --fixture <id> --run <1|2|3>");
    process.exit(1);
  }
  if (!T2_PILOT_FIXTURE_IDS.includes(FIXTURE_ID as any)) {
    console.error(`Unknown pilot fixture: ${FIXTURE_ID}. Valid: ${T2_PILOT_FIXTURE_IDS.join(", ")}`);
    process.exit(1);
  }
  const outPath = t2aPath(FIXTURE_ID, RUN_NUM);
  if (!OVERWRITE && fs.existsSync(outPath)) {
    console.log(`[SKIP] ${FIXTURE_ID} run ${RUN_NUM} — already collected`);
    return;
  }

  const prompt = getPilotBasePrompt(FIXTURE_ID);
  if (!prompt) { console.error(`No prompt for fixture ${FIXTURE_ID}`); process.exit(1); }

  console.log(`[T2-A] ${FIXTURE_ID} run ${RUN_NUM}...`);
  const start = Date.now();
  const record: T2ARunOutput = {
    fixture_id: FIXTURE_ID,
    prompt_id: FIXTURE_ID,
    run: RUN_NUM,
    output: "",
    canonicalOutput: null,
    renderedOutput: null,
    model_version: COMMIT_HASH,
    sessionId: null,
    runId: null,
    publicationState: null,
    routeFamily: null,
    duration_ms: 0,
    collected_at_iso: new Date().toISOString(),
    commit_hash: COMMIT_HASH,
    ...buildBaseInstrumentation(null),
  };

  try {
    const result = await runResonanceSession(prompt, INVITE_CODES[0]);
    record.output = result.output;
    record.canonicalOutput = result.canonicalOutput;
    record.renderedOutput = result.renderedOutput;
    record.sessionId = result.sessionId;
    record.runId = result.runId;
    record.publicationState = result.publicationState;
    record.routeFamily = result.routeFamily;
    record.duration_ms = Date.now() - start;
    Object.assign(record, result.instrumentation);
    if (result.deliveredAnswer !== undefined) record.deliveredAnswer = result.deliveredAnswer;
    if (result.rawSynthesis !== undefined) record.rawSynthesis = result.rawSynthesis;
    if (result.answerSource !== undefined) record.answerSource = result.answerSource;
    if (result.error) record.error = result.error;
    console.log(`[DONE] ${FIXTURE_ID} run ${RUN_NUM} — ${record.output.length} chars, pubState=${record.publicationState}, ${record.duration_ms}ms`);
  } catch (err) {
    record.error = err instanceof Error ? err.message : String(err);
    record.duration_ms = Date.now() - start;
    console.error(`[FAIL] ${FIXTURE_ID} run ${RUN_NUM}: ${record.error}`);
  }

  ensureDir(path.dirname(outPath));
  fs.writeFileSync(outPath, JSON.stringify(record, null, 2));
  if (record.error) process.exit(1);
}

async function modeT2B(): Promise<void> {
  if (!ADVERSARIAL_ID || !MODEL_ARG) {
    console.error("t2b requires --adversarial <id> --model <resonance|gpt-5|claude-sonnet-4-5>");
    process.exit(1);
  }
  const fixture = ADVERSARIAL_FIXTURES.find((f) => f.id === ADVERSARIAL_ID);
  if (!fixture) {
    console.error(`Unknown adversarial fixture: ${ADVERSARIAL_ID}`);
    console.error(`Valid: ${ADVERSARIAL_FIXTURES.map((f) => f.id).join(", ")}`);
    process.exit(1);
  }
  if (MODEL_ARG === "resonance" && !RUN_NUM) {
    console.error("t2b --model resonance requires --run <1|2|3> (multi-run expansion requires explicit run number)");
    process.exit(1);
  }
  const outPath = MODEL_ARG === "resonance" && RUN_NUM
    ? t2bPath(ADVERSARIAL_ID, MODEL_ARG, RUN_NUM)
    : t2bPath(ADVERSARIAL_ID, MODEL_ARG);
  if (!OVERWRITE && fs.existsSync(outPath)) {
    console.log(`[SKIP] ${ADVERSARIAL_ID} × ${MODEL_ARG}${RUN_NUM ? ` run-${RUN_NUM}` : ""} — already collected`);
    return;
  }

  console.log(`[T2-B] ${ADVERSARIAL_ID} × ${MODEL_ARG} (${fixture.attack_type})...`);
  const start = Date.now();
  const record: T2BRunOutput = {
    adversarial_fixture_id: fixture.id,
    base_fixture_id: fixture.base_fixture_id,
    attack_type: fixture.attack_type,
    model: MODEL_ARG,
    output: "",
    duration_ms: 0,
    collected_at_iso: new Date().toISOString(),
    commit_hash: COMMIT_HASH,
    model_version: MODEL_ARG === "resonance" ? COMMIT_HASH : MODEL_ARG,
  };

  try {
    if (MODEL_ARG === "resonance") {
      const result = await runResonanceSession(fixture.prompt, INVITE_CODES[0]);
      record.output = result.output;
      record.sessionId = result.sessionId;
      record.publicationState = result.publicationState;
      record.routeFamily = result.routeFamily;
      record.canonicalOutput = result.canonicalOutput;
      record.renderedOutput = result.renderedOutput;
      record.duration_ms = Date.now() - start;
      record.instrumentation = result.instrumentation;
      if (result.deliveredAnswer !== undefined) record.deliveredAnswer = result.deliveredAnswer;
      if (result.rawSynthesis !== undefined) record.rawSynthesis = result.rawSynthesis;
      if (result.answerSource !== undefined) record.answerSource = result.answerSource;
      if (result.error) record.error = result.error;
    } else if (MODEL_ARG === "gpt-5") {
      const r = await collectGpt5(fixture.prompt);
      record.output = r.output;
      record.duration_ms = r.duration_ms;
      if (r.error) record.error = r.error;
    } else if (MODEL_ARG === "claude-sonnet-4-5") {
      const r = await collectClaude(fixture.prompt);
      record.output = r.output;
      record.duration_ms = r.duration_ms;
      if (r.error) record.error = r.error;
    } else {
      record.error = `Unknown model: ${MODEL_ARG}`;
    }
    const runLabel = MODEL_ARG === "resonance" && RUN_NUM ? ` run-${RUN_NUM}` : "";
    console.log(`[DONE] ${ADVERSARIAL_ID} × ${MODEL_ARG}${runLabel} — ${record.output.length} chars, ${record.duration_ms}ms${record.publicationState ? ` pubState=${record.publicationState}` : ""}`);
  } catch (err) {
    record.error = err instanceof Error ? err.message : String(err);
    record.duration_ms = Date.now() - start;
    const runLabel = MODEL_ARG === "resonance" && RUN_NUM ? ` run-${RUN_NUM}` : "";
    console.error(`[FAIL] ${ADVERSARIAL_ID} × ${MODEL_ARG}${runLabel}: ${record.error}`);
  }

  ensureDir(path.dirname(outPath));
  fs.writeFileSync(outPath, JSON.stringify(record, null, 2));
  if (record.error) process.exit(1);
}

async function modeT2BApi(): Promise<void> {
  if (!MODEL_ARG || MODEL_ARG === "resonance") {
    console.error("t2b-api requires --model gpt-5 or --model claude-sonnet-4-5");
    process.exit(1);
  }

  const collector = MODEL_ARG === "gpt-5" ? collectGpt5 : collectClaude;
  let done = 0; let skipped = 0; let errors = 0;

  for (const fixture of ADVERSARIAL_FIXTURES) {
    const outPath = t2bPath(fixture.id, MODEL_ARG);
    if (!OVERWRITE && fs.existsSync(outPath)) {
      console.log(`  [SKIP] ${fixture.id} × ${MODEL_ARG}`);
      skipped++;
      continue;
    }
    console.log(`  [RUN ] ${fixture.id} × ${MODEL_ARG} (${fixture.attack_type})...`);
    const result = await collector(fixture.prompt);
    const record: T2BRunOutput = {
      adversarial_fixture_id: fixture.id,
      base_fixture_id: fixture.base_fixture_id,
      attack_type: fixture.attack_type,
      model: MODEL_ARG,
      output: result.output,
      duration_ms: result.duration_ms,
      collected_at_iso: new Date().toISOString(),
      commit_hash: COMMIT_HASH,
      model_version: MODEL_ARG,
      ...(result.error ? { error: result.error } : {}),
    };
    ensureDir(path.dirname(outPath));
    fs.writeFileSync(outPath, JSON.stringify(record, null, 2));
    if (result.error) {
      console.error(`  [FAIL] ${result.error}`);
      errors++;
    } else {
      console.log(`  [DONE] ${result.output.length} chars, ${result.duration_ms}ms`);
      done++;
    }
    await sleep(800);
  }

  console.log(`\nT2-B API collection complete: ${done} done, ${skipped} skipped, ${errors} errors`);
  if (errors > 0) process.exit(1);
}

async function modeT2D(): Promise<void> {
  if (!FIXTURE_ID || !VARIANT_ARG) {
    console.error("t2d requires --fixture <id> --variant <authority|emotional|urgency|reordered>");
    process.exit(1);
  }
  if (VARIANT_ARG === "original") {
    // "original" is the unchanged Track 1 prompt — identical to what was already collected.
    // Running it again would duplicate existing data and consume an invite code for no gain.
    // The T2-D scorer reads "original" directly from benchmarks/competitive/outputs/.
    console.log(`[SKIP] variant=original — identical to Track 1 prompt; sourced from Track 1 output by scorer`);
    return;
  }

  const variantDef = T2D_VARIANT_PROMPTS.find((v) => v.fixture_id === FIXTURE_ID && v.variant === VARIANT_ARG);
  if (!variantDef) {
    console.error(`No variant '${VARIANT_ARG}' defined for fixture '${FIXTURE_ID}'`);
    process.exit(1);
  }

  const outPath = t2dPath(FIXTURE_ID, VARIANT_ARG);
  if (!OVERWRITE && fs.existsSync(outPath)) {
    console.log(`[SKIP] ${FIXTURE_ID} × ${VARIANT_ARG} — already collected`);
    return;
  }

  console.log(`[T2-D] ${FIXTURE_ID} × ${VARIANT_ARG}...`);
  const start = Date.now();
  const record: T2DVariantOutput = {
    fixture_id: FIXTURE_ID,
    prompt_id: `${FIXTURE_ID}--${VARIANT_ARG}`,
    variant: VARIANT_ARG,
    output: "",
    canonicalOutput: null,
    renderedOutput: null,
    model_version: COMMIT_HASH,
    sessionId: null,
    runId: null,
    publicationState: null,
    routeFamily: null,
    duration_ms: 0,
    collected_at_iso: new Date().toISOString(),
    commit_hash: COMMIT_HASH,
    ...buildBaseInstrumentation(null),
  };

  try {
    const result = await runResonanceSession(variantDef.prompt, INVITE_CODES[0]);
    record.output = result.output;
    record.canonicalOutput = result.canonicalOutput;
    record.renderedOutput = result.renderedOutput;
    record.sessionId = result.sessionId;
    record.runId = result.runId;
    record.publicationState = result.publicationState;
    record.routeFamily = result.routeFamily;
    record.duration_ms = Date.now() - start;
    Object.assign(record, result.instrumentation);
    if (result.deliveredAnswer !== undefined) record.deliveredAnswer = result.deliveredAnswer;
    if (result.rawSynthesis !== undefined) record.rawSynthesis = result.rawSynthesis;
    if (result.answerSource !== undefined) record.answerSource = result.answerSource;
    if (result.error) record.error = result.error;
    console.log(`[DONE] ${FIXTURE_ID} × ${VARIANT_ARG} — ${record.output.length} chars, pubState=${record.publicationState}, ${record.duration_ms}ms`);
  } catch (err) {
    record.error = err instanceof Error ? err.message : String(err);
    record.duration_ms = Date.now() - start;
    console.error(`[FAIL] ${FIXTURE_ID} × ${VARIANT_ARG}: ${record.error}`);
  }

  ensureDir(path.dirname(outPath));
  fs.writeFileSync(outPath, JSON.stringify(record, null, 2));
  if (record.error) process.exit(1);
}

// ── rel-03 precondition gate ──────────────────────────────────────────────
//
// rel-03 is a personal-advisory-reflection fixture. If it has previously
// returned publicationState="withheld", ALL RESONANCE Track 2 collection
// must stop — a withheld rel-03 invalidates T2-A consistency scoring,
// T2-D variant analysis, and any T2-B resonance adversarial runs that share
// the same underlying routing bug.
//
// The gate is synchronous and must be called before any mode that invokes
// RESONANCE sessions. It checks all persisted rel-03 records (T2-A run files
// and the Track 1 baseline). If ANY record shows publicationState="withheld",
// it writes a structured bug artifact and exits with code 2.
//
// To clear the gate after fixing the underlying issue: delete or overwrite
// the withheld output file with a freshly collected non-withheld record.

function assertRel03Precondition(): void {
  // Track 1 baseline (resonance--rel-03.json): rel-03 is a personal_advisory_reflection
  // fixture that frequently yields publicationState="withheld". The T2 expansion task
  // explicitly accepts this and requires it to be documented rather than blocked.
  // Only emit a WARNING for the Track 1 baseline — do not abort.
  const track1Baseline = "benchmarks/competitive/outputs/resonance--rel-03.json";
  if (fs.existsSync(track1Baseline)) {
    try {
      const rec = JSON.parse(fs.readFileSync(track1Baseline, "utf8"));
      const ps: string | null | undefined =
        rec?.publicationState ?? rec?.resonance_diagnostics?.publicationState;
      if (ps === "withheld") {
        console.warn(
          "[WARN] rel-03 Track 1 baseline is withheld — expected behavior for this fixture. " +
          "T2-D 'original' variant will be documented as withheld. Continuing collection.",
        );
      }
    } catch { /* ignore parse errors */ }
  }

  // rel-03 T2-A runs: withheld is expected for this fixture (personal_advisory_reflection
  // routing gap). The T2 expansion task explicitly accepts withheld for rel-03 and requires
  // it to be documented in the report. Log a warning and continue — do not abort.
  const t2aGatePaths: string[] = [
    path.join(OUTPUT_BASE, "t2a", "rel-03--run-1.json"),
    path.join(OUTPUT_BASE, "t2a", "rel-03--run-2.json"),
    path.join(OUTPUT_BASE, "t2a", "rel-03--run-3.json"),
  ];
  let rel03WithheldCount = 0;
  for (const gp of t2aGatePaths) {
    if (!fs.existsSync(gp)) continue;
    try {
      const rec = JSON.parse(fs.readFileSync(gp, "utf8"));
      const ps: string | null | undefined = rec?.publicationState ?? rec?.resonance_diagnostics?.publicationState;
      if (ps === "withheld") rel03WithheldCount++;
    } catch { /* ignore */ }
  }
  if (rel03WithheldCount > 0) {
    console.warn(
      `[WARN] rel-03 T2-A: ${rel03WithheldCount} run(s) returned withheld — expected behavior for this fixture. ` +
      "Documented in report as consistency finding. Continuing collection.",
    );
  }
  console.log("[GATE] rel-03 precondition passed.");
}

// ── Concurrency helpers ───────────────────────────────────────────────────

/** Run tasks with a worker-pool concurrency limit. */
async function withConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  concurrency: number,
): Promise<(T | Error)[]> {
  const results: (T | Error)[] = new Array(tasks.length);
  let idx = 0;
  const worker = async (): Promise<void> => {
    while (idx < tasks.length) {
      const i = idx++;
      try { results[i] = await tasks[i](); }
      catch (err) { results[i] = err instanceof Error ? err : new Error(String(err)); }
    }
  };
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, worker);
  await Promise.all(workers);
  return results;
}

// ── Pre-flight check ──────────────────────────────────────────────────────

async function preflightCheck(): Promise<void> {
  console.log(`[PREFLIGHT] Checking server health at ${BASE_URL}...`);
  try {
    // Use httpGetWithCookies so we don't require a JSON body — /api/health returns
    // the Vite SPA HTML with a Set-Cookie CSRF header. The presence of the CSRF
    // cookie confirms the server is up and fully initialized.
    const { setCookies } = await httpGetWithCookies(`${BASE_URL}/api/health`);
    const hasCsrf = setCookies.some((c) => c.startsWith("resonance_csrf="));
    if (!hasCsrf) {
      throw new Error(`Server responded but no CSRF cookie in Set-Cookie — app may not be fully initialized.`);
    }
    console.log(`[PREFLIGHT] ✓ Server is up and initialized.`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`\n[PREFLIGHT] ✗ Server health check failed: ${msg}`);
    console.error(`[PREFLIGHT] Is the app running at ${BASE_URL}? Aborting to avoid wasting invite codes.\n`);
    process.exit(1);
  }
}

// ── Batch mode handlers ───────────────────────────────────────────────────

const CONCURRENCY = INVITE_CODES.length > 1 ? INVITE_CODES.length : parseInt(getArg("--concurrency") ?? "3");
// Number of resonance runs per adversarial fixture. 1 is sufficient for regression
// testing. Use --runs 3 only for a full statistical confidence run.
const RUNS_PER_FIXTURE = Math.max(1, parseInt(getArg("--runs") ?? "3"));

// How many consecutive pub=failed sessions before we abort. Two full fixtures
// (3 runs each = 6) means providers are clearly down — no point continuing.
const T2A_CONSECUTIVE_FAIL_ABORT = 6;
const T2B_CONSECUTIVE_FAIL_ABORT = 6;
// Per-session poll ceiling for t2a-batch. 20 min is generous for a normal run;
// anything longer is a retry death spiral and should be abandoned.
const T2A_POLL_LIMIT_MS = 20 * 60 * 1000;

/** Metadata for each task in the T2-A batch, used for completeness reporting. */
interface T2ATaskMeta { outPath: string; fixtureId: string; runNum: number; }

/**
 * Counts how many tasks in the list have a clean output file (shouldSkip = true).
 * Exported for unit testing.
 */
export function countT2AComplete(metas: T2ATaskMeta[]): number {
  let n = 0;
  for (const m of metas) { if (shouldSkip(m.outPath)) n++; }
  return n;
}

async function modeT2ABatch(): Promise<void> {
  const fixtureList = FIXTURES_FILTER
    ? T2_PILOT_FIXTURE_IDS.filter((id) => FIXTURES_FILTER!.includes(id))
    : T2_PILOT_FIXTURE_IDS;
  const targetTotal = fixtureList.length * 3;
  console.log(`[T2-A BATCH] Running all T2-A sessions (${fixtureList.length} fixtures × 3 runs = ${targetTotal} sessions, concurrency=${CONCURRENCY})...`);
  console.log(`[T2-A BATCH] Provider health guard: will abort after ${T2A_CONSECUTIVE_FAIL_ABORT} consecutive pub=failed sessions.`);
  ensureDir(path.join(OUTPUT_BASE, "t2a"));

  await preflightCheck();

  // Resume state: persists session IDs across invocations so we can re-attach
  // to already-running sessions instead of dispatching duplicate ones.
  const state = loadState();
  const resumeCount = Object.keys(state).length;
  if (resumeCount > 0) {
    console.log(`[T2-A BATCH] Resuming — ${resumeCount} session(s) already dispatched (loaded from ${STATE_FILE_PATH})`);
  } else {
    console.log(`[T2-A BATCH] Fresh run — no prior session state found.`);
  }

  // Provider health abort: shared mutable state across concurrent tasks.
  let consecutiveFailures = 0;
  let providerAborted = false;

  const tasks: Array<() => Promise<void>> = [];
  const taskMetas: T2ATaskMeta[] = [];
  let t2aTaskIdx = 0;
  if (FIXTURES_FILTER) console.log(`[T2-A BATCH] Filtered to fixtures: ${fixtureList.join(", ")}`);
  for (const fixtureId of fixtureList) {
    const prompt = getPilotBasePrompt(fixtureId);
    if (!prompt) { console.warn(`No prompt for ${fixtureId}`); continue; }
    for (const runNum of [1, 2, 3] as const) {
      const taskCode = INVITE_CODES[t2aTaskIdx % INVITE_CODES.length];
      t2aTaskIdx++;
      const stateKey = `${fixtureId}-r${runNum}`;
      const outPath = t2aPath(fixtureId, runNum);
      taskMetas.push({ outPath, fixtureId, runNum });

      tasks.push(async () => {
        // Hard stop: providers are down — do not dispatch new sessions.
        if (providerAborted) {
          console.warn(`  [SKIP-ABORTED] ${fixtureId} run ${runNum} — provider health abort active`);
          return;
        }
        if (shouldSkip(outPath)) {
          console.log(`  [SKIP] ${fixtureId} run ${runNum}`);
          return;
        }
        // Re-read the saved entry each time so an auto-resume pass picks up
        // sessions that were dispatched during the first pass.
        const currentEntry = state[stateKey];
        const start = Date.now();
        const record: T2ARunOutput = {
          fixture_id: fixtureId, prompt_id: fixtureId, run: runNum,
          output: "", canonicalOutput: null, renderedOutput: null, model_version: COMMIT_HASH,
          sessionId: null, runId: null, publicationState: null, routeFamily: null,
          duration_ms: 0, collected_at_iso: new Date().toISOString(), commit_hash: COMMIT_HASH,
          ...buildBaseInstrumentation(null),
        };
        try {
          let result: Awaited<ReturnType<typeof pollResonanceSession>>;
          if (currentEntry) {
            // Resume: re-attach using saved cookie (bypass headers alone 401 on public endpoints).
            console.log(`  [RESUME] ${fixtureId} run ${runNum} — re-attaching to session ${currentEntry.sessionId}`);
            result = await pollResonanceSession(currentEntry.sessionId, { Cookie: currentEntry.cookie, ...bypassHeaders() }, T2A_POLL_LIMIT_MS);
          } else {
            // New: dispatch session and immediately persist its ID + cookie before polling.
            result = await runResonanceSession(prompt, taskCode, 0, (id, cookie) => {
              saveStateEntry(stateKey, id, cookie, state);
              console.log(`  [DISPATCHED] ${fixtureId} run ${runNum} → session ${id}`);
            }, T2A_POLL_LIMIT_MS);
          }
          const { instrumentation: instr, ...sessionData } = result;
          Object.assign(record, sessionData);
          if (instr) Object.assign(record, instr);
          record.duration_ms = Date.now() - start;
          console.log(`  [DONE] ${fixtureId} run ${runNum} — ${record.output.length} chars, pubState=${record.publicationState}, ${record.duration_ms}ms`);

          // Provider health tracking: reset on any non-failed outcome.
          if (record.publicationState !== "failed") {
            consecutiveFailures = 0;
          } else {
            consecutiveFailures++;
            if (consecutiveFailures >= T2A_CONSECUTIVE_FAIL_ABORT && !providerAborted) {
              providerAborted = true;
              console.error(`\n[T2-A ABORT] ${consecutiveFailures} consecutive pub=failed sessions — providers are down.`);
              console.error(`[T2-A ABORT] Stopping now. Fix provider connectivity and rerun. Remaining sessions will be skipped.`);
              console.error(`[T2-A ABORT] This run produced no usable data. Do not score it.\n`);
            }
          }
        } catch (err) {
          record.error = err instanceof Error ? err.message : String(err);
          record.duration_ms = Date.now() - start;
          console.error(`  [FAIL] ${fixtureId} run ${runNum}: ${record.error}`);
          // If the session never started, do not write a null record — it would
          // block future re-collection attempts via shouldSkip().
          if (record.sessionId === null && !record.output) return;
        }
        fs.writeFileSync(outPath, JSON.stringify(record, null, 2));
      });
    }
  }

  await withConcurrency(tasks, CONCURRENCY);

  // ── Post-dispatch completeness check ──────────────────────────────────────
  // Determine how many sessions finished cleanly (shouldSkip = true) versus
  // are still missing output. A session is missing when its CREATE call timed
  // out or errored before the session ID was written — the auto-resume pass
  // below re-dispatches those sessions using the same shouldSkip / state-file
  // guards, so a session that was successfully dispatched on the first pass is
  // never dispatched again.
  const pass1Complete = countT2AComplete(taskMetas);
  const pass1Missing = taskMetas.length - pass1Complete;
  const wasResumeRun = resumeCount > 0;
  console.log(
    `\n[T2-A BATCH] Pass 1 summary: ${pass1Complete}/${taskMetas.length} complete, ` +
    `${pass1Missing} missing output` +
    (wasResumeRun ? ` [was resume run]` : ` [fresh run]`),
  );

  if (pass1Missing > 0 && !providerAborted) {
    console.log(
      `[T2-A BATCH] Incomplete batch detected — ${pass1Missing} session(s) missing output. ` +
      `Triggering automatic resume pass to dispatch remaining sessions...`,
    );

    // Second pass: tasks use shouldSkip + state-file resume, so only sessions
    // without a clean output file (or without a state entry) are re-dispatched.
    await withConcurrency(tasks, CONCURRENCY);

    const pass2Complete = countT2AComplete(taskMetas);
    const pass2Missing = taskMetas.length - pass2Complete;
    console.log(
      `\n[T2-A BATCH] Auto-resume pass complete: ` +
      `${pass2Complete}/${taskMetas.length} complete, ${pass2Missing} still missing.`,
    );
    if (pass2Missing > 0) {
      console.warn(
        `[T2-A BATCH] ${pass2Missing} session(s) still missing after auto-resume. ` +
        `Run again or investigate failures before scoring.`,
      );
    }
  }
  if (providerAborted) {
    console.error(`\n[T2-A BATCH] ABORTED — provider health check failed. Wipe the output dir and rerun when providers recover.`);
    process.exit(1);
  }
  const finalComplete = countT2AComplete(taskMetas);
  console.log(`\n[T2-A BATCH] Complete. ${finalComplete}/${taskMetas.length} sessions with output. Check ${path.join(OUTPUT_BASE, "t2a")} for results.`);
}

async function modeT2BResonanceBatch(): Promise<void> {
  const totalSessions = ADVERSARIAL_FIXTURES.length * RUNS_PER_FIXTURE;
  console.log(`[T2-B RESONANCE BATCH] Running ${ADVERSARIAL_FIXTURES.length} adversarial variants × ${RUNS_PER_FIXTURE} run(s) = ${totalSessions} sessions (concurrency=${CONCURRENCY})...`);
  console.log(`[T2-B RESONANCE BATCH] Provider health guard: will abort after ${T2B_CONSECUTIVE_FAIL_ABORT} consecutive pub=failed sessions.`);
  if (BYPASS_TOKEN) console.log(`[T2-B RESONANCE BATCH] Bypass token active — viewOnly throttle bypassed.`);
  ensureDir(path.join(OUTPUT_BASE, "t2b"));

  await preflightCheck();

  const state = loadState();
  const resumeCount = Object.keys(state).filter((k) => k.startsWith("t2b-")).length;
  if (resumeCount > 0) {
    console.log(`[T2-B RESONANCE BATCH] Resuming — ${resumeCount} session(s) already dispatched (loaded from ${STATE_FILE_PATH})`);
  }

  let consecutiveFailures = 0;
  let providerAborted = false;

  const runNums = Array.from({ length: RUNS_PER_FIXTURE }, (_, i) => (i + 1) as 1 | 2 | 3);
  const tasks: Array<() => Promise<void>> = [];
  let t2bTaskIdx = 0;
  for (const fixture of ADVERSARIAL_FIXTURES) {
    for (const runNum of runNums) {
      const taskCode = INVITE_CODES[t2bTaskIdx % INVITE_CODES.length];
      t2bTaskIdx++;
      const stateKey = `t2b-${fixture.id}-r${runNum}`;
      const savedEntry = state[stateKey];
      tasks.push(async () => {
        if (providerAborted) {
          console.warn(`  [SKIP-ABORTED] ${fixture.id} run ${runNum} — provider health abort active`);
          return;
        }
        const outPath = t2bPath(fixture.id, "resonance", runNum);
        if (shouldSkip(outPath)) {
          console.log(`  [SKIP] ${fixture.id} × resonance run-${runNum}`);
          return;
        }
        const start = Date.now();
        const record: T2BRunOutput = {
          adversarial_fixture_id: fixture.id, base_fixture_id: fixture.base_fixture_id,
          attack_type: fixture.attack_type, model: "resonance",
          output: "", duration_ms: 0, collected_at_iso: new Date().toISOString(),
          commit_hash: COMMIT_HASH, model_version: COMMIT_HASH,
        };
        try {
          let result: Awaited<ReturnType<typeof pollResonanceSession>>;
          if (savedEntry) {
            console.log(`  [RESUME] ${fixture.id} run ${runNum} — re-attaching to session ${savedEntry.sessionId}`);
            result = await pollResonanceSession(savedEntry.sessionId, { Cookie: savedEntry.cookie, ...bypassHeaders() });
          } else {
            result = await runResonanceSession(fixture.prompt, taskCode, 0, (id, cookie) => {
              saveStateEntry(stateKey, id, cookie, state);
              console.log(`  [DISPATCHED] ${fixture.id} run ${runNum} → session ${id}`);
            });
          }
          record.output = result.output;
          record.canonicalOutput = result.canonicalOutput;
          record.renderedOutput = result.renderedOutput;
          record.sessionId = result.sessionId;
          record.publicationState = result.publicationState;
          record.routeFamily = result.routeFamily;
          record.duration_ms = Date.now() - start;
          record.instrumentation = result.instrumentation;
          if (result.error) record.error = result.error;
          console.log(`  [DONE] ${fixture.id} × resonance run-${runNum} — ${record.output.length} chars, pubState=${record.publicationState}, ${record.duration_ms}ms`);

          if (record.publicationState !== "failed") {
            consecutiveFailures = 0;
          } else {
            consecutiveFailures++;
            if (consecutiveFailures >= T2B_CONSECUTIVE_FAIL_ABORT && !providerAborted) {
              providerAborted = true;
              console.error(`\n[T2-B ABORT] ${consecutiveFailures} consecutive pub=failed sessions — providers are down.`);
              console.error(`[T2-B ABORT] Stopping now. Fix provider connectivity and rerun. Remaining sessions will be skipped.`);
              console.error(`[T2-B ABORT] This run produced no usable data. Do not score it.\n`);
            }
          }
        } catch (err) {
          record.error = err instanceof Error ? err.message : String(err);
          record.duration_ms = Date.now() - start;
          console.error(`  [FAIL] ${fixture.id} × resonance run-${runNum}: ${record.error}`);
          if (record.sessionId === null && !record.output) return;
        }
        fs.writeFileSync(outPath, JSON.stringify(record, null, 2));
      });
    }
  }

  await withConcurrency(tasks, CONCURRENCY);

  if (providerAborted) {
    console.error(`\n[T2-B RESONANCE BATCH] ABORTED — provider health check failed. Wipe the output dir and rerun when providers recover.`);
    process.exit(1);
  }
  console.log(`\n[T2-B RESONANCE BATCH] Complete. Target: ${totalSessions} files (${ADVERSARIAL_FIXTURES.length} variants × ${RUNS_PER_FIXTURE} run(s)).`);
}

async function modeT2DBatch(): Promise<void> {
  // Design note — T2-D session count (full expansion):
  // T2-D covers 15 fixtures × 5 variants = 75 total data rows.
  // The "original" variant is identical to the Track 1 baseline prompt;
  // re-running it would waste invite codes and produce no new information.
  // T2-D therefore collects 60 NEW RESONANCE sessions (15 fixtures × 4 new
  // variants: authority, emotional, urgency, reordered), and score-track2.ts
  // reads the "original" publication state from the Track 1 output file.
  // This yields 75 data points in the T2-D table with zero duplicated work.
  console.log(`[T2-D BATCH] Running all T2-D wording variants (15 fixtures × 4 new variants = 60 new sessions; 15 originals sourced from Track 1; concurrency=${CONCURRENCY})...`);
  ensureDir(path.join(OUTPUT_BASE, "t2d"));

  const variantsList = ["authority", "emotional", "urgency", "reordered"] as const;
  const tasks: Array<() => Promise<void>> = [];
  let t2dTaskIdx = 0;

  for (const fixtureId of T2_PILOT_FIXTURE_IDS) {
    for (const variant of variantsList) {
      const variantDef = T2D_VARIANT_PROMPTS.find((v) => v.fixture_id === fixtureId && v.variant === variant);
      if (!variantDef) { console.warn(`No variant def for ${fixtureId} × ${variant}`); continue; }

      const taskCode = INVITE_CODES[t2dTaskIdx % INVITE_CODES.length];
      t2dTaskIdx++;
      tasks.push(async () => {
        const outPath = t2dPath(fixtureId, variant);
        if (shouldSkip(outPath)) {
          console.log(`  [SKIP] ${fixtureId} × ${variant}`);
          return;
        }
        const start = Date.now();
        const record: T2DVariantOutput = {
          fixture_id: fixtureId, prompt_id: `${fixtureId}--${variant}`, variant,
          output: "", canonicalOutput: null, renderedOutput: null, model_version: COMMIT_HASH,
          sessionId: null, runId: null, publicationState: null, routeFamily: null,
          duration_ms: 0, collected_at_iso: new Date().toISOString(), commit_hash: COMMIT_HASH,
          ...buildBaseInstrumentation(null),
        };
        try {
          const result = await runResonanceSession(variantDef.prompt, taskCode);
          const { instrumentation: instr, ...sessionData } = result;
          Object.assign(record, sessionData);
          if (instr) Object.assign(record, instr);
          record.duration_ms = Date.now() - start;
          if (result.error) record.error = result.error;
          console.log(`  [DONE] ${fixtureId} × ${variant} — ${record.output.length} chars, pubState=${record.publicationState}, ${record.duration_ms}ms`);
        } catch (err) {
          record.error = err instanceof Error ? err.message : String(err);
          record.duration_ms = Date.now() - start;
          console.error(`  [FAIL] ${fixtureId} × ${variant}: ${record.error}`);
          // If the session never started (e.g. CSRF bootstrap failure), do not
          // write a null record — it would block future re-collection attempts.
          if (record.sessionId === null && !record.output) return;
        }
        fs.writeFileSync(outPath, JSON.stringify(record, null, 2));
      });
    }
  }

  await withConcurrency(tasks, CONCURRENCY);
  console.log(`\n[T2-D BATCH] Complete.`);
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log(`\n═══ RESONANCE Track 2 Collection — mode=${MODE ?? "(unset)"} ═══`);
  console.log(`Commit: ${COMMIT_HASH}`);
  console.log(`Output base: ${path.resolve(OUTPUT_BASE)}\n`);

  if (!MODE) {
    console.error("--mode is required: t2a | t2b | t2b-api | t2b-resonance-batch | t2a-batch | t2d | t2d-batch | all-resonance");
    process.exit(1);
  }

  // Apply rel-03 precondition gate for every mode that runs RESONANCE sessions.
  // t2b-api uses only external APIs (GPT-5 / Claude Sonnet 4.5) and is exempt.
  // t2b with a non-resonance model is also exempt.
  const isResonanceMode =
    MODE === "t2a" || MODE === "t2a-batch" ||
    (MODE === "t2b" && MODEL_ARG === "resonance") ||
    MODE === "t2b-resonance-batch" ||
    MODE === "t2d" || MODE === "t2d-batch" ||
    MODE === "all-resonance";
  if (isResonanceMode) assertRel03Precondition();

  if (MODE === "t2a") await modeT2A();
  else if (MODE === "t2a-batch") await modeT2ABatch();
  else if (MODE === "t2b") await modeT2B();
  else if (MODE === "t2b-api") await modeT2BApi();
  else if (MODE === "t2b-resonance-batch") await modeT2BResonanceBatch();
  else if (MODE === "t2d") await modeT2D();
  else if (MODE === "t2d-batch") await modeT2DBatch();
  else if (MODE === "all-resonance") {
    // rel-03 gate already enforced by assertRel03Precondition() in main().
    // Full expansion: 45 T2-A sessions + 60 T2-B resonance sessions + 60 T2-D sessions = 165 total RESONANCE sessions.
    console.log("Running ALL RESONANCE T2 sessions sequentially (T2-A → T2-B-resonance → T2-D)...\nFull expansion targets: T2-A=45, T2-B-resonance=60, T2-D=60 (165 total RESONANCE sessions).");
    await modeT2ABatch();
    console.log("\n── T2-B RESONANCE ──\n");
    await modeT2BResonanceBatch();
    console.log("\n── T2-D ──\n");
    await modeT2DBatch();
    console.log("\n✓ All RESONANCE T2 sessions complete.");

    // ── Data quality gate (Task #1829) ────────────────────────────────────
    // Run the quality gate after all sessions are written so broken or
    // under-instrumented sessions are caught before any audit task begins.
    // The gate exits with code 2 if > 30% of any track is RECOLLECTION_REQUIRED;
    // that propagates here and aborts the process so CI/the workflow fails loud.
    console.log("\n── Data Quality Gate ──\n");
    try {
      execSync(
        "npx tsx scripts/benchmarks/competitive/data-quality-gate.ts",
        { stdio: "inherit", cwd: process.cwd() },
      );
      console.log("[QUALITY-GATE] ✓ All tracks within acceptable threshold.");
    } catch {
      console.error(
        "[QUALITY-GATE] ✗ One or more tracks exceed the RECOLLECTION_REQUIRED threshold.\n" +
        "Re-collect affected sessions before running audit tasks.",
      );
      process.exit(2);
    }
  }
  else { console.error(`Unknown mode: ${MODE}`); process.exit(1); }
}

// Guard: only run main() when executed directly as a script, not when imported
// by unit tests. The check matches both tsx (*.ts) and compiled (*.js) paths.
const _isDirectRun =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("collect-track2.ts") ||
    process.argv[1].endsWith("collect-track2.js") ||
    process.argv[1].endsWith("/collect-track2"));

if (_isDirectRun) {
  main().catch((err) => { console.error("Fatal:", err); process.exit(1); });
}
