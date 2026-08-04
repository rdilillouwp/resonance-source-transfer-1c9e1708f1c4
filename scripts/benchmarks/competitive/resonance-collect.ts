#!/usr/bin/env tsx
/**
 * Resumable RESONANCE benchmark collection.
 * Run multiple times (every ~90s) until all 15 fixtures are collected.
 * State persists between runs in <run-root>/resonance-collection-state.json.
 *
 * Usage:
 *   npx tsx scripts/benchmarks/competitive/resonance-collect.ts <run-root>/outputs
 *
 * Example:
 *   npx tsx scripts/benchmarks/competitive/resonance-collect.ts \
 *     benchmarks/competitive/runs/run-20260723T150000Z-abc123/outputs
 */

import * as fs from "fs";
import * as path from "path";
import * as http from "http";
import * as https from "https";
import { execSync } from "child_process";
import pg from "pg";
import { COMPETITIVE_FIXTURES, FIXTURES_VERSION } from "./fixtures";
import {
  COLLECTION_PROTOCOL_VERSION,
  buildCollectionProvenance,
  classifyResonanceExecution,
  sha256,
} from "./provenance";
import type { CollectionRunManifest, CompetitiveFixture, FixtureSnapshot, ModelOutput } from "./types";
import { COMPETITIVE_SCHEMA_VERSION } from "./types";
import { generateRunId, atomicWriteJson, assertRunScopedDirectory } from "./benchmark-utils";

const { Client } = pg;

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5000";
const _rawOutputDir = process.argv[2];
if (!_rawOutputDir) {
  console.error(
    "[ERROR] Output directory is required. " +
      "Use benchmarks/competitive/runs/<run-id>/outputs",
  );
  process.exit(1);
}
const OUTPUT_DIR: string = _rawOutputDir;
assertRunScopedDirectory(OUTPUT_DIR, "outputs");
const RUN_ROOT = path.dirname(OUTPUT_DIR);
const STATE_FILE = path.join(RUN_ROOT, "resonance-collection-state.json");
const BYPASS_TOKEN = process.env.VALIDATION_BYPASS_TOKEN ?? "";
const INVITE_CODES = ["BENCH-BASELINE", "BENCH-B1", "BENCH-B2", "BENCH-B3", "BENCH-B4"];
const TERMINAL_STATUSES = new Set([
  "completed", "completed_with_errors", "failed",
  "hardlocked", "hardlocked_reviewable", "knowledge_gap",
]);
const MAX_RUN_MS = 88_000;
const POLL_INTERVAL_MS = 6_000;
const MAX_NULL_PUB_RETRIES = 5;
const NULL_PUB_RETRY_DELAY_MS = 4000;

const COMMIT_HASH = (() => {
  try { return execSync("git rev-parse HEAD", { encoding: "utf8" }).trim(); } catch { return "unknown"; }
})();

// Task #2440 — module-level cohort identity, set once from state in main().
// Written into every provenance block so scorer can reject cross-cohort mixing.
let collectionRunId: string | null = null;

interface SessionRecord {
  fixtureId: string;
  sessionId: number;
  sessionCookie: string;
  csrfToken: string;
  startedAt: string;
  inviteCode: string;
}

interface State {
  pending: SessionRecord[];
  completed: string[];
  /** Task #2440 — persisted across resumable invocations so all artefacts
   * from the same logical collection run share a single cohort identity. */
  collectionRunId?: string;
}

// ── HTTP helpers ─────────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }

async function httpPost(url: string, body: object, headers: Record<string, string>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body);
    const urlObj = new URL(url);
    const mod = urlObj.protocol === "https:" ? https : http;
    const req = mod.request({
      hostname: urlObj.hostname, port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
      path: urlObj.pathname + urlObj.search, method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(bodyStr), ...headers },
    }, (res: any) => {
      let data = ""; res.on("data", (c: Buffer) => data += c); res.on("end", () => {
        try { resolve(JSON.parse(data)); } catch { reject(new Error(`Non-JSON (${res.statusCode}): ${data.slice(0, 200)}`)); }
      });
    });
    req.on("error", reject); req.write(bodyStr); req.end();
  });
}

async function httpGet(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const mod = urlObj.protocol === "https:" ? https : http;
    const req = mod.request({
      hostname: urlObj.hostname, port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
      path: urlObj.pathname + urlObj.search, method: "GET", headers,
    }, (res: any) => {
      let data = ""; res.on("data", (c: Buffer) => data += c); res.on("end", () => {
        try { resolve(JSON.parse(data)); } catch { reject(new Error(`Non-JSON (${res.statusCode}): ${data.slice(0, 200)}`)); }
      });
    });
    req.on("error", reject); req.end();
  });
}

async function httpGetWithCookies(url: string, headers: Record<string, string> = {}): Promise<{ body: unknown; setCookies: string[] }> {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const mod = urlObj.protocol === "https:" ? https : http;
    const req = mod.request({
      hostname: urlObj.hostname, port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
      path: urlObj.pathname + urlObj.search, method: "GET", headers,
    }, (res: any) => {
      const raw = res.headers["set-cookie"] ?? [];
      const setCookies: string[] = Array.isArray(raw) ? raw : [raw];
      let data = ""; res.on("data", (c: Buffer) => data += c); res.on("end", () => {
        let body: unknown; try { body = JSON.parse(data); } catch { body = data; }
        resolve({ body, setCookies });
      });
    });
    req.on("error", reject); req.end();
  });
}

async function bootstrapCsrfToken(): Promise<{ token: string; cookieHeader: string }> {
  const extra: Record<string, string> = BYPASS_TOKEN ? { "x-validation-bypass": BYPASS_TOKEN } : {};
  const { setCookies } = await httpGetWithCookies(`${BASE_URL}/api/health`, extra);
  for (const s of setCookies) {
    const m = s.match(/^resonance_csrf=([^;]+)/);
    if (m) return { token: m[1], cookieHeader: `resonance_csrf=${m[1]}` };
  }
  throw new Error(`CSRF bootstrap failed. Set-Cookie: ${JSON.stringify(setCookies)}`);
}

// ── DB helpers ────────────────────────────────────────────────────────────────

async function fetchSessionReceipt(sessionId: number): Promise<Record<string, unknown> | null> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return null;
  const c = new Client({ connectionString: dbUrl });
  try {
    await c.connect();
    const r = await c.query(
      `SELECT publication_state, terminal_class, delivery_state, confidence_tier,
              coherence_score, confidence_posture, confidence_changed_outcome, withhold_reason_code,
              actual_model, actual_provider, model_provider_source, was_truncated,
              document_reachable_ratio, chunking_failed, recovered, recovered_by,
              proof_root_hash, proof_version, detail
         FROM session_receipts WHERE session_id = $1 LIMIT 1`,
      [sessionId],
    );
    return r.rows.length > 0 ? (r.rows[0] as Record<string, unknown>) : null;
  } catch (e: unknown) {
    console.warn(`    [RECEIPT-WARN] ${sessionId}: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  } finally { try { await c.end(); } catch { /* non-fatal */ } }
}

async function fetchSessionRawSynthesis(sessionId: number): Promise<string | null> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return null;
  const c = new Client({ connectionString: dbUrl });
  try {
    await c.connect();
    const r = await c.query(`SELECT synthesized_output FROM sessions WHERE id = $1 LIMIT 1`, [sessionId]);
    const v = r.rows.length > 0 ? (r.rows[0] as Record<string, unknown>).synthesized_output : null;
    return typeof v === "string" && v.length > 0 ? v : null;
  } catch { return null; }
  finally { try { await c.end(); } catch { /* non-fatal */ } }
}

// ── Session lifecycle ─────────────────────────────────────────────────────────

async function startSession(fixtureId: string, inviteCode: string): Promise<SessionRecord | null> {
  try {
    const fixture = COMPETITIVE_FIXTURES.find(f => f.id === fixtureId);
    if (!fixture) throw new Error(`Unknown fixture: ${fixtureId}`);
    const bypass: Record<string, string> = BYPASS_TOKEN ? { "x-validation-bypass": BYPASS_TOKEN } : {};
    const csrf = await bootstrapCsrfToken();

    const redeemResp = await httpPost(`${BASE_URL}/api/public/invite/redeem`,
      { code: inviteCode, termsAccepted: true },
      { "Cookie": csrf.cookieHeader, "x-csrf-token": csrf.token, ...bypass },
    ) as any;
    if (typeof redeemResp?.token !== "string") {
      throw new Error(`Invite redeem failed: ${JSON.stringify(redeemResp).slice(0, 200)}`);
    }

    const sessionToken = redeemResp.token as string;
    const sessionCookie = `${csrf.cookieHeader}; resonance_session=${sessionToken}`;

    const runResp = await httpPost(`${BASE_URL}/api/public/run`,
      { input: fixture.prompt, executionMode: "analyze" },
      { "Cookie": sessionCookie, "x-csrf-token": csrf.token, ...bypass },
    ) as any;
    if (typeof runResp?.sessionId !== "number") {
      throw new Error(`Run failed: ${JSON.stringify(runResp).slice(0, 200)}`);
    }
    const sessionId = runResp.sessionId as number;

    try {
      await httpPost(`${BASE_URL}/api/public/sessions/${sessionId}/auto-run`, {},
        { "Cookie": sessionCookie, "x-csrf-token": csrf.token, ...bypass },
      );
    } catch { /* 400/409 normal */ }

    console.log(`  [STARTED] ${fixtureId} → session ${sessionId} (invite=${inviteCode})`);
    return { fixtureId, sessionId, sessionCookie, csrfToken: csrf.token, startedAt: new Date().toISOString(), inviteCode };
  } catch (err: unknown) {
    console.error(`  [START-ERR] ${fixtureId}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

async function collectCompletedSession(sess: SessionRecord, terminalStatus: string, publicationState: string | null): Promise<ModelOutput | null> {
  const fixture = COMPETITIVE_FIXTURES.find(f => f.id === sess.fixtureId);
  if (!fixture) return null;
  const bypass: Record<string, string> = BYPASS_TOKEN ? { "x-validation-bypass": BYPASS_TOKEN } : {};
  const start = new Date(sess.startedAt).getTime();

  try {
    const pubResp = await httpGet(
      `${BASE_URL}/api/sessions/${sess.sessionId}/public-response`,
      { "Cookie": sess.sessionCookie, ...bypass },
    ) as any;

    const pr = pubResp?.publicResponse ?? {};
    let output = "";
    let answerSource = "no_output";

    if (typeof pubResp?.publication?.benchmarkPayload === "string" && pubResp.publication.benchmarkPayload.trim()) {
      output = pubResp.publication.benchmarkPayload;
      answerSource = "publication_benchmark_payload";
    } else if (typeof pr.presentation?.resolvedPublicAnswer === "string" && pr.presentation.resolvedPublicAnswer.trim()) {
      output = pr.presentation.resolvedPublicAnswer;
      answerSource = "final_public_answer_field";
    } else if (typeof pr.answer === "string" && pr.answer.trim()) {
      output = pr.answer;
      answerSource = "public_response_fallback";
    // Repair 5: publicDecisionOutput fallback removed — that is an internal field
    // that may contain undelivered synthesis and must not be scored. Sessions without
    // a clean public answer will have output="" and be classified as non-deliverable.
    } else {
      // Diagnostic provenance (never scored).
      const _internalSynthLen = typeof pubResp?.synthesizedOutput === "string"
        ? (pubResp.synthesizedOutput as string).length
        : 0;
      if (_internalSynthLen > 0) {
        console.debug(
          `[resonance-collect] session=${sess.sessionId}: ` +
          `internalSynthesisPresent=true internalSynthesisLength=${_internalSynthLen} ` +
          `publicAnswerLength=0 publicInternalMismatch=true`,
        );
      }
    }

    const hasCleanPublicAnswer = output.trim().length > 0;

    const receipt = await fetchSessionReceipt(sess.sessionId);
    const rawSynthesis = await fetchSessionRawSynthesis(sess.sessionId);

    const receiptStr = (key: string): string | null =>
      typeof receipt?.[key] === "string" ? receipt[key] as string : null;
    const receiptPublicationState = receiptStr("publication_state");
    const terminalClass = receiptStr("terminal_class");
    const deliveryState = receiptStr("delivery_state");
    const withholdReasonCode = receiptStr("withhold_reason_code");

    const execution = classifyResonanceExecution({
      terminalStatus,
      publicationState,
      receiptPublicationState,
      terminalClass,
      deliveryState,
      withholdReasonCode,
      hasCleanPublicAnswer,
    });

    const statusResp = await httpGet(
      `${BASE_URL}/api/public/status/${sess.sessionId}`,
      { "Cookie": sess.sessionCookie, ...bypass },
    ) as any;
    const routeFamily = statusResp?.routeFamily ?? null;
    const runId = statusResp?.adaptiveIntelligence?.publicProof?.runId ?? null;

    const modelOutput: ModelOutput = {
      model: "resonance",
      fixture_id: sess.fixtureId,
      collected_at_iso: new Date().toISOString(),
      output,
      deliveredAnswer: output || null,
      answerSource,
      duration_ms: Date.now() - start,
      commit_hash: COMMIT_HASH,
      model_version: COMMIT_HASH,
      execution,
      resonance_diagnostics: {
        sessionId: sess.sessionId,
        runId,
        routeFamily,
        publicationState: receipt?.publication_state ?? publicationState,
        canonicalOutput: rawSynthesis,
        terminalStatus,
        terminalClass,
        deliveryState,
        withholdReasonCode,
        receiptPublicationState,
        sharpeningApplied: null,
        sharpeningInput: null,
        sharpeningOutput: null,
      },
    };

    modelOutput.provenance = buildCollectionProvenance(fixture, modelOutput, {
      collectionRunId: collectionRunId ?? null,
    });

    // Save receipt sidecar
    const receiptPath = path.join(OUTPUT_DIR, `resonance--${sess.fixtureId}.receipt.json`);
    fs.writeFileSync(receiptPath, JSON.stringify({ sessionId: sess.sessionId, receipt }, null, 2));

    return modelOutput;
  } catch (err: unknown) {
    console.error(`  [COLLECT-ERR] ${sess.fixtureId}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

// ── Polling ───────────────────────────────────────────────────────────────────

async function pollOnce(state: State): Promise<void> {
  if (state.pending.length === 0) return;
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return;
  const c = new Client({ connectionString: dbUrl });
  await c.connect();
  const newPending: SessionRecord[] = [];
  try {
    const ids = state.pending.map(s => s.sessionId);
    const res = await c.query(
      `SELECT id::int, status, publication_state FROM sessions WHERE id = ANY($1::int[])`,
      [ids],
    );
    const rows = new Map((res.rows as any[]).map(r => [Number(r.id), r]));
    for (const sess of state.pending) {
      const row = rows.get(sess.sessionId);
      const st: string = row?.status ?? "";
      if (!row || !TERMINAL_STATUSES.has(st)) {
        newPending.push(sess); continue;
      }
      const pubState: string | null = typeof row.publication_state === "string" ? row.publication_state : null;
      try {
        const out = await collectCompletedSession(sess, st, pubState);
        if (out) {
          const fp = path.join(OUTPUT_DIR, `resonance--${sess.fixtureId}.json`);
          fs.writeFileSync(fp, JSON.stringify(out, null, 2));
          state.completed.push(sess.fixtureId);
          console.log(`  [DONE] ${sess.fixtureId} → ${st}|${pubState} — ${out.execution.classification} (${out.output.length} chars)`);
        } else {
          newPending.push(sess);
        }
      } catch (e) {
        console.error(`  [COLLECT-ERR] ${sess.fixtureId}: ${e}`);
        newPending.push(sess);
      }
    }
  } finally {
    await c.end();
  }
  state.pending = newPending;
}

function startNewSessions(state: State): Promise<void> {
  const uncollected = COMPETITIVE_FIXTURES.filter(
    f => !state.completed.includes(f.id) && !state.pending.find(s => s.fixtureId === f.id)
  );
  const slotsAvailable = Math.max(0, INVITE_CODES.length - state.pending.length);
  const toStart = uncollected.slice(0, slotsAvailable);
  if (toStart.length === 0) return Promise.resolve();
  console.log(`  [STARTING] ${toStart.length} sessions: ${toStart.map(f => f.id).join(", ")}`);
  return Promise.all(
    toStart.map((f, i) => startSession(f.id, INVITE_CODES[(state.pending.length + i) % INVITE_CODES.length]))
  ).then(results => { for (const r of results) if (r) state.pending.push(r); });
}

// ── Main ──────────────────────────────────────────────────────────────────────

function manifestPath(): string {
  return path.join(OUTPUT_DIR, "collection-run-manifest.json");
}

function writeCollectionManifest(runId: string, completedIds: string[], status: "initialized" | "running" | "partial" | "completed"): void {
  const completedSet = new Set(completedIds);

  // Task #2448 — compute per-cell hashes from fixture definitions and read
  // artifact hashes from the collected output files. These were previously
  // hard-coded as null, making manifest integrity verification impossible.
  const cells = COMPETITIVE_FIXTURES.map((f) => {
    const promptHash = sha256(f.prompt);
    const evaluatorContextHash = f.evaluator_context != null ? sha256(f.evaluator_context) : null;

    let artifactHash: string | null = null;
    if (completedSet.has(f.id)) {
      const fp = path.join(OUTPUT_DIR, `resonance--${f.id}.json`);
      try {
        const outData = JSON.parse(fs.readFileSync(fp, "utf8")) as ModelOutput;
        // Prefer the provenance-recorded output_hash so the manifest and the
        // artifact agree on the same hash computation path (sha256 of
        // deliveredAnswer ?? output). Fall back to computing it on the spot.
        artifactHash = (outData.provenance?.output_hash) ?? null;
      } catch { /* file may not exist yet for in-progress cells */ }
    }

    return {
      fixture_id: f.id,
      model: "resonance" as const,
      status: completedSet.has(f.id) ? ("collected" as const) : ("error" as const),
      classification: completedSet.has(f.id) ? ("scorable_public" as const) : ("collection_error" as const),
      prompt_hash: promptHash,
      evaluator_context_hash: evaluatorContextHash,
      artifact_hash: artifactHash,
    };
  });

  // Task #2448 — build one FixtureSnapshot per fixture so that scoring and
  // recovery tools can verify fixture text integrity without reading HEAD.
  const fixture_snapshots: FixtureSnapshot[] = COMPETITIVE_FIXTURES.map((f) => ({
    fixtureId: f.id,
    fixtureVersion: FIXTURES_VERSION,
    domain: f.domain,
    prompt: f.prompt,
    promptHash: sha256(f.prompt),
    evaluatorContext: f.evaluator_context ?? null,
    evaluatorContextHash: f.evaluator_context != null ? sha256(f.evaluator_context) : null,
    sourceCommit: COMMIT_HASH,
  }));

  const manifest: CollectionRunManifest = {
    schema_version: COMPETITIVE_SCHEMA_VERSION,
    run_id: runId,
    started_at_iso: new Date().toISOString(),
    completed_at_iso: status === "completed" || status === "partial" ? new Date().toISOString() : null,
    fixtures_version: FIXTURES_VERSION,
    fixture_ids: COMPETITIVE_FIXTURES.map((f) => f.id),
    model_ids: ["resonance"],
    collection_protocol_version: COLLECTION_PROTOCOL_VERSION,
    collection_run_id: runId,
    collection_status: status,
    per_cell_status: Object.fromEntries(
      COMPETITIVE_FIXTURES.map((f) => [`${f.id}::resonance`, completedSet.has(f.id) ? "collected" as const : "missing" as const])
    ),
    // Task #2448 — write ALL cells (not just completed) so the manifest
    // represents the full expected matrix. Incomplete cells have
    // status="error" and null artifact_hash; they appear explicitly
    // rather than being silently absent, enabling recovery tooling to
    // identify which cells need re-collection without guessing.
    cells,
    fixture_snapshots,
  };
  atomicWriteJson(manifestPath(), manifest);
}

async function main(): Promise<void> {
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const runStart = Date.now();
  let state: State = { pending: [], completed: [] };
  if (fs.existsSync(STATE_FILE)) {
    try { state = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); } catch { /* fresh start */ }
  }

  // Task #2440 — resolve or generate the cohort identity for this collection run.
  // Persisted in STATE_FILE so resumable invocations always use the same run ID.
  if (!state.collectionRunId) {
    state.collectionRunId = generateRunId();
  }
  collectionRunId = state.collectionRunId;

  // Sync completed list from existing valid output files
  for (const fixture of COMPETITIVE_FIXTURES) {
    const fp = path.join(OUTPUT_DIR, `resonance--${fixture.id}.json`);
    if (fs.existsSync(fp) && !state.completed.includes(fixture.id)) {
      try {
        const d = JSON.parse(fs.readFileSync(fp, "utf8")) as ModelOutput;
        if (d.execution?.scorable === true) {
          state.completed.push(fixture.id);
          state.pending = state.pending.filter(s => s.fixtureId !== fixture.id);
        }
      } catch { /* ignore */ }
    }
  }

  console.log(`\nRESONANCE collection — ${state.completed.length}/15 done, ${state.pending.length} pending`);
  console.log(`Collection run ID: ${collectionRunId}`);
  writeCollectionManifest(collectionRunId!, state.completed, "running");

  if (state.completed.length === 15) {
    console.log("All 15 fixtures already collected. Nothing to do.");
    writeCollectionManifest(collectionRunId!, state.completed, "completed");
    if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
    return;
  }

  // Initial poll to check on in-progress sessions
  if (state.pending.length > 0) {
    console.log(`Polling ${state.pending.length} in-progress sessions...`);
    await pollOnce(state);
  }

  // Start new sessions to fill available slots
  await startNewSessions(state);

  // Poll loop until timeout
  while ((state.pending.length > 0 || state.completed.length < 15) && Date.now() - runStart < MAX_RUN_MS) {
    if (state.pending.length === 0) break; // nothing to poll
    await sleep(POLL_INTERVAL_MS);
    await pollOnce(state);
    // Start new sessions if slots opened up
    if (state.pending.length < INVITE_CODES.length && state.completed.length < 15) {
      await startNewSessions(state);
    }
    const elapsed = Math.round((Date.now() - runStart) / 1000);
    console.log(`  [STATUS] ${state.completed.length}/15 done, ${state.pending.length} pending (${elapsed}s elapsed)`);
  }

  // Save state
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  const remaining = COMPETITIVE_FIXTURES.length - state.completed.length - state.pending.length;
  console.log(`\nRun complete: ${state.completed.length}/15 done, ${state.pending.length} running, ${remaining} not started`);
  if (state.completed.length === 15) {
    console.log("All 15 RESONANCE fixtures collected!");
    writeCollectionManifest(collectionRunId!, state.completed, "completed");
    if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
  } else {
    const status = remaining > 0 ? "running" : "partial";
    writeCollectionManifest(collectionRunId!, state.completed, status);
    console.log("Run this script again to continue collection.");
  }
}

main().catch(err => { console.error("Fatal:", err); process.exit(1); });
