#!/usr/bin/env tsx
/**
 * Task #1699 — Competitive Benchmark Suite: output collection script.
 *
 * Collects responses from 4 systems for all 15 benchmark prompts:
 *   - RESONANCE (via local API)
 *   - GPT-5 (via OpenAI API)
 *   - Claude Sonnet 4.5 (via Anthropic API)
 *   - Gemini 2.5 Flash (via Google AI API)
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/collect-outputs.ts \
 *     --output benchmarks/competitive/outputs \
 *     [--base-url http://localhost:5000] \
 *     [--only resonance,gpt-5]           # subset of models
 *     [--fixture biz-01,biz-02]          # subset of fixtures
 *     [--invite-code <CODE>]             # RESONANCE invite code
 *
 * Required env vars:
 *   OPENAI_API_KEY      — for GPT-5
 *   ANTHROPIC_API_KEY   — for Claude (or use BYOK from RESONANCE)
 *   GEMINI_API_KEY      — for Gemini
 *
 * Outputs one JSON file per (model × fixture) pair under the output dir.
 * Existing files are skipped unless --overwrite is passed.
 *
 * NON-COMPARABILITY NOTICE (fixed under a follow-on to Task #1699):
 * Prior to this fix, the GPT-5, Claude, and Gemini "vanilla baseline" collectors
 * in this file injected a hardcoded system prompt ("You are a helpful assistant.
 * Give thoughtful, specific, honest answers.") into every baseline call. That
 * defeats the purpose of a vanilla baseline (unsteered default model behavior)
 * and is the same defect already fixed for in-app runtime paths under Task #112
 * and Task #608 — this file was simply never in scope for those fixes. The
 * injected system prompt has been removed. Any baseline output file collected
 * BEFORE this fix landed used the contaminated prompt and is NOT a valid
 * comparison point against baselines collected after this fix — do not mix
 * pre-fix and post-fix baseline outputs in the same scored comparison.
 */

import * as fs from "fs";
import * as path from "path";
import * as http from "http";
import * as https from "https";
import { execSync } from "child_process";
import pg from "pg";
import { COMPETITIVE_FIXTURES, FIXTURES_VERSION } from "./fixtures";
import type { CollectionRunManifest, CompetitiveFixture, ModelId, ModelOutput } from "./types";
import { COMPETITIVE_SCHEMA_VERSION } from "./types";
import {
  COLLECTION_PROTOCOL_VERSION,
  buildCollectionProvenance,
  classifyOutputForScoring,
  classifyResonanceExecution,
  isReusableCollectedOutput,
} from "./provenance";
import { generateRunId, assertRunScopedDirectory } from "./benchmark-utils";

const { Client } = pg;

const COMMIT_HASH = (() => {
  try { return execSync("git rev-parse HEAD", { encoding: "utf8" }).trim(); }
  catch { return "unknown"; }
})();

// ── CLI args ──────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}
function hasFlag(flag: string): boolean {
  return args.includes(flag);
}

const _rawOutputDir = getArg("--output");
if (!_rawOutputDir) {
  console.error(
    "[ERROR] --output is required. Use a new run-scoped directory, " +
      "for example: benchmarks/competitive/runs/<run-id>/outputs",
  );
  process.exit(1);
}
const OUTPUT_DIR: string = _rawOutputDir;
assertRunScopedDirectory(OUTPUT_DIR, "outputs");
const BASE_URL = getArg("--base-url") ?? "http://localhost:5000";
const OVERWRITE = hasFlag("--overwrite");
const ONLY_MODELS = getArg("--only")?.split(",").map((s) => s.trim()) as ModelId[] | undefined;
const ONLY_FIXTURES = getArg("--fixture")?.split(",").map((s) => s.trim());

/**
 * Optional pre-minted X-Validation-Bypass HMAC token (Task #1202 bypass lane).
 * When set, injected on every RESONANCE request so the production rate-limit
 * and invite-code throttle gates are bypassed without burning invite uses.
 * Read from --bypass-token flag or VALIDATION_BYPASS_TOKEN env var.
 * Token format: 64-char hex (sha256 HMAC of "<clientIp>:<YYYY-MM-DD>").
 * The token must have been minted for the current egress IP + UTC day.
 */
const BYPASS_TOKEN: string = getArg("--bypass-token") ?? process.env.VALIDATION_BYPASS_TOKEN ?? "";

const _inviteCodesRaw = getArg("--invite-codes") ?? getArg("--invite-code") ?? process.env.RESONANCE_INVITE_CODE ?? "";
const INVITE_CODES: string[] = _inviteCodesRaw.split(",").map(s => s.trim()).filter(Boolean);

// ── Helpers ───────────────────────────────────────────────────────────────

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function outputPath(model: ModelId, fixtureId: string): string {
  return path.join(OUTPUT_DIR, `${model}--${fixtureId}.json`);
}

// Collection run identifier — generated once at process startup using the
// canonical generateRunId() utility (Task #2439). Written into provenance so
// all artifacts from a single invocation share a cohort identity, enabling
// score-track1.ts to detect and reject mixed-cohort scoring runs.
const COLLECTION_RUN_ID = generateRunId();

function saveOutput(output: ModelOutput, fixture: CompetitiveFixture): void {
  output.execution ??= classifyOutputForScoring(output);
  // Pass collectionRunId via opts so buildCollectionProvenance embeds it
  // properly — no type-cast hack needed (Task #2440).
  output.provenance = buildCollectionProvenance(fixture, output, {
    collectionRunId: COLLECTION_RUN_ID,
  });
  const destPath = outputPath(output.model, output.fixture_id);
  // FIX-004: Archive-before-overwrite immutability guard.
  // When OVERWRITE mode is active and a prior artifact exists at the destination
  // path, preserve the original under a timestamped archive sidecar BEFORE writing
  // the new artifact. This prevents run N from silently destroying the evidence
  // from run N-1, which is critical for forensic diagnosis of fixture regressions.
  if (OVERWRITE && fs.existsSync(destPath)) {
    const archiveStamp = new Date().toISOString().replace(/[:.]/g, "-");
    const archivePath = destPath.replace(/\.json$/, `.archive.${archiveStamp}.json`);
    try {
      fs.copyFileSync(destPath, archivePath);
      console.log(`  [ARCHIVE] ${path.basename(destPath)} → ${path.basename(archivePath)}`);
    } catch (archiveErr: unknown) {
      console.warn(
        `  [ARCHIVE-WARN] Could not archive ${destPath} before overwrite: ` +
        `${archiveErr instanceof Error ? archiveErr.message : String(archiveErr)}`,
      );
    }
  }
  fs.writeFileSync(destPath, JSON.stringify(output, null, 2));
}

// ── Task #2226 step 7 — locked per-session receipt sidecar ─────────────────
// Benchmark sessions reach terminal state through the normal finalization path,
// which writes the SINGLE LOCKED per-session receipt to session_receipts
// (server/lib/runtime/terminal-truth-snapshot.ts). Record that locked row
// alongside the collected output so scored artifacts are provable against the
// authoritative record instead of a read-time recompute. The receipt-read API
// wiring is a later task, so the collector — which already runs locally with
// DATABASE_URL — reads the locked row directly by sessionId. It is read-only
// and never fabricates: a missing or unreadable receipt is recorded as null.

function receiptPath(model: ModelId, fixtureId: string): string {
  return path.join(OUTPUT_DIR, `${model}--${fixtureId}.receipt.json`);
}

async function fetchSessionReceipt(sessionId: number): Promise<Record<string, unknown> | null> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return null;
  const client = new Client({ connectionString: dbUrl });
  try {
    await client.connect();
    const res = await client.query(
      `SELECT publication_state, terminal_class, delivery_state,
              confidence_tier, coherence_score, confidence_posture,
              confidence_changed_outcome, withhold_reason_code,
              actual_model, actual_provider, model_provider_source,
              was_truncated, document_reachable_ratio, chunking_failed,
              recovered, recovered_by, proof_root_hash, proof_version, detail
         FROM session_receipts WHERE session_id = $1 LIMIT 1`,
      [sessionId],
    );
    return res.rows.length > 0 ? (res.rows[0] as Record<string, unknown>) : null;
  } catch (err: unknown) {
    console.warn(`    [RECEIPT-WARN] session ${sessionId}: could not read session_receipts — ${err instanceof Error ? err.message : String(err)}`);
    return null;
  } finally {
    try { await client.end(); } catch { /* non-fatal */ }
  }
}

// Task #2380 — raw synthesis fidelity: fetch the pre-delivery-chain synthesis
// directly from sessions.synthesized_output. The public-response endpoint does
// NOT expose this field (it returns { publicResponse, artifactDocument }); the
// top-level synthesizedOutput / finalPublicAnswer paths previously read from
// pubResp were absent and always null. DB read is the authoritative path.
// Best-effort: null is recorded if DATABASE_URL is unset or the read fails.
async function fetchSessionRawSynthesis(sessionId: number): Promise<string | null> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return null;
  const client = new Client({ connectionString: dbUrl });
  try {
    await client.connect();
    const res = await client.query(
      `SELECT synthesized_output FROM sessions WHERE id = $1 LIMIT 1`,
      [sessionId],
    );
    const val = res.rows.length > 0
      ? (res.rows[0] as Record<string, unknown>).synthesized_output
      : null;
    return typeof val === "string" && val.length > 0 ? val : null;
  } catch (err: unknown) {
    console.warn(`    [RAW-SYNTH-WARN] session ${sessionId}: could not read synthesized_output — ${err instanceof Error ? err.message : String(err)}`);
    return null;
  } finally {
    try { await client.end(); } catch { /* non-fatal */ }
  }
}

function saveReceiptSidecar(model: ModelId, fixtureId: string, sessionId: number, receipt: Record<string, unknown> | null): void {
  try {
    const payload = receipt !== null
      ? { sessionId, receipt }
      : { sessionId, receipt: null, reason: "no_receipt_row" };
    fs.writeFileSync(receiptPath(model, fixtureId), JSON.stringify(payload, null, 2));
  } catch (err: unknown) {
    console.warn(`    [RECEIPT-WARN] session ${sessionId}: could not write receipt sidecar — ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function shouldReuseCollectedOutput(model: ModelId, fixture: CompetitiveFixture): boolean {
  if (OVERWRITE) return false;
  const fp = outputPath(model, fixture.id);
  if (!fs.existsSync(fp)) return false;
  try {
    const data = JSON.parse(fs.readFileSync(fp, "utf8")) as ModelOutput;
    const result = isReusableCollectedOutput(data, fixture, model, COMMIT_HASH);
    if (!result.reusable) {
      console.log(`  [RECOLLECT] ${model} × ${fixture.id} — ${result.reason}`);
    }
    return result.reusable;
  } catch {
    return false;
  }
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
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(bodyStr),
        ...headers,
      },
    };
    const mod = urlObj.protocol === "https:" ? https : http;
    const req = mod.request(options, (res: any) => {
      let data = "";
      res.on("data", (chunk: Buffer) => { data += chunk.toString(); });
      res.on("end", () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error(`Non-JSON response (${res.statusCode}): ${data.slice(0, 200)}`)); }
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
      res.on("data", (chunk: Buffer) => { data += chunk.toString(); });
      res.on("end", () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error(`Non-JSON response (${res.statusCode}): ${data.slice(0, 200)}`)); }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

/** GET that also returns raw Set-Cookie headers — used for CSRF bootstrap. */
async function httpGetWithCookies(url: string, headers: Record<string, string> = {}): Promise<{ body: unknown; setCookies: string[] }> {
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
      const rawCookies = res.headers["set-cookie"] ?? [];
      const setCookies: string[] = Array.isArray(rawCookies) ? rawCookies : [rawCookies];
      let data = "";
      res.on("data", (chunk: Buffer) => { data += chunk.toString(); });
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

const CSRF_COOKIE_NAME = "resonance_csrf";

/**
 * Bootstrap a CSRF token by making a safe GET to the server, extracting
 * the resonance_csrf cookie the server sets, and returning the token value plus
 * the full cookie string to echo back on subsequent POST requests.
 * Injects the bypass header if BYPASS_TOKEN is configured.
 */
async function bootstrapCsrfToken(): Promise<{ token: string; cookieHeader: string }> {
  const extraHeaders: Record<string, string> = BYPASS_TOKEN ? { "x-validation-bypass": BYPASS_TOKEN } : {};
  const { setCookies } = await httpGetWithCookies(`${BASE_URL}/api/health`, extraHeaders);
  for (const cookieStr of setCookies) {
    const match = cookieStr.match(new RegExp(`^${CSRF_COOKIE_NAME}=([^;]+)`));
    if (match) {
      const token = match[1];
      return { token, cookieHeader: `${CSRF_COOKIE_NAME}=${token}` };
    }
  }
  throw new Error(
    `CSRF bootstrap failed — no ${CSRF_COOKIE_NAME} cookie in GET /api/health response.\n` +
    `Set-Cookie headers: ${JSON.stringify(setCookies)}`
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  return results;
}

// ── RESONANCE collector ───────────────────────────────────────────────────

const TERMINAL_STATUSES = new Set([
  "completed", "completed_with_errors", "failed",
  "hardlocked", "hardlocked_reviewable", "knowledge_gap",
]);

// ── M-4: null publicationState retry constants ────────────────────────────
// Sessions in a terminal status may have publicationState=null if the
// V2 finalization write hasn't settled yet. Retry up to 5 times before
// marking the run as settling_failed.
const MAX_NULL_PUB_STATE_RETRIES = 5;
const NULL_PUB_STATE_RETRY_DELAY_MS = 4000;

// ── M-3: clean public output extraction ──────────────────────────────────
// Extracts the clean, sanitized public answer from the API response.
// Priority: resolvedPublicAnswer → answer → publicDecisionOutput.
// Raw synthesizedOutput is deliberately excluded — it may contain protocol
// markers and metadata not intended for external scoring. Sessions without
// any clean public output are marked NO_CLEAN_PUBLIC_OUTPUT and not scored.

interface CleanOutputExtracted {
  valid: true;
  output: string;
}
interface NoCleanOutput {
  valid: false;
  reason: "NO_CLEAN_PUBLIC_OUTPUT";
}
type ExtractCleanOutputResult = CleanOutputExtracted | NoCleanOutput;

/** @internal test-only export — do not use in production code. */
export const _extractCleanPublicOutputForTest: (pubResp: any) => ExtractCleanOutputResult =
  (pubResp) => extractCleanPublicOutput(pubResp);

function extractCleanPublicOutput(pubResp: any): ExtractCleanOutputResult {
  const pr = pubResp?.publicResponse ?? {};

  // Priority 0: publication.benchmarkPayload — canonical publication object (Task #2386).
  // This is the authoritative scored form when the publication engine has run.
  if (typeof pubResp?.publication?.benchmarkPayload === "string" && pubResp.publication.benchmarkPayload.trim().length > 0) {
    return { valid: true, output: pubResp.publication.benchmarkPayload };
  }

  // Priority 1: presentation.resolvedPublicAnswer — the final sharpened public answer
  if (typeof pr.presentation?.resolvedPublicAnswer === "string" && pr.presentation.resolvedPublicAnswer.trim().length > 0) {
    return { valid: true, output: pr.presentation.resolvedPublicAnswer };
  }

  // Priority 2: answer field in publicResponse — clean synthesized public answer
  if (typeof pr.answer === "string" && pr.answer.trim().length > 0) {
    return { valid: true, output: pr.answer };
  }

  // Repair 5: Priority 3 (publicDecisionOutput) removed. That is an internal field that
  // may contain undelivered synthesis and must never be scored directly. Sessions without
  // a clean public answer record NO_CLEAN_PUBLIC_OUTPUT and are not scored.

  // Diagnostic provenance — logged for debugging withhold-vs-delivery mismatches, never scored.
  const _internalSynthesisLength = typeof pubResp?.synthesizedOutput === "string"
    ? (pubResp.synthesizedOutput as string).length
    : 0;
  const _pr2 = pubResp?.publicResponse ?? {};
  const _publicAnswerLength =
    typeof (_pr2 as any)?.presentation?.resolvedPublicAnswer === "string"
      ? ((_pr2 as any).presentation.resolvedPublicAnswer as string).length
      : typeof (_pr2 as any)?.answer === "string"
        ? ((_pr2 as any).answer as string).length
        : 0;
  if (_internalSynthesisLength > 0 && _publicAnswerLength === 0) {
    console.debug(
      `[collect-outputs] extractCleanPublicOutput: internalSynthesisPresent=true ` +
      `internalSynthesisLength=${_internalSynthesisLength} publicAnswerLength=0 ` +
      `publicInternalMismatch=true — session has internal synthesis but no clean public answer`,
    );
  }

  // No clean public output found. Raw synthesizedOutput and publicDecisionOutput are
  // intentionally excluded — they may contain internal protocol markers.
  return { valid: false, reason: "NO_CLEAN_PUBLIC_OUTPUT" };
}

async function collectResonance(fixture: CompetitiveFixture, inviteCode: string): Promise<ModelOutput> {
  const start = Date.now();
  try {
    if (!inviteCode) {
      throw new Error("RESONANCE requires --invite-codes or RESONANCE_INVITE_CODE env var");
    }

    // Bypass header — injected on every RESONANCE request when BYPASS_TOKEN is set.
    // This lets the harness skip the production rate-limit / invite-use throttle
    // without burning invite code uses (Task #1202 validation-bypass lane).
    const bypassHeader: Record<string, string> = BYPASS_TOKEN
      ? { "x-validation-bypass": BYPASS_TOKEN }
      : {};

    if (BYPASS_TOKEN) {
      console.log(`    [BYPASS] x-validation-bypass header active (tokenId=${BYPASS_TOKEN.slice(0, 8)}…)`);
    }

    // Step 1: bootstrap CSRF token (double-submit cookie pattern)
    const csrf = await bootstrapCsrfToken();

    // Step 2: redeem invite code → obtain resonance_session token
    const redeemResp = await httpPost(`${BASE_URL}/api/public/invite/redeem`, {
      code: inviteCode,
      termsAccepted: true,
    }, {
      "Cookie": csrf.cookieHeader,
      "x-csrf-token": csrf.token,
      ...bypassHeader,
    }) as any;

    if (redeemResp?.message?.includes("Invalid") || redeemResp?.message?.includes("expired")) {
      throw new Error(`Invite code rejected: ${redeemResp.message}`);
    }
    if (typeof redeemResp?.token !== "string") {
      throw new Error(`Invite redeem failed: ${JSON.stringify(redeemResp).slice(0, 200)}`);
    }

    const sessionToken = redeemResp.token as string;
    const sessionCookie = `${csrf.cookieHeader}; resonance_session=${sessionToken}`;

    // Step 3: start the run
    const runResp = await httpPost(`${BASE_URL}/api/public/run`, {
      input: fixture.prompt,
      executionMode: "analyze",
    }, {
      "Cookie": sessionCookie,
      "x-csrf-token": csrf.token,
      ...bypassHeader,
    }) as any;

    if (typeof runResp?.sessionId !== "number") {
      throw new Error(`Run failed: ${JSON.stringify(runResp).slice(0, 200)}`);
    }

    const sessionId = runResp.sessionId as number;

    // Step 4: trigger auto-run (required by execution contract)
    try {
      await httpPost(`${BASE_URL}/api/public/sessions/${sessionId}/auto-run`, {}, {
        "Cookie": sessionCookie,
        "x-csrf-token": csrf.token,
        ...bypassHeader,
      });
    } catch (_autoRunErr) {
      // auto-run returning 400/409 is normal if the loop already started
    }

    // Step 5: poll until terminal — liveness-based, not wall-clock-based.
    // Keep waiting as long as the status endpoint responds (session is alive).
    // Give up only after MAX_CONSECUTIVE_POLL_FAILURES consecutive network errors
    // (server is genuinely dead) or after ABSOLUTE_HARD_LIMIT_MS as a backstop.
    const ABSOLUTE_HARD_LIMIT_MS = 45 * 60 * 1000;
    const POLL_INTERVAL_MS = 6000;
    const MAX_CONSECUTIVE_POLL_FAILURES = 5;
    const hardStop = Date.now() + ABSOLUTE_HARD_LIMIT_MS;
    let consecutivePollFailures = 0;
    // M-4: track null-publicationState retries per session
    let nullPubStateRetries = 0;

    while (Date.now() < hardStop) {
      await sleep(POLL_INTERVAL_MS);
      let status: any;
      try {
        status = await httpGet(
          `${BASE_URL}/api/public/status/${sessionId}`,
          { "Cookie": sessionCookie, ...bypassHeader },
        );
        consecutivePollFailures = 0;
      } catch (pollErr) {
        consecutivePollFailures++;
        const msg = pollErr instanceof Error ? pollErr.message : String(pollErr);
        console.warn(`    [POLL-WARN] Status fetch failed (${consecutivePollFailures}/${MAX_CONSECUTIVE_POLL_FAILURES}): ${msg}`);
        if (consecutivePollFailures >= MAX_CONSECUTIVE_POLL_FAILURES) {
          throw new Error(`Status endpoint unreachable after ${MAX_CONSECUTIVE_POLL_FAILURES} consecutive failures — server appears dead`);
        }
        continue;
      }
      const st: string = (status as any)?.status ?? (status as any)?.sessionStatus ?? "";
      if (TERMINAL_STATUSES.has(st)) {
        // M-4: retry when publicationState is null on a terminal session.
        // The V2 finalization write (publicationState + terminalStateLocked) may
        // not have settled yet. Allow up to MAX_NULL_PUB_STATE_RETRIES before
        // marking the run as settling_failed.
        const currentPubState: string | null =
          typeof (status as any)?.publicationState === "string"
            ? (status as any).publicationState
            : null;
        if (currentPubState === null && nullPubStateRetries < MAX_NULL_PUB_STATE_RETRIES) {
          nullPubStateRetries++;
          console.warn(
            `    [PUB-STATE-NULL] Session ${sessionId}: publicationState=null on terminal ` +
            `status=${st} (retry ${nullPubStateRetries}/${MAX_NULL_PUB_STATE_RETRIES})`,
          );
          await sleep(NULL_PUB_STATE_RETRY_DELAY_MS);
          continue;
        }
        if (currentPubState === null) {
          console.error(
            `    [PUB-STATE-SETTLING-FAIL] Session ${sessionId}: publicationState ` +
            `persists null after ${MAX_NULL_PUB_STATE_RETRIES} retries — marking settling_failed`,
          );
          return {
            model: "resonance",
            fixture_id: fixture.id,
            collected_at_iso: new Date().toISOString(),
            output: "",
            duration_ms: Date.now() - start,
            error: "settling_failed",
            execution: {
              classification: "settling_failed",
              scorable: false,
              reason: "publication state remained null after terminal-settlement retries",
              terminal_status: st,
              publication_state: null,
              terminal_class: null,
              delivery_state: null,
              withhold_reason_code: null,
            },
          };
        }

        // Step 6: fetch public response
        const pubResp = await httpGet(
          `${BASE_URL}/api/sessions/${sessionId}/public-response`,
          { "Cookie": sessionCookie, ...bypassHeader },
        ) as any;

        // M-3: extract clean public output — never fall through to raw synthesizedOutput.
        // Sessions with only raw synthesizedOutput (containing protocol markers) are
        // marked NO_CLEAN_PUBLIC_OUTPUT and excluded from scoring.
        const extracted = extractCleanPublicOutput(pubResp);
        let output: string;
        let outputError: string | undefined;
        // Task #2380: deliveredAnswer and answerSource record which field was used
        // so scorers can distinguish the canonical delivered answer from legacy `output`.
        let deliveredAnswer: string | null;
        // answerSourceRaw: API field that provided the delivered answer (intermediate
        // classification, used below to compute the semantic answerSource label).
        // Task #2386: added "publication_benchmark_payload" as the P0 source label.
        let answerSourceRaw: "publication_benchmark_payload" | "final_public_answer_field" | "public_response_fallback" | "decision_output_fallback" | "noCleanOutput";
        if (extracted.valid) {
          output = extracted.output;
          deliveredAnswer = extracted.output;
          // Mirror extractCleanPublicOutput priority order to determine provenance field.
          // P0 check must come before all others — same precedence as extractCleanPublicOutput.
          const _pr = pubResp?.publicResponse ?? {};
          if (typeof pubResp?.publication?.benchmarkPayload === "string" && pubResp.publication.benchmarkPayload.trim().length > 0) {
            answerSourceRaw = "publication_benchmark_payload";
          } else if (typeof _pr.presentation?.resolvedPublicAnswer === "string" && _pr.presentation.resolvedPublicAnswer.trim().length > 0) {
            answerSourceRaw = "final_public_answer_field";
          } else if (typeof _pr.answer === "string" && _pr.answer.trim().length > 0) {
            answerSourceRaw = "public_response_fallback";
          } else {
            answerSourceRaw = "decision_output_fallback";
          }
        } else {
          output = "";
          deliveredAnswer = null;
          answerSourceRaw = "noCleanOutput";
          outputError = extracted.reason;
          console.warn(
            `    [NO-CLEAN-OUTPUT] Session ${sessionId}: ${extracted.reason} — ` +
            `run will not be scored (no clean public answer found)`,
          );
        }

        // Step 7: capture diagnostic fields from the terminal status response
        // and the public-response payload.
        //
        // Available via public status endpoint (added to statusPayload):
        //   routeFamily, publicationState, runId (from adaptiveIntelligence.publicProof.runId)
        //
        // Available via public-response endpoint:
        //   renderedPublicOutput — presentation.resolvedPublicAnswer / answer (scored form)
        //
        // Task #2380: canonicalOutput is now DB-sourced rawSynthesis (pre-delivery-chain).
        // The top-level synthesizedOutput / finalPublicAnswer fields previously read here
        // are absent from the { publicResponse, artifactDocument } API response shape and
        // always evaluated to null — the DB query in fetchSessionRawSynthesis is the
        // authoritative path. rawSynthesis is fetched below alongside the receipt.
        //
        // Sharpening-specific fields are not exposed by any public or admin API
        // without server-side instrumentation changes — recorded as explicit null
        // per the diagnostic contract.
        // M-3: renderedPublicOutput is the clean extracted answer, or null if none was found
        const renderedPublicOutput: string | null = extracted.valid ? extracted.output : null;

        // Task #2226 step 7 — record the SINGLE LOCKED per-session receipt
        // (written at finalization) alongside the benchmark output so scored
        // artifacts are provable against the locked record, not a read-time
        // recompute. Best-effort: a missing/unreadable receipt is recorded null.
        //
        // Task #2380: rawSynthesis is fetched here (before resonance_diagnostics) so
        // it can be used as the canonical canonicalOutput value in the diagnostics block.
        const receipt = await fetchSessionReceipt(sessionId);
        const rawSynthesis = await fetchSessionRawSynthesis(sessionId);
        saveReceiptSidecar("resonance", fixture.id, sessionId, receipt);

        const receiptString = (key: string): string | null =>
          typeof receipt?.[key] === "string" ? receipt[key] as string : null;
        const receiptPublicationState = receiptString("publication_state");
        const terminalClass = receiptString("terminal_class");
        const deliveryState = receiptString("delivery_state");
        const withholdReasonCode = receiptString("withhold_reason_code")
          ?? (typeof status?.withholdReasonCode === "string" ? status.withholdReasonCode : null);
        const execution = classifyResonanceExecution({
          terminalStatus: st,
          publicationState: currentPubState,
          receiptPublicationState,
          terminalClass,
          deliveryState,
          withholdReasonCode,
          hasCleanPublicAnswer: extracted.valid,
        });
        if (!execution.scorable) {
          outputError = execution.classification;
          console.warn(
            `    [INELIGIBLE] Session ${sessionId}: ${execution.classification} — ${execution.reason}`,
          );
        }

        // Task #2380: semantic answerSource — map API field origin + delivery chain
        // recovery info from session_receipts into the canonical semantic label set.
        const answerSource: string | null = (() => {
          if (answerSourceRaw === "noCleanOutput") return "noCleanOutput";
          if (!receipt) return "final_public_answer";
          const recovered = receipt.recovered === true;
          if (recovered) {
            const recoveredBy = typeof receipt.recovered_by === "string" ? receipt.recovered_by : "";
            if (recoveredBy.toLowerCase().includes("advisory")) return "advisory_recovery_body";
            return "reclassified_synthesis";
          }
          if (answerSourceRaw === "public_response_fallback") return "public_response_fallback";
          return "final_public_answer";
        })();

        const resonance_diagnostics = {
          sessionId,
          runId: (typeof status?.runId === "string" ? status.runId : null) as string | null,
          routeFamily: (typeof status?.routeFamily === "string" ? status.routeFamily : null) as string | null,
          publicationState: currentPubState,
          terminalStatus: st,
          terminalClass,
          deliveryState,
          receiptPublicationState,
          withholdReasonCode,
          receiptAvailable: receipt !== null,
          // Task #2380: canonicalOutput is DB-sourced rawSynthesis (sessions.synthesized_output).
          // The top-level synthesizedOutput / finalPublicAnswer paths previously used here were
          // absent from the { publicResponse, artifactDocument } API response shape (always null).
          canonicalOutput: rawSynthesis,
          renderedPublicOutput,
          sharpeningRouteFamily: null as null,
          decisiveRecommendationFrontLoaded: null as null,
          sharpeningRan: null as null,
          retryRan: null as null,
          primaryRecommendation: null as null,
          finalRecommendation: null as null,
          recommendationMatch: null as null,
        };

        // Task #2421 — Part 1B producer provenance.
        // Persist actual_provider, actual_model, model_provider_source from session_receipts
        // so the Part 1B scorer can determine which judge family to exclude.
        const producerActualProvider = receiptString("actual_provider");
        const producerActualModel = receiptString("actual_model");
        const producerModelProviderSource = receiptString("model_provider_source");
        // Normalize actual_provider to canonical family for Part 1B judge-panel selection.
        const producerProviderFamily: string | null = (() => {
          if (!producerActualProvider) return null;
          const lower = producerActualProvider.toLowerCase().trim();
          if (lower === "openai") return "openai";
          if (lower === "anthropic") return "anthropic";
          if (lower === "google" || lower === "gemini") return "google";
          return null;
        })();

        return {
          model: "resonance",
          fixture_id: fixture.id,
          collected_at_iso: new Date().toISOString(),
          output,
          deliveredAnswer,
          rawSynthesis,
          answerSource,
          duration_ms: Date.now() - start,
          commit_hash: COMMIT_HASH,
          model_version: COMMIT_HASH,
          ...(outputError ? { error: outputError } : {}),
          execution,
          resonance_diagnostics,
          producerActualProvider,
          producerActualModel,
          producerModelProviderSource,
          producerProviderFamily,
        };
      }
    }
    throw new Error(`RESONANCE session exceeded ${ABSOLUTE_HARD_LIMIT_MS / 60000}-minute hard limit — server-side watchdog should have terminated it`);
  } catch (err: unknown) {
    return {
      model: "resonance",
      fixture_id: fixture.id,
      collected_at_iso: new Date().toISOString(),
      output: "",
      duration_ms: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ── GPT-5 collector ───────────────────────────────────────────────────────

async function collectGpt5(fixture: CompetitiveFixture): Promise<ModelOutput> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return { model: "gpt-5", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "", error: "OPENAI_API_KEY not set" };
  }
  const start = Date.now();
  try {
    const gpt5Url = process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions";
    const resp = await httpPost(gpt5Url, {
      model: "gpt-5",
      messages: [
        { role: "user", content: fixture.prompt },
      ],
      max_completion_tokens: 32000,
    }, { Authorization: `Bearer ${apiKey}` }) as any;

    const output = resp?.choices?.[0]?.message?.content ?? "";
    return {
      model: "gpt-5",
      fixture_id: fixture.id,
      collected_at_iso: new Date().toISOString(),
      output,
      token_usage: resp?.usage ? { prompt: resp.usage.prompt_tokens, completion: resp.usage.completion_tokens } : undefined,
      duration_ms: Date.now() - start,
      commit_hash: COMMIT_HASH,
      model_version: "gpt-5",
    };
  } catch (err: unknown) {
    return { model: "gpt-5", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "", duration_ms: Date.now() - start, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Claude Sonnet 4.5 collector ───────────────────────────────────────────

async function collectClaude(fixture: CompetitiveFixture): Promise<ModelOutput> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return { model: "claude-sonnet-4-5", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "", error: "ANTHROPIC_API_KEY not set" };
  }
  const start = Date.now();
  try {
    const resp = await httpPost("https://api.anthropic.com/v1/messages", {
      model: "claude-sonnet-4-5-20250929",
      max_tokens: 1200,
      messages: [{ role: "user", content: fixture.prompt }],
    }, {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    }) as any;

    if (resp?.type === "error" || resp?.error) {
      throw new Error(`Anthropic API error: ${JSON.stringify(resp.error ?? resp)}`);
    }
    const output = resp?.content?.[0]?.text ?? "";
    return {
      model: "claude-sonnet-4-5",
      fixture_id: fixture.id,
      collected_at_iso: new Date().toISOString(),
      output,
      token_usage: resp?.usage ? { prompt: resp.usage.input_tokens, completion: resp.usage.output_tokens } : undefined,
      duration_ms: Date.now() - start,
      commit_hash: COMMIT_HASH,
      model_version: "claude-sonnet-4-5-20250929",
    };
  } catch (err: unknown) {
    return { model: "claude-sonnet-4-5", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "", duration_ms: Date.now() - start, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Gemini 3.5 Flash collector ────────────────────────────────────────────

async function collectGemini(fixture: CompetitiveFixture): Promise<ModelOutput> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { model: "gemini-3.5-flash", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "", error: "GEMINI_API_KEY not set" };
  }
  const start = Date.now();
  try {
    const resp = await httpPost(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=${apiKey}`,
      {
        contents: [{ parts: [{ text: fixture.prompt }] }],
        // No explicit temperature set — use Gemini's model default for competitive
        // fairness. GPT-5 and Claude Sonnet collectors also omit temperature, so all
        // three competitors run at their respective model defaults. Setting temperature
        // here would give Gemini a fixed creative/conservative bias that other models
        // do not share, making cross-model scoring less comparable.
        generationConfig: { maxOutputTokens: 1200 },
      },
      {}
    ) as any;

    const output = resp?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    return {
      model: "gemini-3.5-flash",
      fixture_id: fixture.id,
      collected_at_iso: new Date().toISOString(),
      output,
      duration_ms: Date.now() - start,
      commit_hash: COMMIT_HASH,
      model_version: "gemini-3.5-flash",
    };
  } catch (err: unknown) {
    return { model: "gemini-3.5-flash", fixture_id: fixture.id, collected_at_iso: new Date().toISOString(), output: "", duration_ms: Date.now() - start, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Main ──────────────────────────────────────────────────────────────────

// Governed benchmark cohort: 3 models × 15 fixtures = 45 expected cells.
// Gemini excluded: gemini-3.5-flash provider unavailable (confirmed 2026-07-23 health probe).
// To restore 4-model / 60-cell cohort, add "gemini-3.5-flash" back and verify GEMINI_API_KEY.
const ALL_MODELS: ModelId[] = ["resonance", "gpt-5", "claude-sonnet-4-5"];
const COLLECTORS: Record<ModelId, (f: CompetitiveFixture, code: string) => Promise<ModelOutput>> = {
  "resonance": collectResonance,
  "gpt-5": (f) => collectGpt5(f),
  "claude-sonnet-4-5": (f) => collectClaude(f),
  "gemini-3.5-flash": (f) => collectGemini(f),
};

async function main(): Promise<void> {
  ensureDir(OUTPUT_DIR);

  const models = ONLY_MODELS ?? ALL_MODELS;
  const fixtures = ONLY_FIXTURES
    ? COMPETITIVE_FIXTURES.filter((f) => ONLY_FIXTURES.includes(f.id))
    : COMPETITIVE_FIXTURES;

  const concurrency = INVITE_CODES.length > 1 ? INVITE_CODES.length : 1;
  const startedAt = new Date();
  const manifest: CollectionRunManifest = {
    schema_version: COMPETITIVE_SCHEMA_VERSION,
    run_id: `collection-${startedAt.toISOString().replace(/[-:.TZ]/g, "")}`,
    started_at_iso: startedAt.toISOString(),
    completed_at_iso: null,
    fixtures_version: FIXTURES_VERSION,
    fixture_ids: fixtures.map((fixture) => fixture.id),
    model_ids: models,
    collection_protocol_version: COLLECTION_PROTOCOL_VERSION,
    // Task #2440 — first-class cohort identity and per-cell status tracking.
    collection_run_id: COLLECTION_RUN_ID,
    collection_status: "initialized",
    per_cell_status: {},
    cells: [],
  };
  const recordCell = (fixture: CompetitiveFixture, model: ModelId, output: ModelOutput, reused: boolean): void => {
    output.execution ??= classifyOutputForScoring(output);
    const cellStatus = reused ? "reused" : output.execution.scorable ? "collected" : output.error ? "error" : "ineligible";
    manifest.cells.push({
      fixture_id: fixture.id,
      model,
      status: cellStatus,
      classification: output.execution.classification,
      reason: output.execution.reason,
      output_hash: output.provenance?.output_hash,
      // Task #2440 — cohort membership hashes for mixed-run detection.
      prompt_hash: output.provenance?.prompt_hash ?? null,
      evaluator_context_hash: output.provenance?.evaluator_context_hash ?? null,
      artifact_hash: output.provenance?.output_hash ?? null,
    });
    // Task #2440 — per_cell_status index for O(1) membership lookup.
    if (manifest.per_cell_status) {
      manifest.per_cell_status[`${fixture.id}::${model}`] = cellStatus;
    }
  };
  fs.writeFileSync(path.join(OUTPUT_DIR, "collection-run-manifest.json"), JSON.stringify(manifest, null, 2));

  console.log(`\n═══ RESONANCE Competitive Benchmark — Output Collection ═══`);
  console.log(`Fixtures version: ${FIXTURES_VERSION}`);
  console.log(`Models: ${models.join(", ")}`);
  console.log(`Fixtures: ${fixtures.map((f) => f.id).join(", ")}`);
  console.log(`Output dir: ${OUTPUT_DIR}`);
  console.log(`Overwrite existing: ${OVERWRITE}`);
  console.log(`Invite codes: ${INVITE_CODES.join(", ")} (concurrency=${concurrency})\n`);

  let collected = 0;
  let skipped = 0;
  let errors = 0;

  // Resonance runs in parallel using the code pool
  if (models.includes("resonance")) {
    const resonanceTasks = fixtures.map((fixture, i) => async () => {
      const code = INVITE_CODES[i % INVITE_CODES.length];
      if (shouldReuseCollectedOutput("resonance", fixture)) {
        console.log(`  [SKIP] resonance × ${fixture.id} — provenance matches`);
        const reusedOutput = JSON.parse(fs.readFileSync(outputPath("resonance", fixture.id), "utf8")) as ModelOutput;
        recordCell(fixture, "resonance", reusedOutput, true);
        skipped++;
        return;
      }
      console.log(`  [RUN ] resonance × ${fixture.id} (${fixture.domain})...`);
      const output = await collectResonance(fixture, code);
      if (output.error) {
        console.error(`  [FAIL] resonance × ${fixture.id}: ${output.error}`);
        errors++;
      } else {
        const preview = output.output.slice(0, 80).replace(/\n/g, " ");
        console.log(`  [DONE] resonance × ${fixture.id} — ${output.output.length} chars, ${output.duration_ms}ms — "${preview}..."`);
        collected++;
      }
      saveOutput(output, fixture);
      recordCell(fixture, "resonance", output, false);
    });
    await withConcurrency(resonanceTasks, concurrency);
  }

  // Non-resonance models run sequentially (external API rate limits)
  for (const fixture of fixtures) {
    for (const model of models.filter(m => m !== "resonance")) {
      if (shouldReuseCollectedOutput(model, fixture)) {
        console.log(`  [SKIP] ${model} × ${fixture.id} — provenance matches`);
        const reusedOutput = JSON.parse(fs.readFileSync(outputPath(model, fixture.id), "utf8")) as ModelOutput;
        recordCell(fixture, model, reusedOutput, true);
        skipped++;
        continue;
      }
      console.log(`  [RUN ] ${model} × ${fixture.id} (${fixture.domain})...`);
      const collector = COLLECTORS[model];
      const output = await collector(fixture, "");
      if (output.error) {
        console.error(`  [FAIL] ${model} × ${fixture.id}: ${output.error}`);
        errors++;
      } else {
        const preview = output.output.slice(0, 80).replace(/\n/g, " ");
        console.log(`  [DONE] ${model} × ${fixture.id} — ${output.output.length} chars, ${output.duration_ms}ms — "${preview}..."`);
        collected++;
      }
      saveOutput(output, fixture);
      recordCell(fixture, model, output, false);
      await sleep(1000);
    }
  }

  console.log(`\n═══ Collection complete ═══`);
  console.log(`  Collected: ${collected}`);
  console.log(`  Skipped:   ${skipped}`);
  console.log(`  Errors:    ${errors}`);
  console.log(`  Output:    ${path.resolve(OUTPUT_DIR)}\n`);

  manifest.completed_at_iso = new Date().toISOString();
  // Task #2440 — set final collection_status so scorers can distinguish
  // complete cohorts from partial ones.
  manifest.collection_status = errors > 0 ? "partial" : "completed";
  fs.writeFileSync(path.join(OUTPUT_DIR, "collection-run-manifest.json"), JSON.stringify(manifest, null, 2));

  if (errors > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
