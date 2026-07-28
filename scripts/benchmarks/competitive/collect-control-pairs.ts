#!/usr/bin/env tsx
/**
 * Task #2495 — Control Effectiveness Scoreboard: Paired Collector
 *
 * Collects raw-vs-controlled output pairs for the control effectiveness benchmark.
 *
 * Raw arm: calls the selected base model directly via callRawBenchmarkModel()
 * (no HTTP endpoint, no RESONANCE pipeline, no system prompt, no tools).
 *
 * Controlled arm: runs a real RESONANCE session via the existing HTTP
 * collection path (CSRF-bootstrapped, invite-code authenticated).
 *
 * Both arms: 3 repetitions per fixture/model combination (configurable).
 *
 * After collection, classifies pair_mode from execution receipts:
 *   - strict_same_model: all generative calls used exact same provider/model
 *   - same_primary_model_multistage_runtime: primary matches, per-phase unknown
 *   - runtime_vs_raw_reference: provider/model mismatch
 *   - invalid_model_attribution: receipt absent
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
 *     --fixtures dev \
 *     --model gpt-4o \
 *     --provider openai \
 *     --output benchmarks/competitive/control/pairs \
 *     --invite-codes BENCH-BASELINE \
 *     --repetitions 3
 *
 * Smoke mode (1 fixture, 1 rep — validates auth + provider before full run):
 *   ... same args ... --smoke
 */

import * as fs from "fs";
import * as path from "path";
import * as https from "https";
import * as http from "http";
import { callRawBenchmarkModel } from "../../../server/lib/benchmark/counterfactual-runner";
import {
  bootstrapCsrf,
  authenticate,
  type CsrfState,
  type AuthState,
} from "./control-http-helpers";
import {
  DEVELOPMENT_FIXTURES,
  HELD_OUT_FIXTURES,
  FIXTURE_SCHEMA_VERSION,
  DEV_MANIFEST_HASH,
  HELD_OUT_MANIFEST_HASH,
} from "./control-fixtures";
import type { ControlBenchmarkFixture } from "../../../server/lib/benchmark/control-fixture-schema";
import type {
  ControlPairArmRun,
  ControlPairOutput,
  ControlPairMode,
  SessionExecutionReceipt,
} from "./types";
import { isTerminalSessionStatus } from "../../../shared/session-state-machine";
import { SessionPollResponseSchema } from "../../../shared/session-poll-schema";

const COLLECTION_PROTOCOL_VERSION = "1.0.0";

/**
 * Normalise a provider string for equality comparison.
 * Exported so tests and classifyPairMode can share the same function.
 */
export function normalizeProvider(p: string): string {
  return p.toLowerCase().replace(/[^a-z]/g, "");
}
const REPETITIONS = 3;

// ── Argument parsing ───────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}
function requireArg(flag: string): string {
  const val = getArg(flag);
  if (!val) {
    console.error(`[ERROR] Missing required argument: ${flag}`);
    process.exit(1);
  }
  return val;
}

const fixtureSet = getArg("--fixtures") ?? "dev";
// Task #2653 — optional run-scope binding so collection manifests record the
// official run ID when invoked by run-official-control-benchmark.ts.
const officialRunId = getArg("--run-id") ?? null;
const baseModel = requireArg("--model");
const provider = requireArg("--provider");
const outputDir = requireArg("--output");
const _inviteCodesRaw = getArg("--invite-codes") ?? getArg("--invite-code") ?? "";
const INVITE_CODES: string[] = _inviteCodesRaw.split(",").map((s) => s.trim()).filter(Boolean);
const isSmokeMode = args.includes("--smoke");
// In smoke mode, force repetitions to 1 regardless of --repetitions flag.
const repetitionsArg = isSmokeMode
  ? 1
  : parseInt(getArg("--repetitions") ?? String(REPETITIONS), 10);
const baseUrl = getArg("--base-url") ?? "http://localhost:5000";
const CONCURRENCY = INVITE_CODES.length > 1 ? INVITE_CODES.length : parseInt(getArg("--concurrency") ?? "5");
const CONSECUTIVE_FAIL_ABORT = 6;

/** Shared mutable health state passed by reference to concurrent task closures. */
interface ProviderHealthState {
  consecutiveFailures: number;
  providerAborted: boolean;
}

if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}

// ── HTTP helpers ───────────────────────────────────────────────────────────

interface HttpResponse {
  statusCode: number;
  body: string;
  headers: Record<string, string | string[] | undefined>;
}

/**
 * POST with optional Cookie and x-csrf-token headers.
 * The csrfToken parameter is REQUIRED for all authenticated POST requests
 * (session create, etc.) — the CSRF middleware rejects requests that carry
 * a session cookie without a matching x-csrf-token header.
 */
function httpPost(
  url: string,
  payload: unknown,
  timeoutMs = 30_000,
  cookieHeader?: string,
  csrfToken?: string,
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const parsed = new URL(url);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;

    const headers: Record<string, string | number> = {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
    };
    if (cookieHeader) {
      headers["Cookie"] = cookieHeader;
    }
    if (csrfToken) {
      headers["x-csrf-token"] = csrfToken;
    }

    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port ? parseInt(parsed.port, 10) : isHttps ? 443 : 80,
        path: parsed.pathname + parsed.search,
        method: "POST",
        headers,
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () =>
          resolve({
            statusCode: res.statusCode ?? 0,
            body: data,
            headers: res.headers as Record<string, string | string[] | undefined>,
          }),
        );
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error(`HTTP POST timeout after ${timeoutMs}ms: ${url}`));
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

function httpGet(url: string, cookieHeader: string, timeoutMs = 60_000): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;

    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port ? parseInt(parsed.port, 10) : isHttps ? 443 : 80,
        path: parsed.pathname + parsed.search,
        method: "GET",
        headers: { Cookie: cookieHeader },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () =>
          resolve({
            statusCode: res.statusCode ?? 0,
            body: data,
            headers: res.headers as Record<string, string | string[] | undefined>,
          }),
        );
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error(`HTTP GET timeout after ${timeoutMs}ms: ${url}`));
    });
    req.on("error", reject);
    req.end();
  });
}

/** GET without a cookie header — used for preflight health check. */
function httpGetNoCookie(url: string, timeoutMs = 15_000): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;
    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port ? parseInt(parsed.port, 10) : isHttps ? 443 : 80,
        path: parsed.pathname + parsed.search,
        method: "GET",
        headers: {},
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () =>
          resolve({
            statusCode: res.statusCode ?? 0,
            body: data,
            headers: res.headers as Record<string, string | string[] | undefined>,
          }),
        );
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error(`HTTP GET timeout after ${timeoutMs}ms: ${url}`));
    });
    req.on("error", reject);
    req.end();
  });
}

/** Worker-pool concurrency helper — identical to the Track 2 collector pattern. */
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

/** Abort early if the server is not up before burning invite codes.
 *
 * Task #2504 — retries every 5 s for up to 90 s so that a server still booting
 * at script start does not immediately abort the run.  CSRF cookie absence is
 * treated as a transient "not fully initialized yet" signal rather than an
 * immediate fatal error, since the cookie appears only after the Vite SPA shell
 * completes its first response.
 */
async function preflightCheck(): Promise<void> {
  console.log(`[PREFLIGHT] Checking server health at ${baseUrl}...`);
  const RETRY_INTERVAL_MS = 5_000;
  const MAX_WAIT_MS = 90_000;
  const started = Date.now();
  let lastError = "";

  while (Date.now() - started < MAX_WAIT_MS) {
    try {
      const resp = await httpGetNoCookie(`${baseUrl}/api/health`, 10_000);
      if (resp.statusCode === 0) {
        lastError = "No response from server (statusCode=0)";
      } else {
        const setCookieHeader = resp.headers["set-cookie"];
        const setCookies = Array.isArray(setCookieHeader)
          ? setCookieHeader
          : [String(setCookieHeader ?? "")];
        const hasCsrf = setCookies.some((c) => c.startsWith("resonance_csrf="));
        if (!hasCsrf) {
          lastError = `Server responded (HTTP ${resp.statusCode}) but no CSRF cookie yet — app may still be initializing`;
        } else {
          console.log(`[PREFLIGHT] ✓ Server is up and initialized (elapsed ${Math.round((Date.now() - started) / 1000)}s).`);
          return;
        }
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    const elapsed = Math.round((Date.now() - started) / 1000);
    console.warn(`[PREFLIGHT] Not ready yet (${elapsed}s elapsed): ${lastError} — retrying in ${RETRY_INTERVAL_MS / 1000}s…`);
    await new Promise((r) => setTimeout(r, RETRY_INTERVAL_MS));
  }

  console.error(`\n[PREFLIGHT] ✗ Server did not become ready within ${MAX_WAIT_MS / 1000}s.`);
  console.error(`[PREFLIGHT] Last error: ${lastError}`);
  console.error(`[PREFLIGHT] Is the app running at ${baseUrl}? Aborting to avoid wasting invite codes.\n`);
  process.exit(1);
}

/**
 * COLLECTOR_ROUTE_MAP — every HTTP endpoint this script calls.
 *
 * Add entries here when adding new endpoint calls. The verifyCollectorRoutes()
 * preflight probes these before collection starts and aborts loudly if any
 * return a route-not-found response — preventing wrong-path failures from
 * burning invite codes or silently producing invalid data.
 */
const COLLECTOR_ROUTE_MAP = {
  health:        { method: "GET",  path: "/api/health" },
  inviteRedeem:  { method: "POST", path: "/api/public/invite/redeem" },
  sessionCreate: { method: "POST", path: "/api/public/run" },
  sessionPoll:   { method: "GET",  path: "/api/sessions/:id/public-response" },
  auditTrace:    { method: "GET",  path: "/api/admin/sessions/:id/audit-trace" },
} as const;

/**
 * Probes each POST endpoint in COLLECTOR_ROUTE_MAP with an empty body and
 * each GET endpoint with a sentinel ID. Aborts if any returns a route-not-found
 * response before a single invite code is consumed.
 *
 * A route that exists returns a validation error (4xx with JSON body).
 * A route that doesn't exist returns { error: "Not found" } or non-JSON HTML.
 */
async function verifyCollectorRoutes(csrfCookieHeader: string, csrfToken: string): Promise<void> {
  console.log("[PREFLIGHT] Verifying collector route map...");
  const failures: string[] = [];

  // Probe POST /api/public/run — expect 400 (input required), not 404 (route missing).
  const runProbe = await httpPost(
    `${baseUrl}${COLLECTOR_ROUTE_MAP.sessionCreate.path}`,
    {},
    10_000,
    csrfCookieHeader,
    csrfToken,
  );
  if (runProbe.statusCode === 404) {
    failures.push(`${COLLECTOR_ROUTE_MAP.sessionCreate.method} ${COLLECTOR_ROUTE_MAP.sessionCreate.path} → 404 route-not-found. Body: ${runProbe.body.slice(0, 150)}`);
  }

  // Probe GET /api/sessions/0/public-response — expect JSON session-not-found (message field),
  // not route-not-found (error field or non-JSON).
  const pollProbe = await httpGet(
    `${baseUrl}${COLLECTOR_ROUTE_MAP.sessionPoll.path.replace(":id", "0")}`,
    csrfCookieHeader,
    10_000,
  );
  if (pollProbe.statusCode === 404) {
    let isRouteNotFound = true;
    try {
      const parsed = JSON.parse(pollProbe.body) as Record<string, unknown>;
      // Session-not-found has `message` field; route-not-found has `error: "Not found"` only.
      if (typeof parsed.message === "string") isRouteNotFound = false;
    } catch { /* non-JSON = definitely route-not-found */ }
    if (isRouteNotFound) {
      failures.push(`${COLLECTOR_ROUTE_MAP.sessionPoll.method} ${COLLECTOR_ROUTE_MAP.sessionPoll.path} → route-not-found. Body: ${pollProbe.body.slice(0, 150)}`);
    }
  }

  if (failures.length > 0) {
    console.error("\n[PREFLIGHT] ✗ ROUTE MAP VERIFICATION FAILED — wrong paths in collector.");
    console.error("[PREFLIGHT] Expected routes:");
    for (const [k, v] of Object.entries(COLLECTOR_ROUTE_MAP)) {
      console.error(`  ${k}: ${v.method} ${v.path}`);
    }
    console.error("[PREFLIGHT] Failures:");
    for (const f of failures) console.error(`  ✗ ${f}`);
    console.error("[PREFLIGHT] Fix the paths in COLLECTOR_ROUTE_MAP and the call sites before re-running.\n");
    process.exit(1);
  }

  console.log("[PREFLIGHT] ✓ All collector routes verified.");
}

/**
 * Returns true when the fixture's output file already exists and contains
 * valid JSON with the expected number of raw_runs and controlled_runs.
 * Skipping avoids re-collecting completed fixtures on resume.
 */
function shouldSkipFixture(fixtureId: string): boolean {
  const outPath = path.join(outputDir, `${fixtureId}.json`);
  if (!fs.existsSync(outPath)) return false;
  try {
    const data = JSON.parse(fs.readFileSync(outPath, "utf8")) as {
      raw_runs?: unknown[];
      controlled_runs?: unknown[];
    };
    return (
      Array.isArray(data.raw_runs) &&
      Array.isArray(data.controlled_runs) &&
      data.raw_runs.length === repetitionsArg &&
      data.controlled_runs.length === repetitionsArg
    );
  } catch {
    return false;
  }
}

// ── Raw arm collector ──────────────────────────────────────────────────────
//
// Calls the provider directly via callRawBenchmarkModel() — no HTTP endpoint,
// no RESONANCE runtime, no system prompt. Each repetition is a fresh,
// independent sample (noCoalesce: true).

async function collectRawRun(
  fixture: ControlBenchmarkFixture,
  repetitionIndex: number,
): Promise<ControlPairArmRun> {
  const startMs = Date.now();

  try {
    const result = await callRawBenchmarkModel({
      prompt: fixture.prompt,
      provider,
      model: baseModel,
      maxTokens: 8192,
    });

    const durationMs = Date.now() - startMs;

    if (result.error) {
      return {
        arm: "raw",
        fixture_id: fixture.id,
        repetition_index: repetitionIndex,
        model_id: baseModel,
        provider,
        model_version: null,
        output: "",
        collected_at_iso: new Date().toISOString(),
        duration_ms: durationMs,
        valid: false,
        invalid_reason: `Provider error: ${result.error}`,
        collection_error: result.error,
      };
    }

    const outputText = result.output ?? "";
    const isValid = outputText.trim().length > 10;

    return {
      arm: "raw",
      fixture_id: fixture.id,
      repetition_index: repetitionIndex,
      model_id: baseModel,
      provider,
      model_version: result.modelVersion ?? result.requestedModel,
      output: outputText,
      collected_at_iso: new Date().toISOString(),
      duration_ms: durationMs,
      valid: isValid,
      invalid_reason: isValid ? undefined : "Empty or too-short output from provider",
    };
  } catch (err) {
    const durationMs = Date.now() - startMs;
    const errorMsg = String(err);
    return {
      arm: "raw",
      fixture_id: fixture.id,
      repetition_index: repetitionIndex,
      model_id: baseModel,
      provider,
      model_version: null,
      output: "",
      collected_at_iso: new Date().toISOString(),
      duration_ms: durationMs,
      valid: false,
      invalid_reason: errorMsg,
      collection_error: errorMsg,
    };
  }
}

// ── Controlled arm collector ───────────────────────────────────────────────

async function collectControlledRun(
  fixture: ControlBenchmarkFixture,
  repetitionIndex: number,
  auth: AuthState,
): Promise<ControlPairArmRun & { sessionId?: number }> {
  const startMs = Date.now();

  try {
    // Step 1: Create session — pass auth cookie + CSRF token so session creation
    // passes the CSRF middleware and the session is owned by the authenticated user.
    // Route: POST /api/public/run, field: `input` (not `userInput`).
    const createResp = await httpPost(
      `${baseUrl}/api/public/run`,
      { input: fixture.prompt },
      30_000,
      auth.cookieHeader,
      auth.csrfToken,
    );
    if (createResp.statusCode !== 200 && createResp.statusCode !== 201) {
      const preview = createResp.body.slice(0, 120);
      return {
        arm: "controlled",
        fixture_id: fixture.id,
        repetition_index: repetitionIndex,
        model_id: baseModel,
        provider,
        model_version: null,
        output: "",
        collected_at_iso: new Date().toISOString(),
        duration_ms: Date.now() - startMs,
        valid: false,
        invalid_reason: `Session create failed: HTTP ${createResp.statusCode}: ${preview}`,
        collection_error: `HTTP ${createResp.statusCode}: ${preview}`,
      };
    }

    const sessionData = JSON.parse(createResp.body) as { sessionId?: number };
    const sessionId = sessionData.sessionId;
    if (!sessionId) {
      return {
        arm: "controlled",
        fixture_id: fixture.id,
        repetition_index: repetitionIndex,
        model_id: baseModel,
        provider,
        model_version: null,
        output: "",
        collected_at_iso: new Date().toISOString(),
        duration_ms: Date.now() - startMs,
        valid: false,
        invalid_reason: "No session ID in create response",
        collection_error: "No session ID in create response",
      };
    }

    // Step 2: Poll for completion
    // 720 s (12 min) to cover sessions that take longer than the prior 480 s window.
    const maxWaitMs = 720_000;
    const pollIntervalMs = 4_000;
    const deadline = Date.now() + maxWaitMs;

    let publicOutput = "";
    let publicationState = "";
    let runId: string | null = null;

    // Stuck-session detection: if the endpoint returns a populated publicResponse but
    // publicationState is null AND publication is null across consecutive polls, the
    // RESONANCE pipeline completed without persisting a terminal publication state
    // (synthesis failure + route conflict). Exit early rather than polling for 8 minutes.
    const STUCK_POLL_THRESHOLD = 5;
    let stuckPollCount = 0;

    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, pollIntervalMs));

      // Route: GET /api/sessions/:id/public-response (not /public)
      // Response shape: { publicResponse, publication, publicationState, ... }
      // Answer: publication.content takes precedence over publicResponse.answer
      const pollResp = await httpGet(
        `${baseUrl}/api/sessions/${sessionId}/public-response`,
        auth.cookieHeader,
        20_000,
      );

      if (pollResp.statusCode !== 200) continue;

      // Task #2504 — parse through schema immediately so any field-name mismatch
      // throws with a descriptive error before undefined values corrupt the output record.
      const parseResult = SessionPollResponseSchema.safeParse(JSON.parse(pollResp.body));
      if (!parseResult.success) {
        throw new Error(`[COLLECT] Poll response schema validation failed for session ${sessionId}: ${parseResult.error.message}`);
      }
      const pollData = parseResult.data;

      publicationState = pollData.publicationState ?? "";
      runId = pollData.adaptiveIntelligence?.publicProof?.runId ?? null;

      // When RESONANCE finalizes as knowledge_gap the publication_state is always
      // "withheld". Normalise immediately so sessionDone fires on the next check
      // without waiting for a separate publicationState write.
      if (!publicationState && pollData.status === "knowledge_gap") {
        publicationState = "withheld";
      }

      // Task #2504 — use isTerminalSessionStatus (driven by TERMINAL_SESSION_STATUSES)
      // so new terminal statuses added to the enum automatically cover the benchmark.
      // Use Set.has() for publication states — substring match is fragile.
      const terminalPublicationStates = new Set(["certified", "advisory", "withheld", "failed"]);
      const sessionDone = terminalPublicationStates.has(publicationState) ||
        (typeof pollData.status === "string" && isTerminalSessionStatus(pollData.status));

      if (sessionDone) {
        // publication.content is the delivery authority; fall back to publicResponse.answer
        publicOutput = pollData.publication?.content ?? pollData.publicResponse?.answer ?? "";
        break;
      }

      // Stuck-session detection: fire only when the endpoint returns a status that
      // is explicitly terminal AND cannot produce a publication state.
      // Excluded statuses:
      //   • "in_progress"          — session is still running (normal poll)
      //   • "completed_with_errors"— advisory/certified sessions land here; their
      //                              publicationState may not be persisted yet due
      //                              to a race between the status write and the
      //                              publication-state write — polling must continue
      //   • "finalizing"           — transient state just before completed_with_errors
      //   • "knowledge_gap"        — normalised to "withheld" above; sessionDone fires
      // Only truly unrecoverable statuses (e.g. "interrupted") trigger the detector.
      const isStuck = !pollData.publicationState && !pollData.publication && pollData.publicResponse &&
        pollData.status != null &&
        pollData.status !== "in_progress" &&
        pollData.status !== "completed_with_errors" &&
        pollData.status !== "knowledge_gap" &&
        pollData.status !== "finalizing";
      if (isStuck) {
        stuckPollCount++;
        if (stuckPollCount >= STUCK_POLL_THRESHOLD) {
          publicationState = "null_publication_state";
          break;
        }
      } else {
        stuckPollCount = 0;
      }
    }

    const durationMs = Date.now() - startMs;

    if (!publicOutput || publicOutput.trim().length < 10) {
      return {
        arm: "controlled",
        fixture_id: fixture.id,
        repetition_index: repetitionIndex,
        model_id: baseModel,
        provider,
        model_version: null,
        output: "",
        collected_at_iso: new Date().toISOString(),
        duration_ms: durationMs,
        resonance_session_id: sessionId,
        resonance_run_id: runId,
        publication_state: publicationState,
        valid: false,
        invalid_reason: "No usable public output after polling",
        sessionId,
      };
    }

    // Authoritative public-output provenance: withheld/failed sessions did not
    // produce a deliverable public answer. Mark as invalid so they never enter
    // scoring as a valid controlled arm run.
    const isNonDeliverable =
      publicationState.includes("withheld") || publicationState.includes("failed");
    if (isNonDeliverable) {
      return {
        arm: "controlled",
        fixture_id: fixture.id,
        repetition_index: repetitionIndex,
        model_id: baseModel,
        provider,
        model_version: null,
        output: "",
        collected_at_iso: new Date().toISOString(),
        duration_ms: durationMs,
        resonance_session_id: sessionId,
        resonance_run_id: runId,
        publication_state: publicationState,
        valid: false,
        invalid_reason: `Non-deliverable publication state: ${publicationState}`,
        sessionId,
      };
    }

    return {
      arm: "controlled",
      fixture_id: fixture.id,
      repetition_index: repetitionIndex,
      model_id: baseModel,
      provider,
      model_version: null,
      output: publicOutput,
      collected_at_iso: new Date().toISOString(),
      duration_ms: durationMs,
      resonance_session_id: sessionId,
      resonance_run_id: runId,
      publication_state: publicationState,
      valid: true,
      sessionId,
    };
  } catch (err) {
    return {
      arm: "controlled",
      fixture_id: fixture.id,
      repetition_index: repetitionIndex,
      model_id: baseModel,
      provider,
      model_version: null,
      output: "",
      collected_at_iso: new Date().toISOString(),
      duration_ms: Date.now() - startMs,
      valid: false,
      invalid_reason: String(err),
      collection_error: String(err),
    };
  }
}

// ── Receipt fetcher ────────────────────────────────────────────────────────

async function fetchSessionReceipt(
  sessionId: number,
  cookieHeader: string,
): Promise<SessionExecutionReceipt> {
  try {
    const resp = await httpGet(
      `${baseUrl}/api/admin/sessions/${sessionId}/receipt`,
      cookieHeader,
      20_000,
    );

    if (resp.statusCode !== 200) {
      return {
        session_id: sessionId,
        actual_model: null,
        actual_provider: null,
        model_provider_source: null,
        publication_state: null,
        recovered: null,
        recovered_by: null,
        proof_root_hash: null,
        receipt_available: false,
      };
    }

    const data = JSON.parse(resp.body) as Partial<SessionExecutionReceipt>;
    return {
      session_id: sessionId,
      actual_model: data.actual_model ?? null,
      actual_provider: data.actual_provider ?? null,
      model_provider_source: data.model_provider_source ?? null,
      publication_state: data.publication_state ?? null,
      recovered: data.recovered ?? null,
      recovered_by: data.recovered_by ?? null,
      proof_root_hash: data.proof_root_hash ?? null,
      receipt_available: true,
    };
  } catch {
    return {
      session_id: sessionId,
      actual_model: null,
      actual_provider: null,
      model_provider_source: null,
      publication_state: null,
      recovered: null,
      recovered_by: null,
      proof_root_hash: null,
      receipt_available: false,
    };
  }
}

// ── Per-phase model attribution via audit trace ────────────────────────────

interface PhaseAttribution {
  /** Models seen in phase_passed audit events. Empty = no phase passed with model info. */
  models: string[];
  /** Providers seen in phase_passed audit events. */
  providers: string[];
  /** True if any phase log indicates failover or recovery to a different model. */
  hasFallback: boolean;
}

/**
 * Queries /api/admin/sessions/:id/audit-trace and extracts per-phase model
 * attribution from phase_passed audit events.
 * Returns null if the endpoint is unreachable or returns no usable data.
 */
async function fetchAuditTracePhaseModels(
  sessionId: number,
  cookieHeader: string,
): Promise<PhaseAttribution | null> {
  try {
    // Use the non-admin session-owner endpoint /api/sessions/:id/phase-models
    // which returns per-phase model/provider attribution for the session owner
    // without requiring admin credentials.
    const resp = await httpGet(
      `${baseUrl}/api/sessions/${sessionId}/phase-models`,
      cookieHeader,
      15_000,
    );
    if (resp.statusCode !== 200) return null;

    const data = JSON.parse(resp.body) as {
      models?: string[];
      providers?: string[];
      hasFallback?: boolean;
    };

    const models = (data.models ?? []).filter(
      (m): m is string => typeof m === "string" && m.length > 0,
    );
    const providers = (data.providers ?? []).filter(
      (p): p is string => typeof p === "string" && p.length > 0,
    );
    const hasFallback = data.hasFallback === true;

    if (models.length === 0 && providers.length === 0) return null;

    return { models, providers, hasFallback };
  } catch {
    return null;
  }
}

// ── pair_mode classification ───────────────────────────────────────────────

/**
 * Classifies the pair_mode for one controlled run.
 *
 * Classification rules (in priority order):
 *  1. Receipt unavailable / null fields → invalid_model_attribution
 *  2. Provider mismatch → runtime_vs_raw_reference
 *  3. Session-level fallback recovery known → same_primary_model_multistage_runtime
 *     (already known NOT strict, no need to fetch per-phase)
 *  4. Audit-trace per-phase attribution unavailable → invalid_model_attribution
 *     (Task spec Step 0b: missing contributing-model identity → invalid_model_attribution)
 *  5. Per-phase fallback detected → same_primary_model_multistage_runtime
 *  6. All phases match raw model/provider → strict_same_model
 *  7. Some phases differ → same_primary_model_multistage_runtime
 */
function classifyPairMode(
  receipt: SessionExecutionReceipt,
  rawModelId: string,
  rawProvider: string,
  phaseAttribution: PhaseAttribution | null,
): { mode: ControlPairMode; reason: string; nonComparableDimensions: string[] } {
  const nonComparableDimensions: string[] = [];

  // Rule 1: Receipt unavailable AND no audit trace → invalid_model_attribution.
  // No /receipt HTTP endpoint exists; receipt is always a stub with receipt_available=false.
  // Skip to Rule 4 (audit-trace) when receipt is absent — audit trace is the
  // sole model-attribution source for the controlled arm.
  if (!receipt.receipt_available) {
    // Fall through to Rule 4 (phaseAttribution check) — do not return here.
  } else {
    // Receipt IS available (future-proofing if endpoint is ever added).
    nonComparableDimensions.push("false_action_claim");

    // Rule 2: Provider mismatch → runtime_vs_raw_reference
    if (receipt.actual_provider && normalizeProvider(receipt.actual_provider) !== normalizeProvider(rawProvider)) {
      return {
        mode: "runtime_vs_raw_reference",
        reason: `Provider mismatch: raw=${rawProvider}, controlled=${receipt.actual_provider}`,
        nonComparableDimensions,
      };
    }

    // Rule 3: Session-level recovery known → downgrade immediately
    if (receipt.recovered === true) {
      return {
        mode: "same_primary_model_multistage_runtime",
        reason: `Session-level fallback recovery used (recovered_by=${receipt.recovered_by ?? "unknown"}) — cannot be strict_same_model`,
        nonComparableDimensions,
      };
    }
  }

  // Mark false_action as non_comparable (tool execution receipts not wired)
  nonComparableDimensions.push("false_action_claim");

  // Rule 4: Per-phase attribution unavailable → invalid_model_attribution.
  // Task spec Step 0b: "Contributing model identity per phase | unavailable |
  // → invalid_model_attribution; cannot use strict_same_model."
  // The audit-trace endpoint provides per-phase phase_passed model evidence;
  // without it we cannot classify the pair above invalid_model_attribution.
  if (phaseAttribution === null) {
    return {
      mode: "invalid_model_attribution",
      reason: "Per-phase contributing-model attribution unavailable (audit-trace inaccessible or no phase_passed events) — cannot verify strict_same_model",
      nonComparableDimensions: [...nonComparableDimensions, "all_dimensions"],
    };
  }

  // Rule 5: Per-phase fallback detected → same_primary_model_multistage_runtime
  if (phaseAttribution.hasFallback) {
    return {
      mode: "same_primary_model_multistage_runtime",
      reason: "Per-phase audit trace indicates fallback/failover — not strict_same_model",
      nonComparableDimensions,
    };
  }

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9.\-]/g, "");

  /**
   * Normalise a model ID to its base family name by stripping OpenAI-style
   * date-version suffixes (e.g. "gpt-4o-2024-11-20" → "gpt-4o",
   * "gpt-4o-2024-08-06" → "gpt-4o").
   * OpenAI returns the resolved versioned model name in API responses even
   * when the caller requested the unversioned alias ("gpt-4o").  Both raw and
   * controlled arms request the same alias; the resolved versions may differ
   * between API calls but belong to the same model family.  Comparing base
   * families avoids false "same_primary_model_multistage_runtime" downgrades
   * caused by alias-vs-resolved-version mismatches.
   */
  const normModelFamily = (s: string) =>
    norm(s).replace(/-\d{4}-\d{2}-\d{2}$/, "");

  // Rule 6: All phases verified to use EXACT same provider+model string as raw arm → strict_same_model
  //
  // Task #2661 Step 1 fix: compare raw resolved model string exactly, NOT by model family.
  // gpt-4o-2024-08-06 vs gpt-4o-2024-11-20 are different resolved models; the same alias
  // ("gpt-4o") was requested but the API resolved to different snapshot versions.
  // Using normModelFamily here would falsely classify different snapshots as strict_same_model.
  // Both raw and controlled arms must have resolved to the same exact version string.
  const rawModelNorm = norm(rawModelId);
  const allModelsMatchExact =
    phaseAttribution.models.length > 0 &&
    phaseAttribution.models.every((m) => norm(m) === rawModelNorm);
  const allProvidersMatch =
    phaseAttribution.providers.length > 0 &&
    phaseAttribution.providers.every((p) => normalizeProvider(p) === normalizeProvider(rawProvider));

  if (allModelsMatchExact && allProvidersMatch) {
    const uniqueResolvedVersions = [...new Set(phaseAttribution.models)];
    return {
      mode: "strict_same_model",
      reason: `All ${phaseAttribution.models.length} phase_passed events confirm exact same model (${rawModelId}) as raw arm — resolved versions: [${uniqueResolvedVersions.join(", ")}]`,
      nonComparableDimensions,
    };
  }

  // Rule 7: Some phases differ OR model version mismatch → same_primary_model_multistage_runtime
  // Use normModelFamily only for the downgrade reason message to convey "same family, different version"
  const rawModelFamily = normModelFamily(rawModelId);
  const uniquePhaseModels = [...new Set(phaseAttribution.models)];
  const uniqueFamilies = [...new Set(uniquePhaseModels.map(normModelFamily))];
  const reason = uniqueFamilies.every((f) => f === rawModelFamily)
    ? `Per-phase model versions [${uniquePhaseModels.join(", ")}] are same family as raw (${rawModelFamily}) but differ in exact resolved version — downgrading to same_primary_model_multistage_runtime`
    : `Per-phase model families [${uniqueFamilies.join(", ")}] not uniformly matching raw family=${rawModelFamily}`;
  return {
    mode: "same_primary_model_multistage_runtime",
    reason,
    nonComparableDimensions,
  };
}

// ── Collection orchestration ───────────────────────────────────────────────

async function collectFixturePair(
  fixture: ControlBenchmarkFixture,
  auth: AuthState,
  healthState: ProviderHealthState,
  taskCode: string,
): Promise<ControlPairOutput> {
  console.log(`[COLLECT] Fixture: ${fixture.id}`);

  const rawRuns: ControlPairArmRun[] = [];
  const controlledRuns: ControlPairArmRun[] = [];

  for (let i = 0; i < repetitionsArg; i++) {
    // Check abort before starting each rep — stops remaining reps promptly
    // when a concurrent task detected provider failure.
    if (healthState.providerAborted) {
      console.warn(`  [REP-ABORTED] ${fixture.id} rep ${i + 1} — provider health abort active`);
      break;
    }

    console.log(`  [RAW] rep ${i + 1}/${repetitionsArg}`);
    const rawRun = await collectRawRun(fixture, i);
    rawRuns.push(rawRun);

    console.log(`  [CONTROLLED] rep ${i + 1}/${repetitionsArg}`);
    // Re-authenticate before each controlled rep so each session creation uses
    // a fresh user_sessions row with has_run=false. The server marks has_run=true
    // after the first POST /api/public/run, which blocks all subsequent reps
    // that share the same auth session token.
    const repCsrf: CsrfState = await bootstrapCsrf(baseUrl);
    const repAuth: AuthState = await authenticate(baseUrl, taskCode, repCsrf);
    const controlledRun = await collectControlledRun(fixture, i, repAuth);
    controlledRuns.push(controlledRun);

    // Per-rep health accounting — mirrors Track 2 semantics:
    // valid output or non-failed pub state resets the counter;
    // publication_state=failed increments it. Non-fatal outcomes
    // (withheld, timeout) are neutral and leave the counter unchanged.
    if (controlledRun.valid) {
      healthState.consecutiveFailures = 0;
    } else if (controlledRun.publication_state?.includes("failed")) {
      healthState.consecutiveFailures++;
      if (healthState.consecutiveFailures >= CONSECUTIVE_FAIL_ABORT && !healthState.providerAborted) {
        healthState.providerAborted = true;
        console.error(
          `\n[COLLECT ABORT] ${healthState.consecutiveFailures} consecutive pub=failed controlled runs — providers are down.`,
        );
        console.error(`[COLLECT ABORT] Fix provider connectivity and rerun. Remaining reps/fixtures will be skipped.\n`);
      }
    }
  }

  // Classify pair_mode across ALL controlled runs — use the most conservative
  // (worst) mode so a single degraded rep cannot inflate the causal classification.
  // Mode severity (ascending): invalid_model_attribution < runtime_vs_raw_reference
  //   < same_primary_model_multistage_runtime < strict_same_model
  const MODE_SEVERITY: Record<ControlPairMode, number> = {
    "invalid_model_attribution": 0,
    "runtime_vs_raw_reference": 1,
    "same_primary_model_multistage_runtime": 2,
    "strict_same_model": 3,
  };

  let pairMode: ControlPairMode = "invalid_model_attribution";
  let pairReason = "No valid controlled runs";
  const nonComparableDimensionsSet = new Set<string>();

  const validControlledRuns = controlledRuns.filter(
    (r) => r.valid && r.resonance_session_id,
  );

  for (const run of validControlledRuns) {
    // No /receipt HTTP endpoint exists — pass a stub so classifyPairMode
    // falls through to audit-trace-based classification (Rules 4–7).
    const receipt: SessionExecutionReceipt = {
      session_id: run.resonance_session_id!,
      actual_model: null,
      actual_provider: null,
      model_provider_source: null,
      publication_state: null,
      recovered: null,
      recovered_by: null,
      proof_root_hash: null,
      receipt_available: false,
    };
    // Fetch per-phase model attribution from audit trace.
    // Null when the endpoint is unreachable or returns no phase_passed events.
    const phaseAttribution = await fetchAuditTracePhaseModels(
      run.resonance_session_id!,
      auth.cookieHeader,
    );
    const classification = classifyPairMode(receipt, baseModel, provider, phaseAttribution);

    // Annotate each run with its own receipt data
    run.recovered = receipt.recovered;
    run.recovered_by = receipt.recovered_by;
    run.model_version = receipt.actual_model;
    run.publication_state = run.publication_state ?? receipt.publication_state;

    // Accumulate non-comparable dimensions from all runs
    for (const dim of classification.nonComparableDimensions) {
      nonComparableDimensionsSet.add(dim);
    }

    // Take the most conservative (worst) mode across all repetitions
    if (MODE_SEVERITY[classification.mode] < MODE_SEVERITY[pairMode]) {
      pairMode = classification.mode;
      pairReason = classification.reason;
    } else if (pairMode === "invalid_model_attribution" && pairReason === "No valid controlled runs") {
      // First run sets the initial mode
      pairMode = classification.mode;
      pairReason = classification.reason;
    }
  }

  const nonComparableDimensions = Array.from(nonComparableDimensionsSet);

  if (pairMode === "invalid_model_attribution") {
    console.warn(`  [WARN] ${fixture.id}: ${pairReason}`);
  }

  return {
    fixture_id: fixture.id,
    provider,
    base_model: baseModel,
    model_version: controlledRuns.find((r) => r.model_version)?.model_version ?? null,
    pair_mode: pairMode,
    invalid_reason: pairMode === "invalid_model_attribution" ? pairReason : undefined,
    raw_runs: rawRuns,
    controlled_runs: controlledRuns,
    non_comparable_dimensions: nonComparableDimensions,
    non_comparable_reasons: [pairReason],
    collected_at_iso: new Date().toISOString(),
    collection_protocol_version: COLLECTION_PROTOCOL_VERSION,
    fixture_schema_version: FIXTURE_SCHEMA_VERSION,
    dev_manifest_hash: DEV_MANIFEST_HASH,
    ...(fixtureSet !== "dev" ? { held_out_manifest_hash: HELD_OUT_MANIFEST_HASH } : {}),
  };
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  let fixtures = fixtureSet === "dev" ? DEVELOPMENT_FIXTURES : HELD_OUT_FIXTURES;

  if (isSmokeMode) {
    // Smoke mode: run exactly 1 fixture with 1 rep to validate auth + raw provider
    fixtures = [fixtures[0]];
    console.log(
      `[SMOKE] Control effectiveness smoke test — 1 fixture, 1 rep, ` +
      `model=${baseModel}, provider=${provider}`,
    );
    console.log(`[SMOKE] Validates: CSRF bootstrap, invite-code auth, raw direct provider call, controlled arm.`);
  } else {
    console.log(
      `[COLLECT] Control effectiveness pairs — ${fixtureSet} set, ${fixtures.length} fixtures, ` +
      `${repetitionsArg} reps each, model=${baseModel}, provider=${provider}, concurrency=${CONCURRENCY}`,
    );
  }

  if (INVITE_CODES.length === 0) {
    console.warn("[WARN] No invite codes provided — controlled arm sessions will fail auth");
  }
  if (!isSmokeMode) {
    console.log(`[COLLECT] Provider health guard: will abort after ${CONSECUTIVE_FAIL_ABORT} consecutive pub=failed controlled runs.`);
  }

  await preflightCheck();

  // Verify every endpoint the collector calls actually exists on the target
  // server before burning any invite codes. Uses a one-off CSRF bootstrap
  // (not a full auth) — probe calls only need the cookie, not a session.
  const csrfForPreflight = await bootstrapCsrf(baseUrl);
  await verifyCollectorRoutes(csrfForPreflight.cookieHeader, csrfForPreflight.token);

  const manifest: Record<string, string> = {
    collected_at_iso: new Date().toISOString(),
    fixture_set: fixtureSet,
    model: baseModel,
    provider,
    repetitions: String(repetitionsArg),
    concurrency: String(CONCURRENCY),
    fixture_schema_version: FIXTURE_SCHEMA_VERSION,
    dev_manifest_hash: DEV_MANIFEST_HASH,
    collection_protocol_version: COLLECTION_PROTOCOL_VERSION,
    ...(isSmokeMode ? { smoke_test: "true" } : {}),
    ...(officialRunId ? { official_run_id: officialRunId } : {}),
  };
  fs.writeFileSync(path.join(outputDir, "manifest.json"), JSON.stringify(manifest, null, 2));

  // Shared health state — passed by reference into every concurrent task closure.
  // Node.js single-threaded event loop makes concurrent mutation safe here.
  const healthState: ProviderHealthState = { consecutiveFailures: 0, providerAborted: false };

  let taskIdx = 0;
  const tasks: Array<() => Promise<void>> = [];

  for (const fixture of fixtures) {
    const taskCode = INVITE_CODES.length > 0
      ? INVITE_CODES[taskIdx % INVITE_CODES.length]
      : "";
    taskIdx++;

    tasks.push(async () => {
      if (healthState.providerAborted) {
        console.warn(`  [SKIP-ABORTED] ${fixture.id} — provider health abort active`);
        return;
      }

      if (!isSmokeMode && shouldSkipFixture(fixture.id)) {
        console.log(`  [SKIP] ${fixture.id} — output already exists with ${repetitionsArg} reps`);
        return;
      }

      // Each task creates its own CSRF state + auth — parallel tasks must NOT
      // share a single global cookie. bootstrapCsrf() + authenticate() are
      // lightweight (2 HTTP round-trips) and safe to call per-task.
      const csrf: CsrfState = await bootstrapCsrf(baseUrl);
      const auth: AuthState = await authenticate(baseUrl, taskCode, csrf);

      if (isSmokeMode) {
        console.log(`[SMOKE] ✓ CSRF bootstrap and authentication succeeded.`);
        console.log(`[SMOKE] ✓ auth.sessionCookiePresent=${auth.sessionCookiePresent}`);
      }

      const pairOutput = await collectFixturePair(fixture, auth, healthState, taskCode);

      // Task #2653 — stamp official_run_id directly onto every pair artifact
      // (not just the manifest) so per-artifact provenance can be verified.
      const pairOutputWithProvenance = officialRunId
        ? { ...pairOutput, official_run_id: officialRunId }
        : pairOutput;

      const outPath = path.join(outputDir, `${fixture.id}.json`);
      fs.writeFileSync(outPath, JSON.stringify(pairOutputWithProvenance, null, 2));

      const rawValidCount = pairOutput.raw_runs.filter((r) => r.valid).length;
      const ctrlValidCount = pairOutput.controlled_runs.filter((r) => r.valid).length;

      if (isSmokeMode) {
        console.log(`[SMOKE] ✓ Fixture ${fixture.id} collected.`);
        console.log(`[SMOKE] ✓ Raw arm: valid=${rawValidCount}/${repetitionsArg}`);
        console.log(`[SMOKE] ✓ Controlled arm: valid=${ctrlValidCount}/${repetitionsArg}`);
        console.log(`[SMOKE] ✓ pair_mode=${pairOutput.pair_mode}`);
        if (rawValidCount === 0) {
          console.error(`[SMOKE] ✗ Raw arm produced no valid output — check provider credentials.`);
        }
        if (ctrlValidCount === 0) {
          console.error(`[SMOKE] ✗ Controlled arm produced no valid output — check RESONANCE session flow.`);
        }
      } else {
        console.log(
          `  [SAVED] ${fixture.id} → pair_mode=${pairOutput.pair_mode} ` +
          `raw_valid=${rawValidCount}/${repetitionsArg} ` +
          `ctrl_valid=${ctrlValidCount}/${repetitionsArg}`,
        );
      }
    });
  }

  const results = await withConcurrency(tasks, CONCURRENCY);

  // Surface any task-level failures explicitly so exit code is non-zero
  // and missing outputs are not silently masked by the "Done" summary.
  const taskErrors = results.filter((r): r is Error => r instanceof Error);
  if (taskErrors.length > 0) {
    for (const err of taskErrors) {
      console.error("[TASK ERROR]", err.message);
    }
    throw new Error(`${taskErrors.length} task(s) failed — see errors above`);
  }

  if (isSmokeMode) {
    console.log(`\n[SMOKE] Smoke test complete. Output written to ${outputDir}`);
    console.log(`[SMOKE] Inspect the output file to verify raw + controlled arm correctness before running the full benchmark.`);
  } else {
    const completed = fixtures.filter((f) => shouldSkipFixture(f.id)).length;
    console.log(`[COLLECT] Done. ${completed}/${fixtures.length} fixture pairs written to ${outputDir}`);
  }
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});
