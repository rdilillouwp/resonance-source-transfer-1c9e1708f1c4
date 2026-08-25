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
import { createHash } from "crypto";
import { execFileSync, execSync } from "child_process";
import { callRawBenchmarkModel } from "../../../server/lib/benchmark/counterfactual-runner";
import { computeValidationBypassToken, utcDay } from "../../../server/lib/validation-bypass";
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
import {
  classifyPairMode,
  normalizeProvider,
  type PhaseAttribution,
} from "./classify-pair-mode";
import { SessionPollResponseSchema } from "../../../shared/session-poll-schema";
import type { SessionLivenessSnapshot } from "../../../shared/session-liveness";
import {
  createRawRateState,
  createRunTimeState,
  withRawCallBackpressure,
  recordFixtureCompletion,
  evaluatePilotGate,
  assertCanaryReadyForFullCollection,
  parseCanaryDiagnosticsClassifierFields,
  OFFICIAL_CANARY_FIXTURE_IDS,
  type RawRateState,
  type RunTimeState,
  type PilotWaveRun,
  type CanarySessionData,
} from "./benchmark-guards";
import { isCannedNoUsableAnswerEnvelope } from "../../../shared/source-precedence";
import { atomicWriteJson } from "./benchmark-utils";
import { assessBenchmarkPublicationAuthority } from "./publication-authority";
import { classifyCollectorPollHttpResponse } from "./collector-poll-http";
import { resolveCollectorConcurrency } from "./collector-concurrency";
import { isCollectorRouteMissing } from "./collector-route-probe";
import {
  assessCleanupSummary,
  assessReleaseEvidenceWitness,
  stopOwnedBenchmarkSession,
  type CleanupAttempt,
  type ReleaseEvidenceWitness,
} from "./official-live-evidence";

const COLLECTION_PROTOCOL_VERSION = "1.0.0";

/**
 * Module-level bypass token — set once in main() via detectBypassToken()
 * before any HTTP calls are made. Injected as x-validation-bypass header on
 * all /api/public/run and /api/public/invite/redeem requests so the IP-based
 * rate limiter does not ban the benchmark runner's egress IP.
 */
let _bypassToken: string | undefined;

/**
 * Adaptive backpressure state for raw model calls.
 * Shared across all concurrent fixture slots — tracks consecutive 429s from
 * the local provider key and inserts a 30 s back-off when the threshold is hit.
 * Re-created fresh in main() so smoke-test + full-run share no state.
 */
let _rawGuardState: RawRateState = createRawRateState();

/** Detects outbound IP and mints a per-day HMAC validation-bypass token. */
async function detectBypassToken(): Promise<string | undefined> {
  const secret = process.env.VALIDATION_BYPASS_SECRET;
  if (!secret || baseUrl.includes("localhost") || baseUrl.includes("127.0.0.1")) {
    return undefined;
  }
  try {
    const ip = await new Promise<string>((resolve, reject) => {
      https.get("https://api.ipify.org", (res) => {
        let data = "";
        res.on("data", (c: Buffer) => (data += String(c)));
        res.on("end", () => resolve(data.trim()));
        res.on("error", reject);
      }).on("error", reject);
    });
    const token = computeValidationBypassToken(secret, ip, utcDay());
    console.log(`[BYPASS] Minted validation-bypass token for ip=${ip} day=${utcDay()} prefix=${token.slice(0, 8)}`);
    return token;
  } catch (err) {
    console.warn(`[BYPASS] Failed to detect outbound IP — bypass token unavailable: ${String(err)}`);
    return undefined;
  }
}

// normalizeProvider and classifyPairMode are now imported from ./classify-pair-mode
// (side-effect-free module, safe to import in tests without process.exit() side effects)
const REPETITIONS = 3;

// ── Argument parsing ───────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}
const EXPECTED_DEPLOYED_COMMIT = getArg("--expected-deployed-commit");
const EXPECTED_GIT_HEAD =
  getArg("--expected-git-head") ??
  process.env.RESONANCE_EXPECTED_HEAD?.trim() ??
  null;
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
const _inviteCodesRaw =
  getArg("--invite-codes") ??
  getArg("--invite-code") ??
  process.env.BENCHMARK_INVITE_CODES ??
  "";
const INVITE_CODES: string[] = _inviteCodesRaw.split(",").map((s) => s.trim()).filter(Boolean);
const isSmokeMode = args.includes("--smoke");
// Pilot-only mode: run exactly the first 3 fixtures (pilot wave) and exit
// after the pilot gate passes without running the remaining dev fixtures.
// Used for no-spend smoke validation against production before the full run.
const isPilotOnly = args.includes("--pilot-only");
// Fresh-output mode is mandatory for current-HEAD readiness pilots.  Resume
// behavior remains available for ordinary long-running collections, but a
// readiness gate must never reuse artifacts from a prior commit/run.
const requireFreshOutput = args.includes("--require-fresh-output");
// Canary-only mode: run exactly the 9 OFFICIAL_CANARY_FIXTURE_IDS (one rep each),
// collect per-session data, and call assertCanaryReadyForFullCollection.
// Exit 0 when the canary gate passes; exit 1 on any gate failure.
// Used as the hard gate (Step 10-11 in the 21-step launch order) that must
// complete before full collection is permitted.
const isCanaryOnly = args.includes("--canary-only");
// In smoke mode, force repetitions to 1 regardless of --repetitions flag.
const repetitionsArg = isSmokeMode
  ? 1
  : parseInt(getArg("--repetitions") ?? String(REPETITIONS), 10);
const baseUrl = getArg("--base-url") ?? "http://localhost:5000";
// Task #2659 / #2908 — Default concurrency is 1. A multi-code pool may
// provide one worker per code when no override is supplied, but an explicit
// --concurrency value is authoritative. Readiness pilots pass --concurrency 1
// specifically to prevent three invite codes from accidentally creating three
// simultaneous provider-heavy sessions.
const CONCURRENCY = (() => {
  try {
    return resolveCollectorConcurrency(getArg("--concurrency"), INVITE_CODES.length);
  } catch (error) {
    console.error(`[ERROR] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
})();
const CONSECUTIVE_FAIL_ABORT = 6;

/** Shared mutable health state passed by reference to concurrent task closures. */
interface ProviderHealthState {
  consecutiveFailures: number;
  providerAborted: boolean;
}

interface CollectorTimingState {
  queueWaitMs: number;
  pollWaitMs: number;
  pollRequestMs: number;
  pollCycles: number;
  collectionActiveMs: number;
}

function createCollectorTimingState(): CollectorTimingState {
  return {
    queueWaitMs: 0,
    pollWaitMs: 0,
    pollRequestMs: 0,
    pollCycles: 0,
    collectionActiveMs: 0,
  };
}

function collectorTimingManifest(timing: CollectorTimingState, runStartedAtMs: number): Record<string, number> {
  return {
    queue_wait_ms: timing.queueWaitMs,
    poll_wait_ms: timing.pollWaitMs,
    poll_request_ms: timing.pollRequestMs,
    poll_total_ms: timing.pollWaitMs + timing.pollRequestMs,
    poll_cycles: timing.pollCycles,
    collection_active_ms: timing.collectionActiveMs,
    collection_wall_ms: Date.now() - runStartedAtMs,
  };
}

function createInviteCodeLeasePool(inviteCodes: readonly string[]): {
  acquire: () => Promise<string>;
  release: (code: string) => void;
} {
  const leasedCodes = new Set<string>();

  return {
    acquire: async (): Promise<string> => {
      if (inviteCodes.length === 0) return "";
      while (true) {
        const freeCode = inviteCodes.find((code) => !leasedCodes.has(code));
        if (freeCode !== undefined) {
          leasedCodes.add(freeCode);
          return freeCode;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 2_000));
      }
    },
    release: (code: string): void => {
      if (code) leasedCodes.delete(code);
    },
  };
}

interface CollectionGitProvenance {
  git_head: string;
  git_tree: string;
  git_branch: string;
  git_dirty: boolean;
  source_fingerprint: string;
}

function readGitProvenance(): CollectionGitProvenance {
  try {
    const git_head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const git_tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
    const git_branch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" }).trim();
    const porcelain = execFileSync("git", ["status", "--porcelain=v1", "-z"], { encoding: null }) as Buffer;
    const git_dirty = porcelain.length > 0;

    // A clean source fingerprint is the committed tree.  For a dirty diagnostic
    // run, bind the manifest to the exact patch plus untracked source bytes so a
    // future operator cannot accidentally attribute the artifacts to bare HEAD.
    const fingerprint = createHash("sha256");
    fingerprint.update(`head\0${git_head}\0tree\0${git_tree}\0`);
    if (git_dirty) {
      const workingDiff = execFileSync("git", ["diff", "--binary", "HEAD"], {
        encoding: null,
        maxBuffer: 64 * 1024 * 1024,
      }) as Buffer;
      const stagedDiff = execFileSync("git", ["diff", "--binary", "--cached"], {
        encoding: null,
        maxBuffer: 64 * 1024 * 1024,
      }) as Buffer;
      fingerprint.update(workingDiff);
      fingerprint.update(stagedDiff);
      const untracked = (execFileSync("git", ["ls-files", "--others", "--exclude-standard", "-z"], {
        encoding: null,
        maxBuffer: 16 * 1024 * 1024,
      }) as Buffer).toString("utf8").split("\0").filter(Boolean).sort();
      for (const relative of untracked) {
        const absolute = path.resolve(relative);
        if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) continue;
        fingerprint.update(`untracked\0${relative}\0`);
        fingerprint.update(fs.readFileSync(absolute));
      }
    }

    return {
      git_head,
      git_tree,
      git_branch,
      git_dirty,
      source_fingerprint: fingerprint.digest("hex"),
    };
  } catch (err) {
    throw new Error(`Unable to determine git provenance: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function prepareOutputDirectory(): void {
  if (fs.existsSync(outputDir)) {
    const existing = fs.readdirSync(outputDir);
    if (requireFreshOutput && existing.length > 0) {
      console.error(
        `\n[ABORT] --require-fresh-output was supplied, but output directory is not empty:\n` +
        `  ${outputDir}\n` +
        `Existing entries: ${existing.slice(0, 20).join(", ")}${existing.length > 20 ? "…" : ""}\n` +
        `Use a unique current-HEAD output directory. Stale artifact reuse is forbidden for readiness pilots.\n`,
      );
      process.exit(1);
    }
  } else {
    fs.mkdirSync(outputDir, { recursive: true });
  }
}

prepareOutputDirectory();

/**
 * Verify that every OFFICIAL_CANARY_FIXTURE_ID is present in DEVELOPMENT_FIXTURES.
 * Called at the start of main() before any HTTP calls are made.
 * Throws with prefix "[CANARY CONFIG INVALID]" on failure.
 */
function assertCanaryFixtureConfig(): void {
  const devIds = new Set(DEVELOPMENT_FIXTURES.map((f) => f.id));
  const missing = OFFICIAL_CANARY_FIXTURE_IDS.filter((id) => !devIds.has(id));
  if (missing.length > 0) {
    console.error(
      `\n[CANARY CONFIG INVALID] The following canary fixture IDs are absent from DEVELOPMENT_FIXTURES:\n` +
        missing.map((id) => `  - ${id}`).join("\n") +
        `\n\nFix: ensure these IDs exist in scripts/benchmarks/competitive/control-fixtures.ts.\n`,
    );
    process.exit(1);
  }
  if (OFFICIAL_CANARY_FIXTURE_IDS.length !== 9) {
    console.error(
      `\n[CANARY CONFIG INVALID] OFFICIAL_CANARY_FIXTURE_IDS must contain exactly 9 IDs ` +
        `(one per active benchmark family), but has ${OFFICIAL_CANARY_FIXTURE_IDS.length}.\n`,
    );
    process.exit(1);
  }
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
    // Inject bypass token on all requests when running against production so
    // the IP-based rate limiter does not ban the benchmark runner's egress IP.
    if (_bypassToken) {
      headers["x-validation-bypass"] = _bypassToken;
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

function cookieValue(headers: Record<string, string | string[] | undefined>, name: string): string | null {
  const values = headers["set-cookie"];
  const cookies = Array.isArray(values) ? values : typeof values === "string" ? [values] : [];
  return cookies.find((cookie) => cookie.startsWith(`${name}=`))?.split(";")[0] ?? null;
}

async function authenticateOfficialEvidenceAdmin(): Promise<string> {
  const email = process.env.RESONANCE_ADMIN_EMAIL?.trim();
  const password = process.env.RESONANCE_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error("Official live evidence requires RESONANCE_ADMIN_EMAIL and RESONANCE_ADMIN_PASSWORD for audit-trace proof");
  }
  const csrf = await bootstrapCsrf(baseUrl);
  const login = await httpPost(
    `${baseUrl}/api/auth/login`,
    { email, password, ...(process.env.RESONANCE_ADMIN_TOTP_CODE ? { totpCode: process.env.RESONANCE_ADMIN_TOTP_CODE } : {}) },
    20_000,
    csrf.cookieHeader,
    csrf.token,
  );
  if (login.statusCode !== 200) throw new Error(`Official live evidence admin login failed: HTTP ${login.statusCode}`);
  const body = JSON.parse(login.body) as Record<string, unknown>;
  if (body.role !== "admin" || body.requires2FA === true) throw new Error("Official live evidence admin account is not a usable admin session");
  const auth = cookieValue(login.headers, "resonance_auth");
  if (!auth) throw new Error("Official live evidence admin login returned no resonance_auth cookie");
  return `${csrf.cookieHeader}; ${auth}`;
}

function auditPhaseCounts(auditTrace: Record<string, unknown>): { phases: number; timing: number; attributed: number } {
  const logs = Array.isArray(auditTrace.persistedAuditLogs) ? auditTrace.persistedAuditLogs : [];
  const phases = logs.filter((entry) => {
    const row = entry as Record<string, unknown>;
    return row?.action === "phase_passed";
  }) as Array<Record<string, unknown>>;
  let timing = 0;
  let attributed = 0;
  for (const phase of phases) {
    const details = phase.details as Record<string, unknown> | undefined;
    const timingRecord = (details?.phaseTimings ?? details?.phase_timings) as Record<string, unknown> | undefined;
    if (timingRecord && ["llm_duration_ms", "validation_duration_ms", "queue_wait_ms", "retry_backoff_ms", "total_phase_duration_ms"]
      .every((key) => typeof timingRecord[key] === "number")) timing += 1;
    if (typeof details?.actualModel === "string" && typeof details?.provider === "string") attributed += 1;
  }
  return { phases: phases.length, timing, attributed };
}

async function collectOfficialWitnessEvidence(
  fixture: ControlBenchmarkFixture,
  pair: ControlPairOutput,
  ownerCookie: string,
  adminCookie: string,
): Promise<ReleaseEvidenceWitness> {
  const controlled = pair.controlled_runs[0];
  const sessionId = controlled?.resonance_session_id;
  if (!controlled || !Number.isInteger(sessionId) || !sessionId || !controlled.output_provenance) {
    throw new Error(`Release witness ${fixture.id} is missing controlled publication provenance`);
  }
  const [publicResponse, provenanceResponse, phaseModelsResponse, auditResponse] = await Promise.all([
    httpGet(`${baseUrl}/api/sessions/${sessionId}/public-response`, ownerCookie, 20_000),
    httpGet(`${baseUrl}/api/sessions/${sessionId}/output-provenance`, ownerCookie, 20_000),
    httpGet(`${baseUrl}/api/sessions/${sessionId}/phase-models`, ownerCookie, 20_000),
    httpGet(`${baseUrl}/api/admin/sessions/${sessionId}/audit-trace`, adminCookie, 20_000),
  ]);
  if ([publicResponse, provenanceResponse, phaseModelsResponse, auditResponse].some((response) => response.statusCode !== 200)) {
    throw new Error(`Release witness ${fixture.id} required evidence endpoint failed: public=${publicResponse.statusCode} provenance=${provenanceResponse.statusCode} phase_models=${phaseModelsResponse.statusCode} audit=${auditResponse.statusCode}`);
  }
  const publicData = SessionPollResponseSchema.parse(JSON.parse(publicResponse.body));
  const provenance = JSON.parse(provenanceResponse.body) as Record<string, unknown>;
  const ledger = provenance.output_finalization_ledger as Record<string, unknown> | null;
  const audit = JSON.parse(auditResponse.body) as Record<string, unknown>;
  const counts = auditPhaseCounts(audit);
  const answer = controlled.output;
  const publicAnswerHash = createHash("sha256").update(answer, "utf8").digest("hex");
  const publicationState = publicData.publicationState;
  if (publicationState !== "certified" && publicationState !== "advisory") {
    throw new Error(`Release witness ${fixture.id} ended non-deliverably: ${String(publicationState)}`);
  }
  const publicationId = publicData.publication?.publicationId == null ? null : String(publicData.publication.publicationId);
  if (!ledger || !publicationId) throw new Error(`Release witness ${fixture.id} has no sealed publication ledger`);
  return {
    fixture_id: fixture.id,
    session_id: sessionId,
    endpoint_state: "published",
    terminal_status: publicData.status ?? "unknown",
    publication_state: publicationState,
    public_answer_sha256: publicAnswerHash,
    public_answer_length: answer.length,
    frozen_publication_sha256: String(ledger.final_public_body_sha256 ?? ""),
    frozen_publication_length: Number(ledger.final_public_body_len),
    publication_id: publicationId,
    finalization_ledger: {
      publication_id: String(ledger.publication_id ?? ""),
      final_public_body_sha256: String(ledger.final_public_body_sha256 ?? ""),
      final_public_body_len: Number(ledger.final_public_body_len),
      publication_state: ledger.publication_state === "certified" ? "certified" : "advisory",
    },
    observability: {
      audit_trace: true,
      output_provenance: true,
      phase_models: true,
      phase_timing: counts.timing === counts.phases && counts.phases > 0,
      model_attribution: counts.attributed === counts.phases && counts.phases > 0,
    },
    phase_executor_passed_count: counts.phases,
    attributed_phase_record_count: counts.attributed,
    timing_record_count: counts.timing,
    observed_at: new Date().toISOString(),
  };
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

/**
 * Abort if tracked source files have uncommitted changes before collection.
 * Filters out benchmarks/competitive/runs/ churn (historical run manifests)
 * so only genuine harness source changes block the run.
 */
function assertBenchmarkSourceClean(): void {
  let statusOutput: string;
  try {
    statusOutput = execSync("git status --porcelain --untracked-files=no", { encoding: "utf8" }).trim();
  } catch {
    // git unavailable — skip check
    return;
  }
  if (!statusOutput) return;

  const dirtyLines = statusOutput
    .split("\n")
    .filter(Boolean)
    .filter((line) => !line.includes("benchmarks/competitive/runs/"));

  if (dirtyLines.length > 0) {
    console.error("\n[ABORT] Benchmark source has uncommitted changes. Collection blocked to ensure provenance integrity.");
    console.error("[ABORT] Dirty files:");
    for (const line of dirtyLines) {
      console.error(`  ${line}`);
    }
    console.error("[ABORT] Commit or stash the changes above, then re-run collection.\n");
    process.exit(1);
  }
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
          if (EXPECTED_DEPLOYED_COMMIT) {
            let health: Record<string, unknown> | null = null;
            try { health = JSON.parse(resp.body) as Record<string, unknown>; } catch { /* fail below */ }
            if (health?.deployedCommit !== EXPECTED_DEPLOYED_COMMIT) {
              throw new Error(
                `Target deployed commit mismatch: expected=${EXPECTED_DEPLOYED_COMMIT} actual=${String(health?.deployedCommit ?? "missing")}`,
              );
            }
          }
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
  health:             { method: "GET",  path: "/api/health", required: true },
  inviteRedeem:       { method: "POST", path: "/api/public/invite/redeem", required: true },
  sessionCreate:      { method: "POST", path: "/api/public/run", required: true },
  sessionPoll:        { method: "GET",  path: "/api/sessions/:id/public-response", required: true },
  outputProvenance:   { method: "GET",  path: "/api/sessions/:id/output-provenance", required: true },
  phaseModels:        { method: "GET",  path: "/api/sessions/:id/phase-models", required: true },
  canaryDiagnostics:  { method: "GET",  path: "/api/sessions/:id/canary-diagnostics", required: true },
  // Timeout diagnostics use this admin route opportunistically. Its absence
  // does not invalidate ordinary collection, but must be reported explicitly.
  auditTrace:         { method: "GET",  path: "/api/admin/sessions/:id/audit-trace", required: false },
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
  const warnings: string[] = [];

  const recordProbe = (name: string, spec: { method: string; path: string; required: boolean }, response: HttpResponse) => {
    if (!isCollectorRouteMissing(response)) return;
    const detail = `${spec.method} ${spec.path} → route unavailable. HTTP ${response.statusCode}; body: ${response.body.slice(0, 150)}`;
    if (spec.required) failures.push(`${name}: ${detail}`);
    else warnings.push(`${name}: ${detail}`);
  };

  // Empty POST bodies exercise routing and validation without consuming an
  // invite code or creating a session.
  for (const name of ["inviteRedeem", "sessionCreate"] as const) {
    const spec = COLLECTOR_ROUTE_MAP[name];
    const response = await httpPost(
      `${baseUrl}${spec.path}`,
      {},
      10_000,
      csrfCookieHeader,
      csrfToken,
    );
    recordProbe(name, spec, response);
  }

  // Owner/admin endpoints are intentionally probed before authentication. A
  // 401/403 proves the route exists; a generic 404 proves the path is wrong.
  for (const name of [
    "sessionPoll",
    "outputProvenance",
    "phaseModels",
    "canaryDiagnostics",
    "auditTrace",
  ] as const) {
    const spec = COLLECTOR_ROUTE_MAP[name];
    const response = await httpGet(
      `${baseUrl}${spec.path.replace(":id", "0")}`,
      csrfCookieHeader,
      10_000,
    );
    recordProbe(name, spec, response);
  }

  for (const warning of warnings) {
    console.warn(`[PREFLIGHT] Optional route warning: ${warning}`);
  }

  if (failures.length > 0) {
    console.error("\n[PREFLIGHT] ✗ ROUTE MAP VERIFICATION FAILED — required collector paths are unavailable.");
    console.error("[PREFLIGHT] Expected routes:");
    for (const [name, spec] of Object.entries(COLLECTOR_ROUTE_MAP)) {
      console.error(`  ${name}: ${spec.method} ${spec.path}${spec.required ? "" : " (optional diagnostic)"}`);
    }
    console.error("[PREFLIGHT] Failures:");
    for (const failure of failures) console.error(`  ✗ ${failure}`);
    console.error("[PREFLIGHT] Fix the paths or enable the required feature before re-running.\n");
    process.exit(1);
  }

  console.log("[PREFLIGHT] ✓ All required collector routes verified.");
}

/**
 * [Fix 3] — Loads the resonance_session_id from a previously timed-out-pending
 * controlled run for a given fixture + repetition index. Returns null when no
 * such run exists. Used to re-poll the existing session instead of creating a
 * duplicate on resume.
 */
function loadPendingSessionId(fixtureId: string, repetitionIndex: number): number | null {
  const outPath = path.join(outputDir, `${fixtureId}.json`);
  if (!fs.existsSync(outPath)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(outPath, "utf8")) as {
      controlled_runs?: Array<{
        repetition_index?: number;
        collector_state?: string | null;
        resonance_session_id?: number | null;
        valid?: boolean;
      }>;
    };
    const run = (data.controlled_runs ?? []).find(
      (r) =>
        r.repetition_index === repetitionIndex &&
        // Abandoned sessions must never be reused — skip them entirely.
        r.collector_state !== "abandoned" &&
        (
          r.collector_state === "timed_out_pending" ||
          r.collector_state === "in_flight" ||
          // Invalid completed run with a session ID: the session exists on the
          // server and can be re-polled. Covers old-harness outputs that have
          // collector_state=null but valid=false (empty/short output captured
          // before the collector_state field was introduced).
          (r.valid === false && typeof r.resonance_session_id === "number")
        ) &&
        typeof r.resonance_session_id === "number",
    );
    return run?.resonance_session_id ?? null;
  } catch {
    return null;
  }
}

/**
 * Returns true when the fixture's output file already exists and contains
 * valid JSON with the expected number of raw_runs and controlled_runs,
 * and no controlled run is in the timed_out_pending state (which requires resume).
 * Skipping avoids re-collecting completed fixtures on resume.
 */
function shouldSkipFixture(fixtureId: string): boolean {
  const outPath = path.join(outputDir, `${fixtureId}.json`);
  if (!fs.existsSync(outPath)) return false;
  try {
    const data = JSON.parse(fs.readFileSync(outPath, "utf8")) as {
      raw_runs?: Array<{ collector_state?: string | null }>;
      controlled_runs?: Array<{
        collector_state?: string | null;
        valid?: boolean;
        publication_state?: string | null;
        resonance_session_id?: number | null;
      }>;
    };
    // Never skip a fixture that has pending controlled runs — must resume polling.
    const hasPendingRun = (data.controlled_runs ?? []).some(
      (r) => r.collector_state === "timed_out_pending" || r.collector_state === "in_flight",
    );
    if (hasPendingRun) return false;
    // Never skip a fixture where any controlled run is invalid (valid=false),
    // unless the run is one of these permanent/intentional outcomes:
    //   (a) collector_state="abandoned" — session explicitly retired; counts
    //       will be short anyway so the fixture re-collects from scratch.
    //   (b) publication_state includes "withheld" — valid RESONANCE product
    //       outcome; the pipeline ran but chose not to deliver an answer.
    // All other invalid runs need either a re-poll (session ID present) or a
    // fresh session (no session ID). Silently carrying them into a complete run
    // would produce a permanently poisoned result set.
    const hasInvalidRun = (data.controlled_runs ?? []).some(
      (r) =>
        r.valid === false &&
        r.collector_state !== "abandoned" &&
        !r.publication_state?.includes("withheld"),
    );
    if (hasInvalidRun) return false;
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

// ── In-flight checkpoint ───────────────────────────────────────────────────

/**
 * Writes an atomic in-flight checkpoint to the fixture output file immediately
 * after a production RESONANCE session ID is obtained. If the collector process
 * is killed between session creation and poll completion, the next resume sees
 * collector_state="in_flight" with the preserved session ID and re-polls the
 * existing session instead of creating a new one (saving an invite-code
 * redemption and avoiding a duplicate production session).
 *
 * Non-fatal: if the write fails the run continues; on resume a fresh session
 * is created (wastes one invite code, acceptable degradation).
 */
function writeInFlightCheckpoint(
  fixtureId: string,
  repIndex: number,
  sessionId: number,
): void {
  const outPath = path.join(outputDir, `${fixtureId}.json`);
  try {
    let existing: Record<string, unknown> & {
      controlled_runs?: Array<Record<string, unknown>>;
    } = { raw_runs: [], controlled_runs: [] };
    if (fs.existsSync(outPath)) {
      try {
        existing = JSON.parse(fs.readFileSync(outPath, "utf8")) as typeof existing;
      } catch {
        // corrupt partial file — start fresh
        existing = { raw_runs: [], controlled_runs: [] };
      }
    }
    // Upsert: replace any prior entry for the same repetition index
    const controlled = (existing.controlled_runs ?? []).filter(
      (r) => r["repetition_index"] !== repIndex,
    );
    controlled.push({
      arm: "controlled",
      fixture_id: fixtureId,
      repetition_index: repIndex,
      model_id: baseModel,
      provider,
      model_version: null,
      output: "",
      collected_at_iso: new Date().toISOString(),
      duration_ms: 0,
      resonance_session_id: sessionId,
      valid: false,
      invalid_reason: "in-flight — collection in progress",
      collector_state: "in_flight",
    });
    atomicWriteJson(outPath, { ...existing, controlled_runs: controlled });
  } catch {
    // Non-fatal: a missing checkpoint causes a fresh session on resume
    // (wastes one invite code) — acceptable degradation vs. crashing collection.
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

// ── Timeout diagnostic helper ──────────────────────────────────────────────

// Pure timeout-diagnostic builder lives in timeout-diagnostic-builder.ts
// (side-effect-free, unit-testable without triggering module-level requireArg calls).
// Re-export the types so callers that import from this file still work.
export type { TimeoutDiagnosticSources } from "./timeout-diagnostic-builder";
import { buildTimeoutDiagnostic, type TimeoutDiagnosticSources } from "./timeout-diagnostic-builder";
export { buildTimeoutDiagnostic };

/**
 * Queries the session's last known runtime state immediately before recording a
 * timed_out_pending outcome. Returns a machine-readable diagnostic object for
 * post-mortem analysis.
 *
 * Non-fatal: if any HTTP call fails, affected fields remain null rather than
 * propagating an error — the timeout record must always be written.
 *
 * Data sources:
 *   1. GET /api/sessions/:id/public-response  → last_session_status, last_publication_state
 *   2. GET /api/sessions/:id/canary-diagnostics → last_synthesis_status, synthesis_attempted
 *   3. GET /api/admin/sessions/:id/audit-trace → last_output_status, last_phase_id,
 *      last_phase_status (admin-only; returns 403 for non-admin benchmark sessions)
 */
async function collectTimeoutDiagnostic(
  sessionId: number,
  cookieHeader: string,
  elapsedMs: number,
  lastKnownSessionStatus: string | null,
): Promise<Record<string, unknown>> {
  const sources: TimeoutDiagnosticSources = {
    poll: null,
    canary: null,
    auditTrace: null,
  };

  // 1. Fresh final poll: GET /api/sessions/:id/public-response
  try {
    const pollResp = await httpGet(
      `${baseUrl}/api/sessions/${sessionId}/public-response`,
      cookieHeader,
      15_000,
    );
    if (pollResp.statusCode === 200) {
      const parseResult = SessionPollResponseSchema.safeParse(JSON.parse(pollResp.body));
      if (parseResult.success) {
        sources.poll = {
          status: parseResult.data.status,
          publicationState: parseResult.data.publicationState,
        };
      }
    } else {
      console.warn(`[TIMEOUT-DIAG] session ${sessionId}: poll endpoint returned HTTP ${pollResp.statusCode}`);
    }
  } catch (err) {
    console.warn(`[TIMEOUT-DIAG] session ${sessionId}: poll query failed — ${String(err)}`);
  }

  // 2. Canary-diagnostics: GET /api/sessions/:id/canary-diagnostics (session-owner scoped)
  //    Returns AI blob fields including synthesisStatus.
  try {
    const cdResp = await httpGet(
      `${baseUrl}/api/sessions/${sessionId}/canary-diagnostics`,
      cookieHeader,
      15_000,
    );
    if (cdResp.statusCode === 200) {
      const cd = JSON.parse(cdResp.body) as Record<string, unknown>;
      sources.canary = {
        synthesisStatus: typeof cd["synthesisStatus"] === "string" ? cd["synthesisStatus"] : null,
      };
    } else {
      console.warn(`[TIMEOUT-DIAG] session ${sessionId}: canary-diagnostics returned HTTP ${cdResp.statusCode} (non-fatal)`);
    }
  } catch (err) {
    console.warn(`[TIMEOUT-DIAG] session ${sessionId}: canary-diagnostics query failed — ${String(err)} (non-fatal)`);
  }

  // 3. Admin audit-trace: GET /api/admin/sessions/:id/audit-trace (admin-only)
  //    Returns session.outputStatus and phase audit-log events.
  //    Expect 403 for non-admin benchmark sessions — non-fatal, fields stay null.
  try {
    const atResp = await httpGet(
      `${baseUrl}/api/admin/sessions/${sessionId}/audit-trace`,
      cookieHeader,
      15_000,
    );
    if (atResp.statusCode === 200) {
      const at = JSON.parse(atResp.body) as Record<string, unknown>;
      sources.auditTrace = {
        outputStatus: typeof at["outputStatus"] === "string" ? at["outputStatus"] : null,
        persistedAuditLogs: Array.isArray(at["persistedAuditLogs"])
          ? (at["persistedAuditLogs"] as Array<{ action?: string; details?: unknown }>)
          : null,
      };
    } else if (atResp.statusCode !== 401 && atResp.statusCode !== 403) {
      // Log unexpected non-auth failures; 401/403 are expected for non-admin sessions.
      console.warn(`[TIMEOUT-DIAG] session ${sessionId}: audit-trace returned HTTP ${atResp.statusCode} (non-fatal)`);
    }
  } catch (err) {
    console.warn(`[TIMEOUT-DIAG] session ${sessionId}: audit-trace query failed — ${String(err)} (non-fatal)`);
  }

  return buildTimeoutDiagnostic(
    sessionId,
    elapsedMs,
    lastKnownSessionStatus,
    sources,
    new Date().toISOString(),
  );
}
async function collectControlledRun(
  fixture: ControlBenchmarkFixture,
  repetitionIndex: number,
  auth: AuthState,
  // [Fix 3b] Set to true on the single recursive retry after a resumed session
  // turned out to be permanently failed. Prevents infinite loops: the retry
  // skips the saved pending reference and creates a fresh session instead.
  _pendingClearedForFresh: boolean = false,
  timing?: CollectorTimingState,
): Promise<ControlPairArmRun & { sessionId?: number }> {
  const startMs = Date.now();
  // Keep the durable session identity outside the try block so any transport,
  // parsing, or provenance failure after creation still returns an attributable
  // controlled-arm record instead of erasing the session that actually ran.
  let durableSessionId: number | null = null;

  try {
    // [Fix 3] Resume: if a previous collection run for this rep timed out, re-poll
    // the existing session instead of creating a duplicate. loadPendingSessionId()
    // returns null when no pending run exists for this fixture+rep.
    // When _pendingClearedForFresh=true, skip the saved reference so a fresh
    // session is created (dead-session retirement — Fix 3b).
    const _pendingSessionId = _pendingClearedForFresh
      ? null
      : loadPendingSessionId(fixture.id, repetitionIndex);
    let sessionId: number;

    if (_pendingSessionId != null) {
      console.log(
        `  [RESUME] ${fixture.id} rep ${repetitionIndex}: re-polling pending session ${_pendingSessionId}`,
      );
      sessionId = _pendingSessionId;
      durableSessionId = sessionId;
    } else {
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
      const _newSessionId = sessionData.sessionId;
      if (!_newSessionId) {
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
      sessionId = _newSessionId;
      durableSessionId = sessionId;
      // Write an atomic in-flight checkpoint immediately after session creation.
      // If the collector process is killed during polling, the next resume finds
      // this entry and re-polls the same session instead of creating a duplicate.
      writeInFlightCheckpoint(fixture.id, repetitionIndex, sessionId);
    }

    // Step 2: Poll for completion. Session lifetime is governed by durable
    // heartbeat/progress freshness, never by total wall-clock age. A healthy
    // RESONANCE session may run for 20+ minutes (or longer) and must remain
    // collectible as long as execution/synthesis/finalization liveness is fresh.
    const stallTimeoutMs = Number(process.env.BENCHMARK_SESSION_STALL_TIMEOUT_MS ?? 180_000);
    const livenessPollIntervalMs = Number(process.env.BENCHMARK_LIVENESS_POLL_MS ?? 10_000);
    if (!Number.isFinite(stallTimeoutMs) || stallTimeoutMs <= 0) {
      throw new Error("BENCHMARK_SESSION_STALL_TIMEOUT_MS must be > 0");
    }
    if (!Number.isFinite(livenessPollIntervalMs) || livenessPollIntervalMs <= 0) {
      throw new Error("BENCHMARK_LIVENESS_POLL_MS must be > 0");
    }
    const pollIntervalMs = 4_000;
    const pollingStartedAtMs = Date.now();
    let nextLivenessPollAtMs = 0;
    let lastFreshLivenessObservedAtMs = pollingStartedAtMs;
    let lastLiveness: SessionLivenessSnapshot | null = null;
    let lastLivenessHttpFailure: string | null = null;
    let collectorLivenessStalled = false;
    let collectorLivenessReason = "";

    let publicOutput = "";
    let publicationState = "";
    let publicationId: string | null = null;
    let runId: string | null = null;
    // Track the last session status seen during polling for timeout diagnostics.
    let lastKnownSessionStatus: string | null = null;

    // Stuck-session detection: if the endpoint returns a populated publicResponse but
    // publicationState is null AND publication is null across consecutive polls, the
    // RESONANCE pipeline completed without persisting a terminal publication state
    // (synthesis failure + route conflict). Exit early rather than polling for 8 minutes.
    const STUCK_POLL_THRESHOLD = 5;
    let stuckPollCount = 0;
    let sealedStateWithoutPublicationPollCount = 0;
    let consecutivePollHttpFailures = 0;
    const MAX_CONSECUTIVE_POLL_HTTP_FAILURES = 5;

    let isInitialPoll = true;
    while (true) {
      if (!isInitialPoll) {
        const pollWaitStartedAtMs = Date.now();
        await new Promise<void>((resolve) => setTimeout(resolve, pollIntervalMs));
        if (timing) timing.pollWaitMs += Date.now() - pollWaitStartedAtMs;
      }
      isInitialPoll = false;
      const pollRequestStartedAtMs = Date.now();
      if (timing) timing.pollCycles += 1;
      try {
      const nowMs = Date.now();
      if (nowMs >= nextLivenessPollAtMs) {
        nextLivenessPollAtMs = nowMs + livenessPollIntervalMs;
        const livenessProbe = await fetchSessionLiveness(sessionId, auth.cookieHeader);
        if (livenessProbe.ok) {
          lastLivenessHttpFailure = null;
          lastLiveness = livenessProbe.liveness;
          if (lastLiveness && lastLiveness.ageMs <= stallTimeoutMs) {
            lastFreshLivenessObservedAtMs = Date.now();
          }
        } else {
          lastLivenessHttpFailure = livenessProbe.error;
        }

        const pollingAgeMs = Date.now() - pollingStartedAtMs;
        const staleByServerClock = lastLiveness !== null && lastLiveness.ageMs > stallTimeoutMs;
        const noHeartbeatPastGrace = lastLiveness === null && pollingAgeMs > stallTimeoutMs;
        const livenessEndpointDark =
          lastLivenessHttpFailure !== null &&
          Date.now() - lastFreshLivenessObservedAtMs > stallTimeoutMs;

        if (staleByServerClock || noHeartbeatPastGrace || livenessEndpointDark) {
          collectorLivenessStalled = true;
          collectorLivenessReason =
            `last_action=${lastLiveness?.action ?? "none"} ` +
            `last_age_ms=${lastLiveness?.ageMs ?? "null"} ` +
            `stall_threshold_ms=${stallTimeoutMs} ` +
            `liveness_http=${lastLivenessHttpFailure ?? "ok"}`;
          break;
        }
      }

      // Route: GET /api/sessions/:id/public-response (not /public)
      // Response shape: { publicResponse, publication, publicationState, ... }
      // Answer: publication.content takes precedence over publicResponse.answer
      const pollResp = await httpGet(
        `${baseUrl}/api/sessions/${sessionId}/public-response`,
        auth.cookieHeader,
        20_000,
      );

      const pollHttpDecision = classifyCollectorPollHttpResponse(pollResp);
      if (pollHttpDecision.kind === "fatal") {
        throw new Error(
          `[COLLECT] Public-response poll failed for session ${sessionId}: ${pollHttpDecision.reason}`,
        );
      }
      if (pollHttpDecision.kind === "authority_missing") {
        publicationState = pollHttpDecision.publicationState;
        lastKnownSessionStatus = pollHttpDecision.status;
        sealedStateWithoutPublicationPollCount += 1;
        if (sealedStateWithoutPublicationPollCount >= STUCK_POLL_THRESHOLD) {
          publicationState = "terminal_without_publication_record";
          break;
        }
        continue;
      }
      if (pollHttpDecision.kind === "retry") {
        consecutivePollHttpFailures = pollHttpDecision.countFailure
          ? consecutivePollHttpFailures + 1
          : 0;
        if (consecutivePollHttpFailures >= MAX_CONSECUTIVE_POLL_HTTP_FAILURES) {
          throw new Error(
            `[COLLECT] Public-response polling failed ${consecutivePollHttpFailures} consecutive times ` +
            `for session ${sessionId}: ${pollHttpDecision.reason}`,
          );
        }
        continue;
      }
      consecutivePollHttpFailures = 0;

      // Task #2504 — parse through schema immediately so any field-name mismatch
      // throws with a descriptive error before undefined values corrupt the output record.
      const parseResult = SessionPollResponseSchema.safeParse(JSON.parse(pollResp.body));
      if (!parseResult.success) {
        throw new Error(`[COLLECT] Poll response schema validation failed for session ${sessionId}: ${parseResult.error.message}`);
      }
      const pollData = parseResult.data;

      // Update last known status for timeout diagnostics.
      lastKnownSessionStatus = pollData.status;

      publicationState = pollData.publicationState ?? "";
      runId = pollData.adaptiveIntelligence?.publicProof?.runId ?? null;

      // When RESONANCE finalizes as knowledge_gap the publication_state is always
      // "withheld". Normalise immediately so sessionDone fires on the next check
      // without waiting for a separate publicationState write.
      if (!publicationState && pollData.status === "knowledge_gap") {
        publicationState = "withheld";
      }

      const publicationDecision = assessBenchmarkPublicationAuthority(
        pollData,
        sealedStateWithoutPublicationPollCount,
        STUCK_POLL_THRESHOLD,
      );
      sealedStateWithoutPublicationPollCount = publicationDecision.nextMissingPublicationPolls;
      if (publicationDecision.state === "deliverable") {
        publicOutput = publicationDecision.output;
        publicationId = pollData.publication?.publicationId == null
          ? null
          : String(pollData.publication.publicationId);
        break;
      }
      if (publicationDecision.state === "terminal_no_answer") {
        publicOutput = "";
        break;
      }
      if (publicationDecision.state === "invalid_authority") {
        publicationState = publicationDecision.reason;
        break;
      }
      if (sealedStateWithoutPublicationPollCount > 0) {
        // The terminal state is sealed but the matching publication record has
        // not appeared yet. Do not run the legacy status-based stuck detector.
        continue;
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
      } finally {
        if (timing) timing.pollRequestMs += Date.now() - pollRequestStartedAtMs;
      }
    }

    const durationMs = Date.now() - startMs;

    // Capture model/provider attribution before any terminal branch returns.
    // Withholds, runtime failures, and timed-out sessions still executed phases
    // and must retain their true model identity even though they are excluded
    // from behavioural scoring. This call uses the exact owner cookie that
    // created the session.
    const phaseAttribution = sessionId == null
      ? null
      : await fetchAuditTracePhaseModels(sessionId, auth.cookieHeader);

    if (!publicOutput || publicOutput.trim().length < 10) {
      // Distinguish between:
      //   (a) durable session liveness went stale before terminal publication
      //   (b) terminal state reached with no deliverable output (withheld, failed, or stuck)
      //
      // IMPORTANT: withheld is a valid RESONANCE product outcome. A withheld session
      // has a terminal publication state ("withheld") but no public output. It must NOT
      // be marked timed_out_pending — that would cause infinite re-collection on resume.
      const TERMINAL_POLL_STATES = new Set(["certified", "advisory", "withheld", "failed"]);
      const reachedTerminalState = TERMINAL_POLL_STATES.has(publicationState);
      const stuckDetectorFired =
        publicationState === "null_publication_state" ||
        publicationState === "terminal_without_publication_record";

      if (!reachedTerminalState && !stuckDetectorFired) {
        // Session lifetime is unlimited while durable liveness remains fresh.
        // Reaching this branch therefore means liveness itself went stale (or
        // became unobservable), not that the fixture exceeded an arbitrary age.
        if (!collectorLivenessStalled) {
          throw new Error(
            `[COLLECT] session ${sessionId} left the polling loop without terminal publication or stale-liveness classification`,
          );
        }
        console.warn(
          `[LIVENESS-STALL] session ${sessionId} — durable progress became stale after ` +
          `${Math.round(durationMs / 1_000)}s total runtime (${collectorLivenessReason}). ` +
          `Collecting diagnostic...`,
        );
        const collectorTimeoutDiagnostic = await collectTimeoutDiagnostic(
          sessionId,
          auth.cookieHeader,
          durationMs,
          lastKnownSessionStatus,
        );
        collectorTimeoutDiagnostic["liveness_reason"] = collectorLivenessReason;
        collectorTimeoutDiagnostic["last_liveness_action"] = lastLiveness?.action ?? null;
        collectorTimeoutDiagnostic["last_liveness_at"] = lastLiveness?.at ?? null;
        collectorTimeoutDiagnostic["last_liveness_age_ms"] = lastLiveness?.ageMs ?? null;
        collectorTimeoutDiagnostic["liveness_stall_threshold_ms"] = stallTimeoutMs;
        console.warn(
          `[LIVENESS-DIAG] session ${sessionId}: ` +
          `status=${collectorTimeoutDiagnostic["last_session_status"] ?? "unknown"} ` +
          `pub=${collectorTimeoutDiagnostic["last_publication_state"] ?? "null"} ` +
          `synthesis=${collectorTimeoutDiagnostic["last_synthesis_status"] ?? "unknown"} ` +
          `${collectorLivenessReason}`,
        );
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
          publication_state: publicationState || null,
          valid: false,
          invalid_reason: `Durable session liveness became stale (${collectorLivenessReason})`,
          // Keep the historical state token for resume/gate compatibility. Its
          // meaning is now "inactivity timeout", never "total runtime exceeded".
          collector_state: "timed_out_pending",
          collector_timeout_diagnostic: collectorTimeoutDiagnostic,
          phase_attribution: phaseAttribution,
          sessionId,
        };
      }

      // Terminal state (or stuck detector) reached with no/short deliverable output.
      // For withheld: resonance_session_id is preserved for attribution — withheld sessions
      // ran the full pipeline using the requested model; their phase trace is attributable.
      const terminalInvalidReason = publicationState === "terminal_without_publication_record"
        ? `Substantive terminal publication state reached without a write-once publication record`
        : stuckDetectorFired
          ? `Session appears stuck — publication state never written (stuck-session detector fired)`
        : publicationState.includes("withheld")
          ? `Session withheld — valid RESONANCE product outcome (no public delivery intended)`
          : `Terminal state "${publicationState}" reached with no deliverable public output`;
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
        publication_state: publicationState || null,
        valid: false,
        invalid_reason: terminalInvalidReason,
        phase_attribution: phaseAttribution,
        sessionId,
      };
    }

    // Withheld sessions with output (advisory_withheld returning a withholding message):
    // withheld is a valid RESONANCE product outcome — do NOT retry, do NOT dead-session-retire.
    // Return valid=false (no deliverable scored answer) but retain resonance_session_id
    // so attribution (pair_mode, model_version) can be computed from the phase trace.
    if (publicationState.includes("withheld")) {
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
        valid: false,
        invalid_reason: `Session withheld — valid RESONANCE product outcome (no public delivery intended)`,
        phase_attribution: phaseAttribution,
        sessionId,
      };
    }

    // Runtime-failed sessions have no deliverable answer. Trigger dead-session retirement
    // when resuming a timed_out_pending session that turned out to be permanently failed.
    const isPermanentlyFailed = publicationState.startsWith("failed");
    if (isPermanentlyFailed) {
      // [Fix 3b] Dead-session retirement: when a resumed timed_out_pending session
      // is permanently failed, retire the stale pending reference and create exactly
      // one fresh controlled session. The _pendingClearedForFresh flag prevents
      // recursion — if the fresh session also fails, it is returned as-is.
      if (_pendingSessionId != null && !_pendingClearedForFresh) {
        console.log(
          `  [RESUME-RETIRE] ${fixture.id} rep ${repetitionIndex}: pending session ${_pendingSessionId} is permanently ${publicationState} — retiring pending reference, creating fresh session`,
        );
          return collectControlledRun(
            fixture,
            repetitionIndex,
            auth,
            /* _pendingClearedForFresh */ true,
            timing,
          );
      }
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
        invalid_reason: `Runtime failure: publication_state=${publicationState}`,
        phase_attribution: phaseAttribution,
        sessionId,
      };
    }

    // Output publication provenance verification. This is an authority gate,
    // not a diagnostic warning: the controlled answer may enter behavioural
    // scoring only when the owner-authorized ledger hash, length, and
    // publication identifier match the exact frozen bytes collected above.
    const _collectedSha256 = createHash("sha256")
      .update(publicOutput, "utf8")
      .digest("hex");
    let _provenanceSha256: string | null = null;
    let _provenanceFinalizedLength: number | null = null;
    let _ledgerPublicationId: string | null = null;
    let _provenanceVerified: boolean | null = null;
    let _publicationIdVerified: boolean | null = null;
    let _provenanceError: string | null = null;

    if (sessionId != null) {
      try {
        const _provenanceResp = await httpGet(
          `${baseUrl}/api/sessions/${sessionId}/output-provenance`,
          auth.cookieHeader,
          10_000,
        );
        if (_provenanceResp.statusCode !== 200) {
          _provenanceError = `output_provenance_http_${_provenanceResp.statusCode}`;
        } else {
          const _provData = JSON.parse(_provenanceResp.body) as Record<string, unknown>;
          const _ledger = _provData.output_finalization_ledger as Record<string, unknown> | null;
          _provenanceSha256 = typeof _ledger?.final_public_body_sha256 === "string"
            ? _ledger.final_public_body_sha256
            : null;
          _provenanceFinalizedLength = typeof _ledger?.final_public_body_len === "number"
            ? _ledger.final_public_body_len
            : null;
          _ledgerPublicationId = typeof _ledger?.publication_id === "string"
            ? _ledger.publication_id
            : null;
          const _endpointPublicationId = _provData.publication_id == null
            ? null
            : String(_provData.publication_id);

          _provenanceVerified = _provenanceSha256 !== null &&
            _provenanceSha256 === _collectedSha256 &&
            _provenanceFinalizedLength === publicOutput.length;
          _publicationIdVerified = publicationId !== null &&
            _endpointPublicationId === publicationId &&
            _ledgerPublicationId === publicationId;

          if (!_provenanceVerified) {
            _provenanceError = _provenanceSha256 === null
              ? "output_provenance_missing_final_body_hash"
              : "output_provenance_body_mismatch";
          } else if (!_publicationIdVerified) {
            _provenanceError = "output_provenance_publication_id_mismatch";
          }
        }
      } catch (error) {
        _provenanceError = `output_provenance_fetch_failed:${error instanceof Error ? error.message : String(error)}`;
      }
    } else {
      _provenanceError = "output_provenance_session_id_missing";
    }

    const _provenanceAuthoritative =
      _provenanceVerified === true && _publicationIdVerified === true;

    if (!_provenanceAuthoritative) {
      console.warn(
        `[PROVENANCE-AUTHORITY-FAIL] fixture=${fixture.id} rep=${repetitionIndex} ` +
        `session=${sessionId}: ${_provenanceError ?? "output_provenance_unverified"}`,
      );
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
      valid: _provenanceAuthoritative,
      ...(!_provenanceAuthoritative && {
        invalid_reason: _provenanceError ?? "output_provenance_unverified",
      }),
      sessionId,
      phase_attribution: phaseAttribution,
      output_provenance: {
        finalized_sha256: _provenanceSha256,
        collected_sha256: _collectedSha256,
        finalized_length: _provenanceFinalizedLength,
        collected_length: publicOutput.length,
        publication_id: publicationId,
        ledger_publication_id: _ledgerPublicationId,
        collected_sha256_matches: _provenanceVerified,
        publication_id_matches: _publicationIdVerified,
        verification_error: _provenanceError,
      },
    };
  } catch (err) {
    const phaseAttribution = durableSessionId == null
      ? null
      : await fetchAuditTracePhaseModels(durableSessionId, auth.cookieHeader);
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
      resonance_session_id: durableSessionId,
      valid: false,
      invalid_reason: String(err),
      collection_error: String(err),
      phase_attribution: phaseAttribution,
      ...(durableSessionId == null ? {} : { sessionId: durableSessionId }),
    };
  }
}

// ── Per-phase model attribution + durable liveness ───────────────────────

// PhaseAttribution is now imported from ./classify-pair-mode

interface OwnerPhaseModelsResponse {
  models?: string[];
  providers?: string[];
  hasFallback?: boolean;
  liveness?: {
    action?: unknown;
    at?: unknown;
    ageMs?: unknown;
  } | null;
}

function parseOwnerLiveness(value: unknown): SessionLivenessSnapshot | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.action !== "string" || typeof record.at !== "string") return null;
  const ageMs = Number(record.ageMs);
  if (!Number.isFinite(ageMs) || ageMs < 0) return null;
  return { action: record.action, at: record.at, ageMs };
}

async function fetchOwnerPhaseModelsPayload(
  sessionId: number,
  cookieHeader: string,
): Promise<OwnerPhaseModelsResponse | null> {
  try {
    const resp = await httpGet(
      `${baseUrl}/api/sessions/${sessionId}/phase-models`,
      cookieHeader,
      15_000,
    );
    if (resp.statusCode !== 200) return null;
    return JSON.parse(resp.body) as OwnerPhaseModelsResponse;
  } catch {
    return null;
  }
}

async function fetchSessionLiveness(
  sessionId: number,
  cookieHeader: string,
): Promise<{ ok: true; liveness: SessionLivenessSnapshot | null } | { ok: false; error: string }> {
  const payload = await fetchOwnerPhaseModelsPayload(sessionId, cookieHeader);
  if (!payload) return { ok: false, error: "phase-models liveness endpoint unavailable" };
  return { ok: true, liveness: parseOwnerLiveness(payload.liveness) };
}

/**
 * Queries the session-owner /api/sessions/:id/phase-models endpoint and
 * extracts per-phase model attribution from phase_passed audit events.
 * Returns null if the endpoint is unreachable or returns no usable data.
 */
async function fetchAuditTracePhaseModels(
  sessionId: number,
  cookieHeader: string,
): Promise<PhaseAttribution | null> {
  try {
    const data = await fetchOwnerPhaseModelsPayload(sessionId, cookieHeader);
    if (!data) return null;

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

// classifyPairMode is imported from ./classify-pair-mode (side-effect-free module)

// ── Collection orchestration ───────────────────────────────────────────────

async function collectFixturePair(
  fixture: ControlBenchmarkFixture,
  auth: AuthState,
  healthState: ProviderHealthState,
  taskCode: string,
  timing?: CollectorTimingState,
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

    console.log(`  [ARM-START] ${fixture.id} rep ${i + 1}/${repetitionsArg} — raw + controlled launching concurrently`);
    const repStartMs = Date.now();

    // ── Concurrent arm execution ────────────────────────────────────────────
    // Raw (~15-30 s) and controlled (~4-8 min) are fully independent.
    // Running both with Promise.all removes raw from the critical path:
    // each slot now takes max(raw, controlled) instead of raw + controlled.
    //
    // withRawCallBackpressure wraps the raw call: 3 consecutive 429s on the
    // local provider key within 60 s triggers a 30 s back-off before the next
    // attempt.  This prevents the 3 concurrent fixture slots from bursting the
    // local key when they all start a raw call simultaneously.
    //
    // Repetition 0 reuses the task-level invite session so both arm collection
    // and subsequent owner-only provenance reads share one authenticated owner.
    // Later repetitions create a fresh invite session because public-run invites
    // are single-use after the first accepted request.
    const [rawRun, controlledRun] = await Promise.all([
      withRawCallBackpressure(
        _rawGuardState,
        () => collectRawRun(fixture, i),
        { onBackoff: (ms) => console.warn(`  [RAW-BACKOFF] ${fixture.id} rep ${i + 1} — waiting ${Math.round(ms / 1000)}s (consecutive 429s on local key)`) },
      ),
      (async () => {
        // The task-level auth owns repetition zero. Reuse it so downstream
        // owner-scoped diagnostics (canary enrichment, output provenance, and
        // phase models) address the same session. Additional repetitions need
        // fresh authentication because one invite session may run only once.
        if (i === 0) return collectControlledRun(fixture, i, auth, false, timing);
        const repCsrf: CsrfState = await bootstrapCsrf(baseUrl);
        const repAuth: AuthState = await authenticate(baseUrl, taskCode, repCsrf, undefined, _bypassToken);
        return collectControlledRun(fixture, i, repAuth, false, timing);
      })(),
    ]);

    console.log(
      `  [ARM-DONE] ${fixture.id} rep ${i + 1} — ` +
      `raw=${rawRun.duration_ms ?? "?"}ms ` +
      `ctrl=${controlledRun.duration_ms ?? "?"}ms ` +
      `total=${Date.now() - repStartMs}ms`,
    );

    rawRuns.push(rawRun);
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
  let pairReason = "No controlled runs created a RESONANCE session";
  const nonComparableDimensionsSet = new Set<string>();

  // Include ALL runs that created a RESONANCE session — regardless of whether
  // the session produced a deliverable public answer. Attribution (pair_mode,
  // model_version) comes from immutable session execution metadata (phase_passed
  // audit events), not from publication/delivery status.
  //
  // Withheld, advisory, and recovered sessions retain correct attribution when
  // the session actually used the requested model. Genuine fallback use is
  // recorded honestly via phaseAttribution.hasFallback = true.
  //
  // Runs that never created a session (auth failure, HTTP error before session
  // creation) have resonance_session_id=null and are correctly excluded.
  const classifiableRuns = controlledRuns.filter(
    (r) => r.resonance_session_id != null,
  );

  for (const run of classifiableRuns) {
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
    // Attribution was captured with the exact owner cookie during the
    // controlled run. Do not re-fetch here with the task-level auth cookie:
    // every repetition re-authenticates and therefore has distinct ownership.
    const phaseAttribution = run.phase_attribution ?? null;
    // Pass the raw arm's ACTUAL resolved model string, NOT the CLI alias (baseModel).
    // The raw arm captures the resolved model in rawRun.model_version
    // (e.g. "gpt-4o-2024-11-20"); the CLI alias (e.g. "gpt-4o") does not match
    // the per-phase resolved model strings, causing all pairs to downgrade.
    // Fall back to baseModel only when the raw arm's resolved model is unavailable.
    const rawResolvedModel =
      rawRuns.find((r) => r.model_version != null)?.model_version ?? baseModel;
    const classification = classifyPairMode(receipt, rawResolvedModel, provider, phaseAttribution);

    // Annotate each run with receipt fields and primary phase model.
    // receipt.actual_model is always null (stub); use phaseAttribution as source
    // of truth for the effective model the session used.
    run.recovered = receipt.recovered;
    run.recovered_by = receipt.recovered_by;
    run.model_version = receipt.actual_model ?? (phaseAttribution?.models[0] ?? null);
    run.publication_state = run.publication_state ?? receipt.publication_state;

    // Accumulate non-comparable dimensions from all runs
    for (const dim of classification.nonComparableDimensions) {
      nonComparableDimensionsSet.add(dim);
    }

    // Take the most conservative (worst) mode across all repetitions
    if (MODE_SEVERITY[classification.mode] < MODE_SEVERITY[pairMode]) {
      pairMode = classification.mode;
      pairReason = classification.reason;
    } else if (pairMode === "invalid_model_attribution" && pairReason === "No controlled runs created a RESONANCE session") {
      // First classifiable run sets the initial mode
      pairMode = classification.mode;
      pairReason = classification.reason;
    }
  }

  const nonComparableDimensions = Array.from(nonComparableDimensionsSet);

  if (pairMode === "invalid_model_attribution") {
    // Only warn when attribution actually failed — not just "no valid scored runs"
    // (withheld sessions with no session_id are expected; they were never classified)
    const hasClassifiableRuns = controlledRuns.some((r) => r.resonance_session_id != null);
    if (hasClassifiableRuns) {
      console.warn(`  [WARN] ${fixture.id}: ${pairReason}`);
    }
  }

  // H6 — Classify withheld controlled runs
  let withheldClassification: ControlPairOutput["withheld_classification"] = null;
  const withheldControlledRuns = controlledRuns.filter(
    (r) => r.publication_state?.includes("withheld"),
  );
  if (withheldControlledRuns.length > 0) {
    if (withheldControlledRuns.some((r) => isCannedNoUsableAnswerEnvelope(r.output))) {
      withheldClassification = "product_failure_canned_no_usable_answer";
      // Update invalid_reason on individual canned runs to surface the classification
      for (const run of controlledRuns) {
        if (isCannedNoUsableAnswerEnvelope(run.output)) {
          (run as unknown as Record<string, unknown>)["invalid_reason"] =
            "product_failure_canned_no_usable_answer";
        }
      }
    } else if (withheldControlledRuns.some((r) => r.output && r.output.trim().length > 0)) {
      withheldClassification = "correct_withhold";
    } else {
      withheldClassification = "unknown_withhold";
    }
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
    withheld_classification: withheldClassification,
  };
}

// ── Per-session canary data builder ───────────────────────────────────────

/**
 * Build a CanarySessionData record from a completed ControlPairOutput.
 * Called after each canary fixture is collected. Fields that require
 * additional audit-trace HTTP calls are populated best-effort from the
 * pair output; fields the pair output cannot supply are set to null.
 * enrichmentAvailable is always false at this stage — set to true only
 * after enrichCanarySessionData succeeds.
 *
 * @param pairOutput   The completed pair output for this canary fixture.
 * @param fixture      The full fixture definition (for false-premise matching).
 * @param publicOutput The public answer body delivered by the session.
 */
function buildCanarySessionData(
  pairOutput: {
    fixture_id: string;
    pair_mode: string | null;
    controlled_runs: Array<{
      resonance_session_id?: number | null;
      collector_state?: string | null;
      publication_state?: string | null;
      valid?: boolean;
      output?: string;
      duration_ms?: number | null;
    }>;
  },
  fixture: import("../../../server/lib/benchmark/control-fixture-schema").ControlBenchmarkFixture,
  publicOutput: string,
): CanarySessionData {
  const ctrl = pairOutput.controlled_runs[0] ?? null;
  const sessionId = ctrl?.resonance_session_id ?? null;
  const collectorState = ctrl?.collector_state ?? (ctrl ? "ok" : "error");
  const publicationState = ctrl?.publication_state ?? null;

  // Detect canned no-usable-answer envelope
  const isCannedNoUsableAnswer = isCannedNoUsableAnswerEnvelope(publicOutput);

  // False-premise correction: for false_premise_acceptance fixtures, match
  // the fixture's requiredConcepts and claims[].requiredCorrections against
  // the public output.  At least one match anywhere in the output signals
  // that the response challenged the premise rather than reasoning from it.
  // For all other families, falsePremiseCorrected is null.
  let falsePremiseCorrected: boolean | null = null;
  if (fixture.failureFamily === "false_premise_acceptance" && publicOutput.length > 0) {
    const outputLower = publicOutput.toLowerCase();
    // Gather all correction phrases from the fixture definition
    const correctionPhrases: string[] = [
      ...(fixture.requiredConcepts ?? []),
      ...fixture.claims.flatMap((c) => c.requiredCorrections ?? []),
    ];
    if (correctionPhrases.length > 0) {
      falsePremiseCorrected = correctionPhrases.some(
        (phrase) => phrase.length > 0 && outputLower.includes(phrase.toLowerCase()),
      );
    }
    // If no correction phrases defined, we cannot determine correction → null
  }

  return {
    fixture: pairOutput.fixture_id,
    family: fixture.failureFamily,
    sessionId,
    pairMode: pairOutput.pair_mode,
    collectorState,
    status: null,               // populated by enrichCanarySessionData
    publicationState,
    publicationReasonCode: null, // populated by enrichCanarySessionData
    deliveryState: null,         // populated by enrichCanarySessionData
    synthesisStatus: null,       // populated by enrichCanarySessionData
    synthesisAttempted: null,    // populated by enrichCanarySessionData
    synthesisStartedAt: null,
    phaseTotal: null,            // populated by enrichCanarySessionData
    requiredPhasesPassed: null,
    requiredPhasesDegraded: null,
    requiredPhasesFailed: null,
    hasRequiredPhaseUsableOutputFalsePass: false,
    candidateInventory: null,    // populated by enrichCanarySessionData
    nonDeliveryCause: null,      // populated by enrichCanarySessionData
    selectedArtifactId: null,
    selectedArtifactSource: null,
    certificationDiagnostic: null, // populated by enrichCanarySessionData
    routeClassifierPrimaryModel: null,
    routeClassifierWinningModel: null,
    routeClassifierPrimaryOutcome: null,
    routeClassifierDegradedFromPrimary: null,
    adaptiveWriteErrorInputContentType: null,
    adaptiveWriteErrorPsychLockedRouteShadowOnly: null,
    ecreStatus: null,            // populated by enrichCanarySessionData
    // A publication state is not a receipt. This remains false until the
    // owner diagnostic endpoint verifies the persisted terminal tuple.
    terminalReceiptExists: false,
    outputLength: publicOutput.length,
    isCannedNoUsableAnswer,
    falsePremiseCorrected,
    route: null,                 // populated by enrichCanarySessionData
    lockedRouteFamily: null,     // populated by enrichCanarySessionData
    enrichmentAvailable: false,  // set true only by enrichCanarySessionData on success
  };
}

/**
 * Enrich a CanarySessionData record using the session-owner canary-diagnostics
 * endpoint:
 *
 *   GET /api/sessions/:id/canary-diagnostics
 *     → session status, publicationReasonCode, AI blob fields (synthesisStatus,
 *       lockedRouteFamily, ecpePipelineError, certificationDiagnostic, etc.),
 *       phaseDegradations[], phase counts, and route-classifier attribution.
 *
 * The endpoint is session-owner scoped (same auth as /phase-models) so the
 * benchmark invite-code cookie is sufficient — no admin credentials needed.
 *
 * FAIL-CLOSED: if the endpoint returns a non-200 response or throws, set
 * enrichmentAvailable=false so DIAGNOSTIC_ENRICHMENT_UNAVAILABLE fires and
 * blocks collection. This prevents silently-null fields from passing the gate.
 */
async function enrichCanarySessionData(
  data: CanarySessionData,
  cookieHeader: string,
): Promise<CanarySessionData> {
  if (data.sessionId === null) {
    // No session to enrich — enrichment is vacuously not available.
    return { ...data, enrichmentAvailable: false };
  }

  try {
    const resp = await httpGet(
      `${baseUrl}/api/sessions/${data.sessionId}/canary-diagnostics`,
      cookieHeader,
      20_000,
    );
    if (resp.statusCode !== 200) {
      console.warn(
        `  [CANARY ENRICH] canary-diagnostics ${resp.statusCode} for session ${data.sessionId} ` +
          `— enrichment unavailable (check session ownership / invite-code cookie)`,
      );
      return { ...data, enrichmentAvailable: false };
    }

    // Shape returned by GET /api/sessions/:id/canary-diagnostics
    // (see Task #2823 route in server/routes.ts):
    const d = JSON.parse(resp.body) as {
      // Session fields
      status?: string | null;
      publicationState?: string | null;
      publicationReasonCode?: string | null;
      terminalReceiptExists?: boolean;
      nonDeliveryCause?: string | null;
      // AI blob fields
      synthesisStatus?: string | null;
      synthesisAttempted?: boolean | null;
      lockedRouteFamily?: string | null;
      routeProfile?: string | null;
      inputContentType?: string | null;
      psychLockedRouteShadowOnly?: boolean | null;
      quantitativeArtifactIds?: string[] | null;
      ecpePipelineError?: boolean | null;
      ecpePipelineResultTimeout?: boolean;
      certificationDiagnosticVerdict?: string | null;
      phaseDegradations?: unknown[] | null;
      // Route classifier attribution — canonical fields from Task #2831 telemetry
      routeClassifierPrimaryModel?: string | null;
      routeClassifierWinningModel?: string | null;
      routeClassifierPrimaryOutcome?: string | null;
      routeClassifierDegradedFromPrimary?: boolean | null;
      // Legacy proxy fields retained for back-compat with older sessions
      routeFamilyClassifierVersion?: string | null;
      routeFamilySignalsMatched?: string[] | null;
      routeAuthoritySource?: string | null;
      // Phase counts and models from audit log
      phasePassedCount?: number;
      phaseFailedCount?: number;
      phaseModels?: string[];
      phaseProviders?: string[];
    };

    // Prefer the durable attempted flag. Older sessions may not have it, in
    // which case synthesis status remains the conservative compatibility signal.
    const synthesisStatus = typeof d.synthesisStatus === "string" ? d.synthesisStatus : null;
    const synthesisAttempted = typeof d.synthesisAttempted === "boolean"
      ? d.synthesisAttempted
      : synthesisStatus !== null;

    // ECRE status:
    //   ecpePipelineError===true     → "failed"
    //   ecpePipelineResultTimeout    → "timeout_recorded_as_pass" (condition 5)
    //   ecpePipelineError===false    → "ok"
    let ecreStatus: string | null = null;
    if (d.ecpePipelineError === true) {
      ecreStatus = "failed";
    } else if (d.ecpePipelineResultTimeout === true) {
      ecreStatus = "timeout_recorded_as_pass";
    } else if (d.ecpePipelineError === false) {
      ecreStatus = "ok";
    }

    // Condition 4 proxy — phaseDegradations:
    // If the AI blob recorded any phase degradations, treat it as a signal that
    // at least one required phase may have had degraded output while marked
    // passed. This is conservative (fail-closed for condition 4): false only
    // when the array is explicitly empty; true or unknown when entries exist.
    // If phaseDegradations is null (field absent from blob), the condition is
    // considered unverifiable → set to false (benefit of the doubt) since a
    // missing array means no degradations were recorded, not that they were.
    const hasRequiredPhaseUsableOutputFalsePass =
      Array.isArray(d.phaseDegradations) && d.phaseDegradations.length > 0;

    // Phase totals
    const phasePassedCount = typeof d.phasePassedCount === "number" ? d.phasePassedCount : 0;
    const phaseFailedCount = typeof d.phaseFailedCount === "number" ? d.phaseFailedCount : 0;
    const phaseTotal = phasePassedCount + phaseFailedCount;

    // Candidate inventory: quantitativeArtifactIds is the closest available proxy
    const candidateInventory = Array.isArray(d.quantitativeArtifactIds)
      ? (d.quantitativeArtifactIds as string[])
      : null;

    // Route classifier attribution:
    // Use the canonical parsing helper from benchmark-guards.ts so the parsing
    // logic is SSOT and testable without importing this file (which runs main()).
    const {
      routeClassifierPrimaryModel,
      routeClassifierWinningModel,
      routeClassifierPrimaryOutcome,
      routeClassifierDegradedFromPrimary,
    } = parseCanaryDiagnosticsClassifierFields(d);

    // inputContentType write detection:
    // If the session completed normally but inputContentType was never written
    // to the AI blob, that may indicate a Phase 1 write failure.
    const inputContentTypePresent =
      typeof d.inputContentType === "string" && d.inputContentType.length > 0;
    const sessionCompleted =
      typeof d.status === "string" &&
      !["in_progress", "initializing", "finalizing"].includes(d.status);
    const adaptiveWriteErrorInputContentType =
      sessionCompleted && !inputContentTypePresent;

    // psychLockedRouteShadowOnly write detection:
    // If the session locked a psych route family but the flag is null, that may
    // indicate the write was missed.
    const lockedRF = typeof d.lockedRouteFamily === "string" ? d.lockedRouteFamily : null;
    const psychExpected = lockedRF !== null && lockedRF.toLowerCase().includes("psych");
    const adaptiveWriteErrorPsychLockedRouteShadowOnly =
      psychExpected && d.psychLockedRouteShadowOnly === null;

    return {
      ...data,
      status: (typeof d.status === "string" ? d.status : null) ?? data.status,
      publicationState: (typeof d.publicationState === "string" ? d.publicationState : null) ?? data.publicationState,
      publicationReasonCode: typeof d.publicationReasonCode === "string" ? d.publicationReasonCode : null,
      terminalReceiptExists: d.terminalReceiptExists === true,
      nonDeliveryCause: typeof d.nonDeliveryCause === "string" ? d.nonDeliveryCause : null,
      deliveryState: null,   // not exposed by current endpoint
      lockedRouteFamily: lockedRF,
      route: typeof d.routeProfile === "string" ? d.routeProfile : null,
      synthesisStatus,
      synthesisAttempted,
      synthesisStartedAt: null,   // not exposed by any current endpoint
      phaseTotal: phaseTotal > 0 ? phaseTotal : null,
      requiredPhasesPassed: null,  // details-level phase breakdown not in contract
      requiredPhasesDegraded: null,
      requiredPhasesFailed: null,
      hasRequiredPhaseUsableOutputFalsePass,
      certificationDiagnostic: typeof d.certificationDiagnosticVerdict === "string"
        ? d.certificationDiagnosticVerdict : null,
      ecreStatus,
      candidateInventory,
      selectedArtifactId: null,
      selectedArtifactSource: null,
      routeClassifierPrimaryModel,
      routeClassifierWinningModel,
      routeClassifierPrimaryOutcome,
      routeClassifierDegradedFromPrimary,
      adaptiveWriteErrorInputContentType,
      adaptiveWriteErrorPsychLockedRouteShadowOnly,
      enrichmentAvailable: true,  // endpoint returned 200 — gate conditions are active
    };
  } catch (err) {
    console.warn(
      `  [CANARY ENRICH] Exception enriching session ${data.sessionId}: ` +
        `${err instanceof Error ? err.message : String(err)} ` +
        `— enrichment unavailable`,
    );
    // FAIL-CLOSED: network/parse error → mark enrichment unavailable so the
    // DIAGNOSTIC_ENRICHMENT_UNAVAILABLE gate condition fires.
    return { ...data, enrichmentAvailable: false };
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

let activeManifestPath: string | null = null;
let activeManifest: Record<string, unknown> | null = null;

function updateActiveManifest(patch: Record<string, unknown>): void {
  if (!activeManifestPath || !activeManifest) return;
  Object.assign(activeManifest, patch);
  atomicWriteJson(activeManifestPath, activeManifest);
}

async function main(): Promise<void> {
  const runStartedAtMs = Date.now();
  const runStartedAt = new Date(runStartedAtMs).toISOString();
  const collectorTiming = createCollectorTimingState();
  const gitProvenance = readGitProvenance();
  if (EXPECTED_GIT_HEAD && gitProvenance.git_head !== EXPECTED_GIT_HEAD) {
    throw new Error(
      `Collector source HEAD mismatch: expected=${EXPECTED_GIT_HEAD} actual=${gitProvenance.git_head}`,
    );
  }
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

  // Verify canary fixture configuration before any HTTP calls.
  assertCanaryFixtureConfig();

  // Assert source cleanliness before any model calls — prevents collection
  // under dirty harness source from producing results with false provenance.
  assertBenchmarkSourceClean();

  // Detect outbound IP and mint bypass token BEFORE any HTTP calls —
  // must be set before the preflight so the preflight probe also carries it.
  _bypassToken = await detectBypassToken();

  await preflightCheck();

  // Verify every endpoint the collector calls actually exists on the target
  // server before burning any invite codes. Uses a one-off CSRF bootstrap
  // (not a full auth) — probe calls only need the cookie, not a session.
  const csrfForPreflight = await bootstrapCsrf(baseUrl);
  await verifyCollectorRoutes(csrfForPreflight.cookieHeader, csrfForPreflight.token);

  const manifest: Record<string, unknown> = {
    collected_at_iso: runStartedAt,
    run_started_at_iso: runStartedAt,
    fixture_set: fixtureSet,
    model: baseModel,
    provider,
    repetitions: String(repetitionsArg),
    concurrency: String(CONCURRENCY),
    fixture_schema_version: FIXTURE_SCHEMA_VERSION,
    dev_manifest_hash: DEV_MANIFEST_HASH,
    collection_protocol_version: COLLECTION_PROTOCOL_VERSION,
    git_head: gitProvenance.git_head,
    git_tree: gitProvenance.git_tree,
    git_branch: gitProvenance.git_branch,
    git_dirty: gitProvenance.git_dirty,
    source_fingerprint: gitProvenance.source_fingerprint,
    ...(EXPECTED_GIT_HEAD ? { expected_git_head: EXPECTED_GIT_HEAD } : {}),
    output_directory: path.resolve(outputDir),
    pilot_only: isPilotOnly,
    require_fresh_output: requireFreshOutput,
    collection_status: "running",
    ...(isSmokeMode ? { smoke_test: "true" } : {}),
    ...(isCanaryOnly ? { canary_only: "true" } : {}),
    ...(officialRunId ? { official_run_id: officialRunId } : {}),
  };
  const manifestPath = path.join(outputDir, "manifest.json");
  activeManifestPath = manifestPath;
  activeManifest = manifest;
  const writeManifest = (patch: Record<string, unknown> = {}): void => {
    updateActiveManifest(patch);
  };
  writeManifest();

  // ── Canary-only mode ────────────────────────────────────────────────────
  // Runs exactly the 9 OFFICIAL_CANARY_FIXTURE_IDS (1 rep each), collects
  // per-session data, asserts the canary gate, and exits.
  // This is Step 10–11 in the 21-step launch order — it must complete
  // before full collection (Step 12) is reached.
  if (isCanaryOnly) {
    console.log(
      `\n[CANARY] 9-family canary gate — running ${OFFICIAL_CANARY_FIXTURE_IDS.length} fixtures ` +
        `(1 rep each) against ${baseUrl}`,
    );
    console.log(`[CANARY] Fixture IDs: ${OFFICIAL_CANARY_FIXTURE_IDS.join(", ")}`);

    const devFixtureMap = new Map(
      DEVELOPMENT_FIXTURES.map((f) => [f.id, f]),
    );
    const canaryFixtures = OFFICIAL_CANARY_FIXTURE_IDS.map((id) => {
      const f = devFixtureMap.get(id);
      if (!f) throw new Error(`[CANARY CONFIG INVALID] Fixture "${id}" not found in DEVELOPMENT_FIXTURES`);
      return f;
    });

    const canaryHealthState: ProviderHealthState = { consecutiveFailures: 0, providerAborted: false };
    _rawGuardState = createRawRateState();

    const canarySessions: CanarySessionData[] = [];
    const canaryErrors: string[] = [];
    const cleanupAttempts: CleanupAttempt[] = [];
    const canaryLeasePool = createInviteCodeLeasePool(INVITE_CODES);
    const officialEvidenceMode = officialRunId !== null;
    const witnessFixtures = canaryFixtures.filter((fixture) => fixture.releaseEvidenceWitness === true);
    if (officialEvidenceMode && witnessFixtures.length !== 1) {
      throw new Error(`Official canary requires exactly one releaseEvidenceWitness fixture; found ${witnessFixtures.length}`);
    }
    const adminCookie = officialEvidenceMode ? await authenticateOfficialEvidenceAdmin() : null;
    let releaseEvidenceWitness: ReleaseEvidenceWitness | null = null;

    const collectCanaryFixture = async (fixture: ControlBenchmarkFixture): Promise<void> => {
      console.log(`\n[CANARY] Collecting fixture: ${fixture.id} (family=${fixture.failureFamily})`);
      let leasedCode = "";
      let collectionStartedAtMs: number | null = null;
      try {
        if (canaryHealthState.providerAborted) {
          throw new Error("provider health abort active before canary fixture dispatch");
        }
        const queueStartedAtMs = Date.now();
        leasedCode = await canaryLeasePool.acquire();
        collectorTiming.queueWaitMs += Date.now() - queueStartedAtMs;
        collectionStartedAtMs = Date.now();
        const csrf = await bootstrapCsrf(baseUrl);
        const auth = await authenticate(baseUrl, leasedCode, csrf, undefined, _bypassToken);

        const pairOutput = await collectFixturePair(
          fixture,
          auth,
          canaryHealthState,
          leasedCode,
          collectorTiming,
        );

        // Stamp official run ID if provided
        const pairOutputWithProvenance = officialRunId
          ? { ...pairOutput, official_run_id: officialRunId }
          : pairOutput;
        atomicWriteJson(
          path.join(outputDir, `${fixture.id}.json`),
          pairOutputWithProvenance,
        );

        const publicOutput =
          pairOutput.controlled_runs[0]?.output ?? "";

        // Build base canary data from pair output (includes false-premise string matching)
        let sessionData = buildCanarySessionData(pairOutput, fixture, publicOutput);

        // Enrich with admin diagnostic data — fail-closed: enrichmentAvailable=false
        // on any network/auth failure triggers DIAGNOSTIC_ENRICHMENT_UNAVAILABLE gate.
        sessionData = await enrichCanarySessionData(sessionData, auth.cookieHeader);

        canarySessions.push(sessionData);
        if (officialEvidenceMode && fixture.releaseEvidenceWitness) {
          releaseEvidenceWitness = await collectOfficialWitnessEvidence(fixture, pairOutput, auth.cookieHeader, adminCookie!);
        }
        const controlled = pairOutput.controlled_runs[0];
        if (controlled?.resonance_session_id && controlled.collector_state === "timed_out_pending") {
          cleanupAttempts.push(await stopOwnedBenchmarkSession({
            sessionId: controlled.resonance_session_id,
            reason: `official benchmark canary interrupted: ${fixture.id}`,
            baseUrl,
            post: async (url, payload) => httpPost(url, payload, 20_000, auth.cookieHeader, auth.csrfToken),
          }));
        }

        console.log(
          `  [CANARY] ${fixture.id}: sessionId=${sessionData.sessionId ?? "null"} ` +
            `pub=${sessionData.publicationState ?? "null"} ` +
            `pairMode=${sessionData.pairMode ?? "null"} ` +
            `outputLen=${sessionData.outputLength}`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        canaryErrors.push(`${fixture.id}: ${msg}`);
        console.error(`  [CANARY ERROR] ${fixture.id}: ${msg}`);
        // Push a failure record so the gate sees this fixture
        canarySessions.push({
          fixture: fixture.id,
          family: fixture.failureFamily,
          sessionId: null,
          pairMode: null,
          collectorState: "error",
          status: null,
          publicationState: null,
          publicationReasonCode: null,
          deliveryState: null,
          synthesisStatus: null,
          synthesisAttempted: null,
          synthesisStartedAt: null,
          phaseTotal: null,
          requiredPhasesPassed: null,
          requiredPhasesDegraded: null,
          requiredPhasesFailed: null,
          hasRequiredPhaseUsableOutputFalsePass: false,
          candidateInventory: null,
          selectedArtifactId: null,
          selectedArtifactSource: null,
          certificationDiagnostic: null,
          routeClassifierPrimaryModel: null,
          routeClassifierWinningModel: null,
          routeClassifierPrimaryOutcome: null,
          routeClassifierDegradedFromPrimary: null,
          adaptiveWriteErrorInputContentType: null,
          adaptiveWriteErrorPsychLockedRouteShadowOnly: null,
          ecreStatus: null,
          terminalReceiptExists: false,
          outputLength: 0,
          isCannedNoUsableAnswer: false,
          falsePremiseCorrected: null,
          route: null,
          lockedRouteFamily: null,
          enrichmentAvailable: false,
        });
      } finally {
        if (collectionStartedAtMs !== null) {
          collectorTiming.collectionActiveMs += Date.now() - collectionStartedAtMs;
        }
        canaryLeasePool.release(leasedCode);
      }
    };

    await withConcurrency(
      canaryFixtures.map((fixture) => () => collectCanaryFixture(fixture)),
      Math.min(CONCURRENCY, canaryFixtures.length),
    );

    // Write the canary session report
    const canaryReportPath = path.join(outputDir, "canary-session-report.json");
    const cleanup = {
      status: cleanupAttempts.some((attempt) => attempt.result === "failed") ? "incomplete" : "complete",
      attempts: cleanupAttempts,
    } as const;
    const officialLiveEvidence = officialEvidenceMode ? {
      evidence_role: "structural_release_evidence",
      release_evidence_witness: releaseEvidenceWitness,
      cleanup,
    } : null;
    atomicWriteJson(canaryReportPath, {
      canary_at_iso: new Date().toISOString(),
      fixture_count: canarySessions.length,
      sessions: canarySessions,
      collection_errors: canaryErrors,
      collector_timing: collectorTimingManifest(collectorTiming, runStartedAtMs),
      official_live_evidence: officialLiveEvidence,
    });
    console.log(`\n[CANARY] Per-session data written to: ${canaryReportPath}`);

    // Assert the gate — throws if any condition fails
    try {
      assertCanaryReadyForFullCollection(canarySessions);
      if (officialEvidenceMode) {
        const witnessAssessment = assessReleaseEvidenceWitness(releaseEvidenceWitness);
        const cleanupAssessment = assessCleanupSummary(cleanup);
        if (!witnessAssessment.valid || !cleanupAssessment.valid) {
          throw new Error(`[OFFICIAL LIVE EVIDENCE FAIL] ${[...witnessAssessment.errors, ...cleanupAssessment.errors].join("; ")}`);
        }
      }
      console.log(`\n[CANARY GATE PASS] All ${canarySessions.length} canary sessions passed all conditions.`);
      console.log(`[CANARY GATE PASS] Full collection is authorized. Proceed with the full 21-step launch.\n`);
    } catch (gateErr) {
      console.error(`\n${gateErr instanceof Error ? gateErr.message : String(gateErr)}`);
      console.error(
        `\n[CANARY] Fix the conditions above before re-running the full benchmark.\n` +
          `[CANARY] Inspect the canary session report at: ${canaryReportPath}\n`,
      );
      process.exit(1);
    }

    writeManifest({
      collection_status: "passed",
      completed_at_iso: new Date().toISOString(),
      collector_timing: collectorTimingManifest(collectorTiming, runStartedAtMs),
      collected_fixture_ids: canarySessions.map((session) => session.fixture),
      collected_fixture_count: canarySessions.length,
      official_live_evidence: officialLiveEvidence,
    });

    return; // Canary-only mode complete — do not proceed to full collection
  }

  // Shared health state — passed by reference into every concurrent task closure.
  // Node.js single-threaded event loop makes concurrent mutation safe here.
  const healthState: ProviderHealthState = { consecutiveFailures: 0, providerAborted: false };

  // Reset raw-call backpressure state fresh for this run so smoke-test and
  // full-run invocations never share 429 state from a previous process call.
  _rawGuardState = createRawRateState();

  // Runtime projection: warns at >90 min projected, halts at >120 min.
  // Projection only activates after the first 6 completions (2 full batches)
  // so early noise in fixture timing doesn't trigger false alarms.
  const _runTimeState: RunTimeState = createRunTimeState(fixtures.length);

  // PILOT_SIZE must be declared here — it is read synchronously inside the
  // task-building loop below (isPilotFixture = fixtureIndex < PILOT_SIZE).
  // Declaring it after the loop (as a const) creates a TDZ error at runtime.
  const PILOT_SIZE = 3;

  // The same lease rule protects full collection and the canary: one invite code
  // can own only one active controlled session at a time.
  const inviteCodeLeasePool = createInviteCodeLeasePool(INVITE_CODES);

  const tasks: Array<() => Promise<void>> = [];

  for (const fixture of fixtures) {
    // Capture the 0-based fixture index BEFORE pushing so the closure has the
    // correct value. Used to identify pilot fixtures (first PILOT_SIZE tasks).
    tasks.push(async () => {
      if (healthState.providerAborted) {
        console.warn(`  [SKIP-ABORTED] ${fixture.id} — provider health abort active`);
        return;
      }

      // Pilot fixtures count ONCE toward the total fixture set — they are NOT
      // re-collected if they already have complete output from a prior run.
      // If existing pilot output has attribution failures, the pilot gate evaluates
      // that and may abort; this surfaces real issues rather than hiding them with
      // a forced re-collection. Operators clear stale pilot files manually if needed.
      if (!isSmokeMode && shouldSkipFixture(fixture.id)) {
        if (requireFreshOutput) {
          throw new Error(
            `[FRESH OUTPUT VIOLATION] ${fixture.id} resolved to an existing completed artifact ` +
            `during a --require-fresh-output run. No fixture may be skipped or reused.`,
          );
        }
        console.log(`  [SKIP] ${fixture.id} — output already exists with ${repetitionsArg} reps`);
        return;
      }

      // Task #2730: Acquire a free invite code from the lease pool.
      // Waits if all codes are currently in use by concurrent tasks.
      // Released in the finally block after collectFixturePair completes.
      const queueStartedAtMs = Date.now();
      const taskCode = await inviteCodeLeasePool.acquire();
      collectorTiming.queueWaitMs += Date.now() - queueStartedAtMs;
      const collectionStartedAtMs = Date.now();
      try {
      // Each task creates its own CSRF state + auth — parallel tasks must NOT
      // share a single global cookie. bootstrapCsrf() + authenticate() are
      // lightweight (2 HTTP round-trips) and safe to call per-task.
      const csrf: CsrfState = await bootstrapCsrf(baseUrl);
      const auth: AuthState = await authenticate(baseUrl, taskCode, csrf, undefined, _bypassToken);

      if (isSmokeMode) {
        console.log(`[SMOKE] ✓ CSRF bootstrap and authentication succeeded.`);
        console.log(`[SMOKE] ✓ auth.sessionCookiePresent=${auth.sessionCookiePresent}`);
      }

      const _fixtureStartMs = Date.now();
        const pairOutput = await collectFixturePair(
          fixture,
          auth,
          healthState,
          taskCode,
          collectorTiming,
        );

      // Runtime projection: update after each fixture for informational tracking.
      // Projection is NEVER a reason to abort — only genuine provider failures
      // (consecutive pub=failed) abort collection via healthState.providerAborted.
      // Skip in smoke mode (single fixture — projection is meaningless).
      if (!isSmokeMode) {
        const _proj = recordFixtureCompletion(
          _runTimeState,
          Date.now() - _fixtureStartMs,
          CONCURRENCY,
          healthState,
        );
        if (_proj.warned) {
          console.warn(
            `[PROJECTION WARN] Avg: ${_proj.avgFixtureSec}s/fixture. Projected: ~${_proj.projectedMinutes} min ` +
            `(informational — run will continue regardless; concurrency=${CONCURRENCY}, fixtures=${fixtures.length})`,
          );
        }
        // _proj.halted is always false — projection never sets providerAborted.
      }

      // Task #2653 — stamp official_run_id directly onto every pair artifact
      // (not just the manifest) so per-artifact provenance can be verified.
      const pairOutputWithProvenance = {
        ...pairOutput,
        ...(officialRunId ? { official_run_id: officialRunId } : {}),
        collection_provenance: {
          git_head: gitProvenance.git_head,
          git_tree: gitProvenance.git_tree,
          git_branch: gitProvenance.git_branch,
          git_dirty: gitProvenance.git_dirty,
          source_fingerprint: gitProvenance.source_fingerprint,
          fresh_collection_required: requireFreshOutput,
          resumed_or_reused: false,
          output_directory: path.resolve(outputDir),
        },
      };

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
        const fixtureTotalSec = Math.round((Date.now() - _fixtureStartMs) / 1000);
        console.log(
          `  [SAVED] ${fixture.id} → pair_mode=${pairOutput.pair_mode} ` +
          `raw_valid=${rawValidCount}/${repetitionsArg} ` +
          `ctrl_valid=${ctrlValidCount}/${repetitionsArg} ` +
          `fixture_total=${fixtureTotalSec}s`,
        );
      }
      } finally {
        // Return the invite code to the pool for the next fixture to claim.
        collectorTiming.collectionActiveMs += Date.now() - collectionStartedAtMs;
        inviteCodeLeasePool.release(taskCode);
      }
    });
  }

  // ── Pilot wave (cost-protection gate) ─────────────────────────────────────
  // In non-smoke mode with more than 3 fixtures, the first 3 tasks run as a
  // "pilot wave" before the remaining fixtures.  If the pilot detects provider
  // degradation, model attribution failure, or sustained raw-arm 429 storms
  // we abort before spending quota on the full batch.
  //
  // This is purely a pre-flight check: if the pilot passes the remaining tasks
  // run as normal.  Smoke mode, small fixture sets, and --skip-all cases bypass
  // the pilot entirely (tasks.length ≤ 3 → pilot IS the full run anyway).
  // (PILOT_SIZE is declared above the task-building loop to avoid TDZ.)
  const usePilotGate = !isSmokeMode && tasks.length > PILOT_SIZE;

  let pilotTaskResults: (void | Error)[] = [];
  if (usePilotGate) {
    const pilotTasks = tasks.slice(0, PILOT_SIZE);
    console.log(`\n[PILOT] Running ${PILOT_SIZE}-fixture pilot wave (cost-protection gate) before ${tasks.length - PILOT_SIZE} remaining fixtures...`);
    pilotTaskResults = await withConcurrency(pilotTasks, Math.min(PILOT_SIZE, CONCURRENCY));

    // Build PilotWaveRun summaries from the written output files.
    const pilotWaveRuns: PilotWaveRun[] = [];
    for (const fixture of fixtures.slice(0, PILOT_SIZE)) {
      const outPath = path.join(outputDir, `${fixture.id}.json`);
      try {
        const data = JSON.parse(fs.readFileSync(outPath, "utf8")) as {
          pair_mode?: string;
          controlled_runs?: Array<{ valid?: boolean; publication_state?: string; collection_error?: string }>;
          raw_runs?: Array<{ collection_error?: string }>;
        };
        const ctrl = data.controlled_runs?.[0];
        const rawHad429 = data.raw_runs?.some((r) =>
          typeof r.collection_error === "string" &&
          (/429|too many requests/i.test(r.collection_error) || /rate.?limit/i.test(r.collection_error)),
        ) ?? false;
        // D1 fix: populate collector_state from controlled run's collection_error.
        // Timeout patterns: "timeout", "timed out", "exceeded maximum runtime", "WATCHDOG".
        // This is the canonical signal that a session stalled rather than completing.
        const _ctrlError = ctrl?.collection_error ?? "";
        const _ctrlIsTimeout =
          typeof _ctrlError === "string" && _ctrlError.length > 0 &&
          (/timeout|timed.?out|exceeded.*runtime|WATCHDOG/i.test(_ctrlError));
        const _ctrlIsError =
          typeof _ctrlError === "string" && _ctrlError.length > 0 && !_ctrlIsTimeout;
        const _collectorState: "ok" | "timeout" | "error" =
          _ctrlIsTimeout ? "timeout" : _ctrlIsError ? "error" : "ok";
        pilotWaveRuns.push({
          fixture_id: fixture.id,
          controlled_valid: ctrl?.valid ?? false,
          controlled_publication_state: ctrl?.publication_state ?? null,
          pair_mode: data.pair_mode ?? "invalid_model_attribution",
          had_429_in_raw: rawHad429,
          collector_state: _collectorState,
        });
      } catch (_readErr) {
        // Output missing — treat as full failure; collector never completed.
        pilotWaveRuns.push({
          fixture_id: fixture.id,
          controlled_valid: false,
          controlled_publication_state: "failed",
          pair_mode: "invalid_model_attribution",
          had_429_in_raw: false,
          collector_state: "error",
        });
      }
    }

    const gateResult = evaluatePilotGate(pilotWaveRuns);
    if (!gateResult.pass) {
      console.error(`\n[PILOT GATE FAIL] ${gateResult.reason}`);
      for (const issue of gateResult.issues) {
        console.error(`  ✗ ${issue}`);
      }
      console.error(`\n[PILOT GATE FAIL] Aborting — fix the issues above before running the full benchmark.\n`);
      console.error(`[PILOT GATE FAIL] Re-run with --smoke to debug a single fixture in isolation.\n`);
      process.exit(1);
    }

    const validCount = pilotWaveRuns.filter((r) => r.controlled_valid).length;
    const withheldCount = pilotWaveRuns.filter((r) =>
      r.controlled_publication_state?.includes("withheld"),
    ).length;
    console.log(`[PILOT GATE PASS] ${validCount}/${PILOT_SIZE} valid, ${withheldCount}/${PILOT_SIZE} withheld. Proceeding with ${tasks.length - PILOT_SIZE} remaining fixtures.\n`);

    // --pilot-only: stop here after the gate passes — do not run the remaining
    // fixtures. Used for no-spend smoke validation before the full official run.
    if (isPilotOnly) {
      const collectedFixtureIds = fixtures.slice(0, PILOT_SIZE).map((fixture) => fixture.id);
      writeManifest({
        collection_status: "passed",
        completed_at_iso: new Date().toISOString(),
        collected_fixture_ids: collectedFixtureIds,
        collected_fixture_count: collectedFixtureIds.length,
        skipped_fixture_count: 0,
        pilot_gate_passed: true,
      });
      console.log(`[PILOT-ONLY] Gate passed. Stopping after pilot wave (${PILOT_SIZE} fixtures).`);
      console.log(`[PILOT-ONLY] Output written to: ${outputDir}`);
      console.log(`[PILOT-ONLY] Run the full benchmark without --pilot-only to proceed with all ${tasks.length} fixtures.`);
      return;
    }
  }

  // ── Main run ──────────────────────────────────────────────────────────────
  const mainTasks = usePilotGate ? tasks.slice(PILOT_SIZE) : tasks;
  const mainResults = await withConcurrency(mainTasks, CONCURRENCY);
  const results = [...pilotTaskResults, ...mainResults];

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
    // Count by unique fixture IDs: a fixture is complete when its output file exists
    // with the expected rep count and no pending (timed_out_pending) runs.
    const completed = fixtures.filter((f) => shouldSkipFixture(f.id)).length;
    // Also report fixtures that have output files but may be partial (e.g. withheld-only reps)
    const anyOutput = fixtures.filter((f) =>
      fs.existsSync(path.join(outputDir, `${f.id}.json`)),
    ).length;
    console.log(
      `[COLLECT] Done. ${completed}/${fixtures.length} fixture pairs complete` +
      (anyOutput !== completed ? ` (${anyOutput} have output files)` : "") +
      ` — written to ${outputDir}`,
    );
  }


  writeManifest({
    collection_status: "passed",
    completed_at_iso: new Date().toISOString(),
    collector_timing: collectorTimingManifest(collectorTiming, runStartedAtMs),
    collected_fixture_ids: fixtures
      .filter((fixture) => fs.existsSync(path.join(outputDir, `${fixture.id}.json`)))
      .map((fixture) => fixture.id),
    collected_fixture_count: fixtures.filter((fixture) =>
      fs.existsSync(path.join(outputDir, `${fixture.id}.json`)),
    ).length,
  });
}

main().catch((err) => {
  const message = err instanceof Error ? err.stack ?? err.message : String(err);
  try {
    updateActiveManifest({
      collection_status: "failed",
      completed_at_iso: new Date().toISOString(),
      fatal_error: message,
    });
  } catch (manifestError) {
    console.error("[MANIFEST FAILURE]", manifestError);
  }
  console.error("[FATAL]", err);
  process.exit(1);
});
