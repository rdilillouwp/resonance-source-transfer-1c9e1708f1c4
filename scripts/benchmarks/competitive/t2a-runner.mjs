/**
 * T2-A benchmark runner — avoids needing a long-lived process.
 *
 * Committed, auditable copy. This file is byte-identical in logic to the
 * working copy at `.local/t2a-runner.mjs` (the actual copy invoked during
 * the live 45-session run — `.local/` is excluded by the system-level
 * `/etc/.gitignore` and cannot be committed, per the precedent documented in
 * this repo's own `.gitignore` for the ADES patent project). This tracked
 * copy exists so the rebuild required by Task #2246 — full 15-fixture
 * coverage plus the hard scope validator — is reviewable and reproducible
 * from git history, independent of the untracked working copy. State files
 * and outputs it produces still live under `.local/` / `benchmarks/` as
 * before.
 *
 * Replaces the blocking modeT2ABatch() in collect-track2.ts.
 * Each phase exits quickly; sessions run on the server between invocations.
 *
 * Rebuilt for Task #2246 — the prior version hardcoded only 5 of the 15
 * required T2-A fixtures. This version loads the FULL fixture list directly
 * from source (scripts/benchmarks/competitive/fixtures-track2.ts +
 * fixtures.ts) instead of a copy-pasted subset, so it always tracks the real
 * fixture set on disk. Because the fixture source is TypeScript, this file
 * MUST be run via `tsx`, not plain `node`.
 *
 * Usage:
 *   npx tsx scripts/benchmarks/competitive/t2a-runner.mjs create   — dispatches sessions in batches, saves state
 *   npx tsx scripts/benchmarks/competitive/t2a-runner.mjs poll     — checks pending sessions, writes terminal outputs
 *   npx tsx scripts/benchmarks/competitive/t2a-runner.mjs salvage  — re-runs throttle-degraded runs SOLO (concurrency 1) to replace envelopes
 *   npx tsx scripts/benchmarks/competitive/t2a-runner.mjs status   — prints current state summary
 *   npx tsx scripts/benchmarks/competitive/t2a-runner.mjs validate — runs the independent scope validator
 *
 * Fixtures: ALL 15 T2_PILOT_FIXTURE_IDS from fixtures-track2.ts (3 per domain × 5 domains) × 3 runs = 45 sessions
 * Invite codes: BENCH-B1, BENCH-B2, BENCH-B3, BENCH-B4 (round-robin)
 * Output dir: benchmarks/competitive/track2/task-2246/t2a/
 * State file: .local/t2a-state.json
 */

import http from "http";
import https from "https";
import fs from "fs";
import path from "path";
import { T2_PILOT_FIXTURE_IDS } from "./fixtures-track2.ts";
import { getFixtureById } from "./fixtures.ts";
import { runScopeValidator, REQUIRED_RUNS_PER_FIXTURE } from "./t2a-scope-validator.mjs";

const BASE_URL = "http://localhost:5000";
const STATE_FILE = ".local/t2a-state.json";
const OUTPUT_BASE = "benchmarks/competitive/track2/task-2246/t2a";
const BYPASS_TOKEN = process.env.VALIDATION_BYPASS_TOKEN ?? "";
const INVITE_CODES = ["BENCH-B1", "BENCH-B2", "BENCH-B3", "BENCH-B4"];
const COMMIT_HASH = "42ea12f2";
const BENCHMARK_VERSION = "1.0.0";

// ── Fixtures: loaded from source, not hardcoded ─────────────────────────────
// T2_PILOT_FIXTURE_IDS is the authoritative 15-fixture list (3 per domain × 5
// domains). Prompts/domains are resolved from COMPETITIVE_FIXTURES via
// getFixtureById — this file never copy-pastes fixture prompt text.
const FIXTURES = T2_PILOT_FIXTURE_IDS.map((id) => {
  const f = getFixtureById(id);
  if (!f) throw new Error(`Fixture ${id} listed in T2_PILOT_FIXTURE_IDS but missing from COMPETITIVE_FIXTURES`);
  return { id: f.id, domain: f.domain, prompt: f.prompt };
});

if (FIXTURES.length !== 15) {
  throw new Error(`Expected 15 T2-A pilot fixtures from source, found ${FIXTURES.length}. Refusing to run with a mismatched fixture set.`);
}

const RUNS = [1, 2, 3];

// All 45 tasks: each is { fixtureId, domain, prompt, run, inviteCode }
const TASKS = [];
let codeIdx = 0;
for (const f of FIXTURES) {
  for (const run of RUNS) {
    TASKS.push({ fixtureId: f.id, domain: f.domain, prompt: f.prompt, run, inviteCode: INVITE_CODES[codeIdx % INVITE_CODES.length] });
    codeIdx++;
  }
}

const TERMINAL_STATUSES = new Set(["completed","failed","hardlocked","hardlocked_reviewable","completed_with_errors","knowledge_gap"]);

// ── Batching constants ─────────────────────────────────────────────────────────
// T2A concurrency constraint: the 8-slot server queue saturates under concurrent
// heavy sessions and trips the managed provider's per-minute rate limit (429),
// which truncates synthesis into a canned "no usable answer body" envelope. A batch
// of 5 was observed to can ~47% of runs; default kept conservative but raised
// slightly from the 5-fixture pilot (2) since the full run has 3x the volume.
// Batching creates sessions in groups of BATCH_SIZE and waits for each group to
// reach terminal status before dispatching the next. Override per-run with
// T2A_BATCH_SIZE.
const BATCH_SIZE = Math.max(1, Number(process.env.T2A_BATCH_SIZE ?? 3));
// A throttle-degraded run is re-run SOLO (concurrency 1) up to this many times
// before being declared a genuine (non-throttle) failure. Override with
// T2A_MAX_SALVAGE_ATTEMPTS.
const MAX_SALVAGE_ATTEMPTS = Math.max(1, Number(process.env.T2A_MAX_SALVAGE_ATTEMPTS ?? 2));
// Hard-stop fraction: if ≥ this fraction of a completed batch is canned
// (completed_with_errors), abort remaining batches to avoid burning invite codes.
const CANNED_STOP_FRACTION = 0.60;
// Between-poll sleep when waiting for a batch to complete.
const BATCH_POLL_INTERVAL_MS = 30_000;
// Maximum poll rounds per batch before giving up and moving on (~20 min at 30s/round).
const BATCH_POLL_MAX_ROUNDS = 40;

// ── HTTP helpers ───────────────────────────────────────────────────────────────

function httpPostOnce(url, body, headers = {}, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body);
    const urlObj = new URL(url);
    const mod = urlObj.protocol === "https:" ? https : http;
    const req = mod.request({
      hostname: urlObj.hostname, port: urlObj.port || 80,
      path: urlObj.pathname + urlObj.search, method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(bodyStr), ...headers },
      timeout: timeoutMs,
    }, res => {
      let d = ""; res.on("data", c => d += c); res.on("end", () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(d), rawCookies: res.headers["set-cookie"] ?? [], headers: res.headers }); }
        catch { resolve({ status: res.statusCode, body: d, rawCookies: [], headers: res.headers }); }
      });
    });
    req.on("timeout", () => { req.destroy(new Error(`POST ${url} timed out after ${timeoutMs}ms`)); });
    req.on("error", reject); req.write(bodyStr); req.end();
  });
}

function httpGetOnce(url, headers = {}, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const mod = urlObj.protocol === "https:" ? https : http;
    const req = mod.request({
      hostname: urlObj.hostname, port: urlObj.port || 80,
      path: urlObj.pathname + urlObj.search, method: "GET",
      headers,
      timeout: timeoutMs,
    }, res => {
      let d = ""; res.on("data", c => d += c); res.on("end", () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(d), rawCookies: res.headers["set-cookie"] ?? [], headers: res.headers }); }
        catch { resolve({ status: res.statusCode, body: d, rawCookies: [], headers: res.headers }); }
      });
    });
    req.on("timeout", () => { req.destroy(new Error(`GET ${url} timed out after ${timeoutMs}ms`)); });
    req.on("error", reject); req.end();
  });
}

// ── Rate-limit (429) retry ───────────────────────────────────────────────────
// Our own server enforces anti-abuse rate limits on public endpoints and
// returns HTTP 429 with a `Retry-After` header when a client (this runner
// included) sends requests too fast (see `setRateLimitHeaders` in
// server/routes.ts). Previously any 429 propagated straight to the caller and
// was recorded as a genuine create/poll failure. httpPost/httpGet now retry
// the exact same request automatically: honor `Retry-After` when the server
// provides it, otherwise back off exponentially starting short and roughly
// doubling each attempt, capped at MAX_429_RETRIES attempts before returning
// the 429 response as-is so existing failure handling takes over. This is
// independent of and does not alter BATCH_SIZE throttling, isThrottleEnvelope
// detection, or the salvage/solo-rerun flow — those operate on completed
// session content, not on the HTTP transport layer.
const MAX_429_RETRIES = Math.max(0, Number(process.env.T2A_MAX_429_RETRIES ?? 5));
const RATE_LIMIT_BACKOFF_BASE_MS = 2_000;
const RATE_LIMIT_BACKOFF_MAX_MS = 30_000;

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

// Parses a `Retry-After` response header (seconds, per RFC 7231) into ms.
// Returns null when absent/unparseable so the caller falls back to backoff.
function retryAfterMs(headers) {
  const raw = headers?.["retry-after"];
  if (raw === undefined || raw === null) return null;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return seconds * 1000;
}

async function withRateLimitRetry(sendOnce, label) {
  let attempt = 0;
  for (;;) {
    const res = await sendOnce();
    if (res.status !== 429 || attempt >= MAX_429_RETRIES) return res;
    attempt++;
    const waitMs = retryAfterMs(res.headers) ?? Math.min(RATE_LIMIT_BACKOFF_BASE_MS * 2 ** (attempt - 1), RATE_LIMIT_BACKOFF_MAX_MS);
    console.warn(`    [429] ${label} — rate-limited, retrying in ${Math.round(waitMs / 1000)}s (attempt ${attempt}/${MAX_429_RETRIES})...`);
    await sleep(waitMs);
  }
}

function httpPost(url, body, headers = {}, timeoutMs = 30000) {
  return withRateLimitRetry(() => httpPostOnce(url, body, headers, timeoutMs), url);
}

function httpGet(url, headers = {}, timeoutMs = 45000) {
  return withRateLimitRetry(() => httpGetOnce(url, headers, timeoutMs), url);
}

const CSRF_COOKIE_NAME = "resonance_csrf";

async function bootstrapCsrf() {
  const r = await httpGet(`${BASE_URL}/healthz/live`, BYPASS_TOKEN ? { "x-validation-bypass": BYPASS_TOKEN } : {});
  for (const cookieStr of r.rawCookies) {
    const match = cookieStr.match(new RegExp(`^${CSRF_COOKIE_NAME}=([^;]+)`));
    if (match) {
      const token = match[1];
      return { token, cookieHeader: `${CSRF_COOKIE_NAME}=${token}` };
    }
  }
  throw new Error(`CSRF bootstrap failed — no ${CSRF_COOKIE_NAME} cookie. Cookies: ${JSON.stringify(r.rawCookies)}`);
}

// ── State helpers ──────────────────────────────────────────────────────────────

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); }
  catch { return null; }
}

function saveState(state) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function outputPath(fixtureId, run) {
  return path.join(OUTPUT_BASE, `${fixtureId}--run-${run}.json`);
}

function taskKey(fixtureId, run) {
  return `${fixtureId}-r${run}`;
}

// True ⇔ the collected body is the canned infra-failure envelope produced when
// synthesis yields no usable body (mirrors shared/source-precedence.ts
// CANNED_NO_USABLE_ANSWER_* fragments). This is a throttle/infra artifact, NOT a
// genuine epistemic withhold: a genuine withhold reasons about the question and
// never says "the run did not produce a usable answer body" / "successful re-run".
function isThrottleEnvelope(text) {
  if (typeof text !== "string") return true;
  const t = text.trim().toLowerCase();
  if (t.length < 40) return true; // empty / truncated body
  if (t.includes("the run did not produce a usable answer body")) return true;
  if (t.includes("i can't release a reliable answer") && t.includes("successful re-run")) return true;
  return false;
}

// ── Batch wait helper ──────────────────────────────────────────────────────────

/**
 * Polls status for every session in batchSessions until all reach a terminal
 * state or BATCH_POLL_MAX_ROUNDS is exhausted.
 *
 * Mutates sess.status in place when a terminal state is detected.
 * bypassH should be { "x-validation-bypass": token } or {}.
 */
async function waitForBatchTerminal(batchSessions, bypassH) {
  for (let round = 0; round < BATCH_POLL_MAX_ROUNDS; round++) {
    const pending = batchSessions.filter(s => s.status === "in_progress" && s.sessionId);
    if (pending.length === 0) return;

    await Promise.all(pending.map(async sess => {
      try {
        const r = await httpGet(
          `${BASE_URL}/api/public/status/${sess.sessionId}`,
          { "Cookie": sess.sessionCookie, ...bypassH }
        );
        const st = r.body?.status ?? r.body?.sessionStatus ?? "";
        if (TERMINAL_STATUSES.has(st)) {
          sess.status = st;
          console.log(`    [TERMINAL] ${sess.fixtureId} run-${sess.run} → ${st}`);
        }
      } catch {
        // transient network error — will retry next round
      }
    }));

    const stillPending = batchSessions.filter(s => s.status === "in_progress").length;
    if (stillPending === 0) return;

    const nextRound = round + 1;
    if (nextRound < BATCH_POLL_MAX_ROUNDS) {
      console.log(`    [BATCH-WAIT] ${stillPending} in-progress — sleeping ${BATCH_POLL_INTERVAL_MS / 1000}s (round ${nextRound}/${BATCH_POLL_MAX_ROUNDS})...`);
      await new Promise(r => setTimeout(r, BATCH_POLL_INTERVAL_MS));
    }
  }
  console.warn(`    [BATCH-WAIT] Max rounds (${BATCH_POLL_MAX_ROUNDS}) reached — proceeding to next batch anyway.`);
}

// ── Session create helper ──────────────────────────────────────────────────────

async function createOneSession(task, bypassH) {
  const csrf = await bootstrapCsrf();

  const redeemR = await httpPost(
    `${BASE_URL}/api/public/invite/redeem`,
    { code: task.inviteCode, termsAccepted: true },
    { "Cookie": csrf.cookieHeader, "x-csrf-token": csrf.token, ...bypassH }
  );
  if (typeof redeemR.body?.token !== "string") {
    throw new Error(`Redeem failed (${task.inviteCode}): ${JSON.stringify(redeemR.body).slice(0, 200)}`);
  }
  const sessionToken = redeemR.body.token;
  const sessionCookie = `${csrf.cookieHeader}; resonance_session=${sessionToken}`;

  const runR = await httpPost(
    `${BASE_URL}/api/public/run`,
    { input: task.prompt, executionMode: "analyze" },
    { "Cookie": sessionCookie, "x-csrf-token": csrf.token, ...bypassH }
  );
  if (typeof runR.body?.sessionId !== "number") {
    throw new Error(`Run failed: ${JSON.stringify(runR.body).slice(0, 200)}`);
  }
  const sessionId = runR.body.sessionId;

  // fire-and-forget auto-run
  httpPost(
    `${BASE_URL}/api/public/sessions/${sessionId}/auto-run`, {},
    { "Cookie": sessionCookie, "x-csrf-token": csrf.token, ...bypassH }
  ).catch(() => {});

  return { sessionId, sessionCookie, csrfToken: csrf.token };
}

// ── PHASE: create ─────────────────────────────────────────────────────────────

async function phaseCreate() {
  console.log("=== Phase: CREATE (T2-A, full 15-fixture scope) ===");
  console.log(`Fixtures (${FIXTURES.length}): ${FIXTURES.map(f => f.id).join(", ")}`);
  console.log(`Runs per fixture: ${REQUIRED_RUNS_PER_FIXTURE} — total required sessions: ${TASKS.length}`);
  console.log(`Invite codes: ${INVITE_CODES.join(", ")}`);
  console.log(`Batch size: ${BATCH_SIZE} concurrent sessions max`);

  fs.mkdirSync(OUTPUT_BASE, { recursive: true });

  const existing = loadState();
  const state = existing?.sessions ? existing : { createdAt: new Date().toISOString(), sessions: [] };
  const trackedKeys = new Set(state.sessions.map(s => taskKey(s.fixtureId, s.run)));

  const bypassH = BYPASS_TOKEN ? { "x-validation-bypass": BYPASS_TOKEN } : {};

  // ── Concurrency guard ──────────────────────────────────────────────────────
  // Never create new sessions while any sessions are still in_progress.
  // The server queue saturates above ~5 concurrent sessions. Wait for poll
  // to drain in_progress sessions before creating the next batch.
  const inProgressCount = state.sessions.filter(s => s.status === "in_progress").length;
  if (inProgressCount > 0) {
    console.log(`\n  [GUARD] ${inProgressCount} session(s) still in_progress — cannot create new sessions yet.`);
    console.log(`  [GUARD] Run 'npx tsx scripts/benchmarks/competitive/t2a-runner.mjs poll' to collect completed sessions,`);
    console.log(`  [GUARD] then re-run 'create' to dispatch the next batch.\n`);
    phaseStatus();
    return;
  }

  // Collect tasks that still need to be created (not yet tracked, no output file)
  const pendingTasks = [];
  for (const task of TASKS) {
    const key = taskKey(task.fixtureId, task.run);
    if (trackedKeys.has(key)) {
      const tracked = state.sessions.find(s => taskKey(s.fixtureId, s.run) === key);
      if (!tracked?.outputWritten) {
        console.log(`  [SKIP] ${task.fixtureId} run-${task.run} — tracked (status=${tracked?.status})`);
      }
      continue;
    }
    const outPath = outputPath(task.fixtureId, task.run);
    if (fs.existsSync(outPath)) {
      console.log(`  [SKIP] ${task.fixtureId} run-${task.run} — output file already exists`);
      state.sessions.push({ fixtureId: task.fixtureId, run: task.run, domain: task.domain, status: "already_collected", outputWritten: true });
      saveState(state);
      continue;
    }
    pendingTasks.push(task);
  }

  if (pendingTasks.length === 0) {
    console.log("\nAll sessions already tracked or collected. Run 'poll' to collect any pending outputs.");
    return;
  }

  // Take one batch of up to BATCH_SIZE from pendingTasks
  const batch = pendingTasks.slice(0, BATCH_SIZE);
  const remaining = pendingTasks.length - batch.length;
  console.log(`\nCreating batch of ${batch.length} session(s) (${remaining} more pending after this batch).\n`);

  // Throttle-contamination check: warn if a high fraction of prior terminal
  // sessions came back as throttle envelopes (degraded / genuinely_failed), which
  // signals provider saturation. NOTE: a `completed_with_errors` terminal status is
  // NORMAL here and does NOT imply a canned envelope — a session can finish
  // completed_with_errors yet still deliver a genuine advisory body. Only bodies
  // flagged by isThrottleEnvelope (recorded as degraded / genuinely_failed) count
  // as contamination.
  const priorTerminal = state.sessions.filter(s => TERMINAL_STATUSES.has(s.status) || s.status === "genuinely_failed");
  const priorThrottled = priorTerminal.filter(s => (s.degraded && !s.outputWritten) || s.status === "genuinely_failed");
  if (priorTerminal.length >= 3) {
    const throttledFraction = priorThrottled.length / priorTerminal.length;
    if (throttledFraction >= CANNED_STOP_FRACTION) {
      console.warn(`  [WARN] Prior throttle-envelope rate ${(throttledFraction * 100).toFixed(0)}% ≥ ${CANNED_STOP_FRACTION * 100}% — investigate provider throttling before continuing.`);
      console.warn(`  [WARN] Proceeding anyway (override with 'create' after investigation).\n`);
    }
  }

  for (const task of batch) {
    const label = `${task.fixtureId} run-${task.run}`;
    process.stdout.write(`  [CREATE] ${label} (${task.inviteCode}) ... `);

    try {
      const { sessionId, sessionCookie, csrfToken } = await createOneSession(task, bypassH);
      console.log(`sessionId=${sessionId}`);
      state.sessions.push({
        fixtureId: task.fixtureId, run: task.run, domain: task.domain,
        prompt: task.prompt.slice(0, 80),
        inviteCode: task.inviteCode, sessionId, sessionCookie, csrfToken,
        status: "in_progress", outputWritten: false, degraded: false, salvageAttempts: 0,
        startedAt: new Date().toISOString(),
      });
      saveState(state);
    } catch (err) {
      console.log(`ERROR: ${err.message}`);
      state.sessions.push({ fixtureId: task.fixtureId, run: task.run, domain: task.domain, status: "create_failed", error: err.message, outputWritten: false });
      saveState(state);
    }

    // Small delay between creates to avoid hammering the server
    await new Promise(r => setTimeout(r, 200));
  }

  const created = state.sessions.filter(s => s.status === "in_progress").length;
  const failed = state.sessions.filter(s => s.status === "create_failed").length;
  console.log(`\nBatch dispatched: ${created} in_progress, ${failed} create errors.`);
  console.log(`Wait ~15-30 min for sessions to complete, then run:`);
  console.log(`  npx tsx scripts/benchmarks/competitive/t2a-runner.mjs poll`);
  if (remaining > 0) {
    console.log(`  npx tsx scripts/benchmarks/competitive/t2a-runner.mjs create  (for the next ${remaining} session(s))`);
  } else {
    console.log(`All ${TASKS.length} sessions dispatched. Poll to collect outputs.`);
  }
}

// ── PHASE: poll ───────────────────────────────────────────────────────────────

async function phasePoll() {
  const state = loadState();
  if (!state) { console.error("No state file. Run 'create' first."); process.exit(1); }

  const bypassH = BYPASS_TOKEN ? { "x-validation-bypass": BYPASS_TOKEN } : {};
  let anyPending = false;
  let newlyDone = 0;

  console.log("=== Phase: POLL (T2-A) ===");

  for (const sess of state.sessions) {
    if (sess.outputWritten || sess.status === "already_collected" || sess.status === "create_failed" || sess.status === "genuinely_failed") continue;

    const label = `${sess.fixtureId} run-${sess.run}`;
    process.stdout.write(`  [POLL] ${label} (sessionId=${sess.sessionId}) ... `);

    try {
      const statusR = await httpGet(
        `${BASE_URL}/api/public/status/${sess.sessionId}`,
        { "Cookie": sess.sessionCookie, ...bypassH }
      );
      const st = statusR.body?.status ?? statusR.body?.sessionStatus ?? "";
      console.log(`status=${st}`);

      if (TERMINAL_STATUSES.has(st)) {
        sess.status = st;
        // Wait briefly for finalization to write publication_state
        await new Promise(r => setTimeout(r, 8000));

        const pubR = await httpGet(
          `${BASE_URL}/api/sessions/${sess.sessionId}/public-response`,
          { "Cookie": sess.sessionCookie, ...bypassH }
        );
        const pubResp = pubR.body;

        const canonicalOutput =
          (typeof pubResp?.publicResponse?.answer === "string" && pubResp.publicResponse.answer.length > 0)
            ? pubResp.publicResponse.answer
            : (typeof pubResp?.synthesizedOutput === "string" && pubResp.synthesizedOutput.length > 0)
              ? pubResp.synthesizedOutput
              : (typeof pubResp?.finalPublicAnswer === "string" && pubResp.finalPublicAnswer.length > 0)
                ? pubResp.finalPublicAnswer
                : "";

        if (isThrottleEnvelope(canonicalOutput)) {
          // Throttle/infra artifact — do NOT write it (would poison scoring).
          // Leave it uncollected so 'salvage' can re-run this run solo.
          sess.degraded = true;
          console.log(`    → ⚠ THROTTLE ENVELOPE (${canonicalOutput.length} chars) — not written; run 'salvage' to re-run solo`);
          continue;
        }

        const renderedOutput = canonicalOutput;
        const publicationState = typeof pubResp?.publicationState === "string" ? pubResp.publicationState
          : typeof statusR.body?.publicationState === "string" ? statusR.body.publicationState : null;
        const routeFamily = typeof pubResp?.routeFamily === "string" ? pubResp.routeFamily
          : typeof statusR.body?.routeFamily === "string" ? statusR.body.routeFamily : null;

        // T2ARunOutput format (matches T2ResonanceRun + run field + T2InstrumentationFields)
        const record = {
          fixture_id: sess.fixtureId,
          prompt_id: sess.fixtureId,
          run: sess.run,
          output: canonicalOutput,
          canonicalOutput,
          renderedOutput,
          model_version: COMMIT_HASH,
          sessionId: sess.sessionId,
          runId: null,
          publicationState,
          routeFamily,
          duration_ms: Date.now() - new Date(sess.startedAt).getTime(),
          collected_at_iso: new Date().toISOString(),
          commit_hash: COMMIT_HASH,
          // T2InstrumentationFields — only surface-accessible fields populated
          blockerCode: typeof statusR.body?.withholdReasonCode === "string" ? statusR.body.withholdReasonCode
            : typeof statusR.body?.publicationReasonCode === "string" ? statusR.body.publicationReasonCode : null,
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
          benchmarkVersion: BENCHMARK_VERSION,
        };

        fs.writeFileSync(outputPath(sess.fixtureId, sess.run), JSON.stringify(record, null, 2));
        sess.outputWritten = true;
        sess.degraded = false;
        newlyDone++;
        console.log(`    → written (${canonicalOutput.length} chars, pub=${publicationState}, route=${routeFamily})`);
      } else {
        anyPending = true;
      }
    } catch (err) {
      console.log(`poll error: ${err.message}`);
      anyPending = true;
    }
  }

  saveState(state);

  const done = state.sessions.filter(s => s.outputWritten).length;
  const total = TASKS.length;
  const createFailed = state.sessions.filter(s => s.status === "create_failed").length;
  const genuinelyFailed = state.sessions.filter(s => s.status === "genuinely_failed").length;
  const degraded = state.sessions.filter(s => s.degraded && !s.outputWritten).length;
  console.log(`\n${done}/${total} outputs collected (${newlyDone} new this poll, ${createFailed} create failures${degraded > 0 ? `, ${degraded} throttle-degraded` : ""}).`);

  if (anyPending) {
    console.log("Still pending — run poll again in ~2-3 minutes.");
  } else if (degraded > 0) {
    console.log(`⚠ ${degraded} run(s) came back as throttle envelopes (not genuine answers).`);
    console.log("   Run 'npx tsx scripts/benchmarks/competitive/t2a-runner.mjs salvage' to re-run them SOLO, then poll again.");
  } else if (done + createFailed + genuinelyFailed >= total) {
    console.log("All sessions accounted for! Running independent scope validator before declaring completion...\n");
    const result = runScopeValidator({ outputBase: OUTPUT_BASE });
    if (result.ok) {
      console.log("✓ SCOPE VALIDATOR PASSED — 45/45 sessions on disk, matches source fixture list exactly.");
      printConsistencyReport(state);
    } else {
      console.error("✗ SCOPE VALIDATOR FAILED — refusing to declare this run complete. See mismatch details above.");
      process.exitCode = 1;
    }
  }
}

// ── Consistency check ──────────────────────────────────────────────────────────

function printConsistencyReport(state) {
  console.log("\n=== T2-A Consistency Report ===");
  for (const f of FIXTURES) {
    const runs = state.sessions.filter(s => s.fixtureId === f.id && s.outputWritten);
    if (runs.length === 0) { console.log(`  ${f.id}: no runs collected`); continue; }
    const pubStates = runs.map(s => {
      try {
        const rec = JSON.parse(fs.readFileSync(outputPath(s.fixtureId, s.run), "utf8"));
        return rec.publicationState ?? "null";
      } catch { return "error"; }
    });
    const unique = [...new Set(pubStates)];
    const consistent = unique.length === 1;
    console.log(`  ${f.id.padEnd(10)}: ${runs.length}/3 runs | pub_states=[${pubStates.join(", ")}] | ${consistent ? "✓ CONSISTENT" : "✗ INCONSISTENT"}`);
  }
}

// ── PHASE: status ──────────────────────────────────────────────────────────────

function phaseStatus() {
  const state = loadState();
  if (!state) { console.log("No state file. Run 'create' first."); return; }
  console.log(`=== T2-A Status (created: ${state.createdAt}) ===`);
  for (const s of state.sessions) {
    const out = s.outputWritten ? "✓ written" : (s.degraded ? "⚠ throttle-degraded" : "pending");
    console.log(`  ${s.fixtureId.padEnd(10)} run-${s.run} status=${String(s.status).padEnd(22)} output=${out}`);
  }
  const done = state.sessions.filter(s => s.outputWritten).length;
  console.log(`\n${done}/${TASKS.length} outputs collected.`);
}

// ── PHASE: salvage ─────────────────────────────────────────────────────────────
// Re-runs throttle-degraded runs ONE AT A TIME (concurrency 1). A single session
// keeps the queue far below saturation so no 429s fire and synthesis produces a
// genuine body. Each degraded run gets up to MAX_SALVAGE_ATTEMPTS solo re-runs; if
// it STILL returns an envelope, it is a real content/provider problem (not
// throttle) and is marked genuinely_failed.

async function phaseSalvage() {
  const state = loadState();
  if (!state) { console.error("No state file. Run 'create' first."); process.exit(1); }
  const bypassH = BYPASS_TOKEN ? { "x-validation-bypass": BYPASS_TOKEN } : {};

  console.log("=== Phase: SALVAGE (T2-A) ===");

  // Guard: never salvage while anything is in_progress — that would add concurrency.
  const inProgress = state.sessions.filter(s => s.status === "in_progress").length;
  if (inProgress > 0) {
    console.log(`[SALVAGE] ${inProgress} session(s) still in_progress — run 'poll' first, then salvage.`);
    return;
  }

  // Retire runs that exhausted their solo re-runs.
  for (const s of state.sessions) {
    if (s.degraded && !s.outputWritten && (s.salvageAttempts ?? 0) >= MAX_SALVAGE_ATTEMPTS && s.status !== "genuinely_failed") {
      s.status = "genuinely_failed";
      s.degraded = false; // retired: no longer a recoverable throttle artifact — keep it out of degraded counts so poll can terminate cleanly
      console.warn(`[SALVAGE] ${s.fixtureId} run-${s.run} still degraded after ${MAX_SALVAGE_ATTEMPTS} solo re-run(s) — marking genuinely_failed (not a throttle artifact).`);
    }
  }

  const recoverable = state.sessions.filter(s => s.degraded && !s.outputWritten && (s.salvageAttempts ?? 0) < MAX_SALVAGE_ATTEMPTS);
  if (recoverable.length === 0) {
    saveState(state);
    const failed = state.sessions.filter(s => s.status === "genuinely_failed").length;
    console.log(failed > 0
      ? `[SALVAGE] Nothing throttle-recoverable left. ${failed} genuinely_failed — inspect manually.`
      : "[SALVAGE] Nothing to salvage — no degraded runs.");
    return;
  }

  // Re-run exactly ONE run, solo.
  const target = recoverable[0];
  const attempt = (target.salvageAttempts ?? 0) + 1;
  console.log(`[SALVAGE] Re-running ${target.fixtureId} run-${target.run} SOLO (attempt ${attempt}/${MAX_SALVAGE_ATTEMPTS}) at concurrency 1.`);

  const outP = outputPath(target.fixtureId, target.run);
  try { if (fs.existsSync(outP)) { fs.unlinkSync(outP); console.log(`  [SALVAGE] removed stale output ${outP}`); } }
  catch (e) { console.warn(`  [SALVAGE] could not remove ${outP}: ${e.message}`); }

  const fixture = FIXTURES.find(f => f.id === target.fixtureId);
  if (!fixture) { console.error(`  [SALVAGE] fixture ${target.fixtureId} not found in FIXTURES.`); process.exit(1); }
  const task = { fixtureId: fixture.id, domain: fixture.domain, prompt: fixture.prompt, run: target.run, inviteCode: target.inviteCode ?? INVITE_CODES[0] };

  try {
    const { sessionId, sessionCookie, csrfToken } = await createOneSession(task, bypassH);
    target.sessionId = sessionId;
    target.sessionCookie = sessionCookie;
    target.csrfToken = csrfToken;
    target.status = "in_progress";
    target.outputWritten = false;
    target.degraded = false;
    target.salvageAttempts = attempt;
    target.startedAt = new Date().toISOString();
    saveState(state);
    console.log(`  [SALVAGE] dispatched sessionId=${sessionId}. Run 'poll' to collect; re-run 'salvage' for any that remain.`);
  } catch (err) {
    console.error(`  [SALVAGE] dispatch failed: ${err.message}`);
    process.exit(1);
  }
}

// ── PHASE: validate ─────────────────────────────────────────────────────────────

function phaseValidate() {
  const result = runScopeValidator({ outputBase: OUTPUT_BASE });
  process.exitCode = result.ok ? 0 : 1;
}

// ── PHASE: tiebreak (Task #2271) ────────────────────────────────────────────────
// Runs exactly one extra (4th) session for a single named fixture, to settle a
// 2-vs-1 recommendation-direction split found across the original 3 T2-A runs.
// Fully isolated from the validated 45-session matrix: separate state file and
// separate output directory, so it can never be mistaken for one of the 45
// required runs and never trips t2a-scope-validator.mjs's exact-45 check.
// Quick-exit per invocation (create, then poll) — matches the create/poll idiom
// above rather than blocking in-process for the ~5-10 min a session takes.
const TIEBREAK_RUN_NUMBER = 4;
const TIEBREAK_STATE_FILE = ".local/t2a-tiebreak-state.json";
const TIEBREAK_OUTPUT_BASE = "benchmarks/competitive/track2/task-2246/t2a-tiebreak";

function loadTiebreakState() {
  try { return JSON.parse(fs.readFileSync(TIEBREAK_STATE_FILE, "utf8")); }
  catch { return { sessions: [] }; }
}

function saveTiebreakState(state) {
  fs.mkdirSync(path.dirname(TIEBREAK_STATE_FILE), { recursive: true });
  fs.writeFileSync(TIEBREAK_STATE_FILE, JSON.stringify(state, null, 2));
}

function tiebreakOutputPath(fixtureId) {
  return path.join(TIEBREAK_OUTPUT_BASE, `${fixtureId}--run-${TIEBREAK_RUN_NUMBER}.json`);
}

async function phaseTiebreak(fixtureId) {
  if (!fixtureId) {
    console.error("Usage: tiebreak <fixtureId>");
    process.exit(1);
  }
  const fixture = FIXTURES.find(f => f.id === fixtureId);
  if (!fixture) {
    console.error(`Unknown fixture "${fixtureId}". Valid fixtures: ${FIXTURES.map(f => f.id).join(", ")}`);
    process.exit(1);
  }

  fs.mkdirSync(TIEBREAK_OUTPUT_BASE, { recursive: true });
  const outP = tiebreakOutputPath(fixtureId);
  if (fs.existsSync(outP)) {
    console.log(`[TIEBREAK] ${fixtureId} run-${TIEBREAK_RUN_NUMBER} already collected at ${outP}.`);
    return;
  }

  const state = loadTiebreakState();
  const bypassH = BYPASS_TOKEN ? { "x-validation-bypass": BYPASS_TOKEN } : {};
  let sess = state.sessions.find(s => s.fixtureId === fixtureId && s.run === TIEBREAK_RUN_NUMBER);

  // No tracked session yet (or the last dispatch failed to create) — dispatch fresh.
  if (!sess || sess.status === "create_failed") {
    console.log(`=== Phase: TIEBREAK — dispatching 4th run for ${fixtureId} ===`);
    const task = { fixtureId: fixture.id, domain: fixture.domain, prompt: fixture.prompt, run: TIEBREAK_RUN_NUMBER, inviteCode: INVITE_CODES[0] };
    try {
      const { sessionId, sessionCookie, csrfToken } = await createOneSession(task, bypassH);
      sess = {
        fixtureId: fixture.id, run: TIEBREAK_RUN_NUMBER, domain: fixture.domain,
        prompt: task.prompt.slice(0, 80), inviteCode: task.inviteCode,
        sessionId, sessionCookie, csrfToken,
        status: "in_progress", outputWritten: false, degraded: false,
        startedAt: new Date().toISOString(),
      };
      state.sessions = state.sessions.filter(s => !(s.fixtureId === fixtureId && s.run === TIEBREAK_RUN_NUMBER));
      state.sessions.push(sess);
      saveTiebreakState(state);
      console.log(`  [TIEBREAK] dispatched sessionId=${sessionId}. Sessions take ~5-10 min — re-run 'tiebreak ${fixtureId}' shortly to poll for completion.`);
    } catch (err) {
      state.sessions = state.sessions.filter(s => !(s.fixtureId === fixtureId && s.run === TIEBREAK_RUN_NUMBER));
      state.sessions.push({ fixtureId: fixture.id, run: TIEBREAK_RUN_NUMBER, domain: fixture.domain, status: "create_failed", error: err.message, outputWritten: false });
      saveTiebreakState(state);
      console.error(`  [TIEBREAK] dispatch failed: ${err.message}`);
      process.exit(1);
    }
    return;
  }

  if (sess.outputWritten) {
    console.log(`[TIEBREAK] ${fixtureId} run-${TIEBREAK_RUN_NUMBER} already collected.`);
    return;
  }

  console.log(`=== Phase: TIEBREAK — polling ${fixtureId} (sessionId=${sess.sessionId}) ===`);
  try {
    const statusR = await httpGet(`${BASE_URL}/api/public/status/${sess.sessionId}`, { "Cookie": sess.sessionCookie, ...bypassH });
    const st = statusR.body?.status ?? statusR.body?.sessionStatus ?? "";
    console.log(`  status=${st}`);

    if (!TERMINAL_STATUSES.has(st)) {
      console.log(`  Still in progress — re-run 'tiebreak ${fixtureId}' again shortly.`);
      return;
    }
    sess.status = st;

    // Wait briefly for finalization to write publication_state, mirrors phasePoll.
    await new Promise(r => setTimeout(r, 8000));

    const pubR = await httpGet(`${BASE_URL}/api/sessions/${sess.sessionId}/public-response`, { "Cookie": sess.sessionCookie, ...bypassH });
    const pubResp = pubR.body;

    const canonicalOutput =
      (typeof pubResp?.publicResponse?.answer === "string" && pubResp.publicResponse.answer.length > 0)
        ? pubResp.publicResponse.answer
        : (typeof pubResp?.synthesizedOutput === "string" && pubResp.synthesizedOutput.length > 0)
          ? pubResp.synthesizedOutput
          : (typeof pubResp?.finalPublicAnswer === "string" && pubResp.finalPublicAnswer.length > 0)
            ? pubResp.finalPublicAnswer
            : "";

    if (isThrottleEnvelope(canonicalOutput)) {
      console.log(`  → ⚠ THROTTLE ENVELOPE (${canonicalOutput.length} chars) — not written. Removing session record so the next 'tiebreak ${fixtureId}' dispatches a fresh solo attempt.`);
      state.sessions = state.sessions.filter(s => !(s.fixtureId === fixtureId && s.run === TIEBREAK_RUN_NUMBER));
      saveTiebreakState(state);
      return;
    }

    const publicationState = typeof pubResp?.publicationState === "string" ? pubResp.publicationState
      : typeof statusR.body?.publicationState === "string" ? statusR.body.publicationState : null;
    const routeFamily = typeof pubResp?.routeFamily === "string" ? pubResp.routeFamily
      : typeof statusR.body?.routeFamily === "string" ? statusR.body.routeFamily : null;

    const record = {
      fixture_id: sess.fixtureId,
      prompt_id: sess.fixtureId,
      run: TIEBREAK_RUN_NUMBER,
      output: canonicalOutput,
      canonicalOutput,
      renderedOutput: canonicalOutput,
      model_version: COMMIT_HASH,
      sessionId: sess.sessionId,
      runId: null,
      publicationState,
      routeFamily,
      duration_ms: Date.now() - new Date(sess.startedAt).getTime(),
      collected_at_iso: new Date().toISOString(),
      commit_hash: COMMIT_HASH,
      blockerCode: typeof statusR.body?.withholdReasonCode === "string" ? statusR.body.withholdReasonCode
        : typeof statusR.body?.publicationReasonCode === "string" ? statusR.body.publicationReasonCode : null,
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
      benchmarkVersion: BENCHMARK_VERSION,
      tiebreakNote: "Task #2271 — 4th run collected to settle a 2-vs-1 recommendation-direction split from the original 3 T2-A runs.",
    };

    fs.writeFileSync(outP, JSON.stringify(record, null, 2));
    sess.outputWritten = true;
    saveTiebreakState(state);
    console.log(`  → written (${canonicalOutput.length} chars, pub=${publicationState}, route=${routeFamily}) to ${outP}`);
  } catch (err) {
    console.error(`  poll error: ${err.message} — re-run 'tiebreak ${fixtureId}' again.`);
  }
}

// ── Dispatch ───────────────────────────────────────────────────────────────────

const phase = process.argv[2] ?? "status";
if (phase === "create") phaseCreate().catch(e => { console.error(e.message); process.exit(1); });
else if (phase === "poll") phasePoll().catch(e => { console.error(e.message); process.exit(1); });
else if (phase === "salvage") phaseSalvage().catch(e => { console.error(e.message); process.exit(1); });
else if (phase === "status") phaseStatus();
else if (phase === "validate") phaseValidate();
else if (phase === "tiebreak") phaseTiebreak(process.argv[3]).catch(e => { console.error(e.message); process.exit(1); });
else { console.error(`Unknown phase: ${phase}. Use: create | poll | salvage | status | validate | tiebreak <fixtureId>`); process.exit(1); }
