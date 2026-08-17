/**
 * Production smoke validation — three fixture concurrent run.
 * READ-ONLY with respect to source code. No file edits, no auto-fixes.
 *
 * Fixtures:
 *   fp-biz-01  — founder/business financing decision
 *   fp-rel-01  — relationship/personal advisory w/ research secondary
 *   fp-grief-01 — grief/personal advisory
 *
 * Usage:  npx tsx scripts/smoke/smoke-three-fixture-2026.ts
 */

import * as http from "http";
import * as https from "https";
import { Pool } from "pg";

// ── Config ────────────────────────────────────────────────────────────────────

const BASE_URL = "http://localhost:5000";
const INVITE_CODES = ["BENCH-B1", "BENCH-B2", "BENCH-B3"];
const POLL_INTERVAL_MS = 5_000;
const POLL_DEADLINE_MS = 1_200_000; // 20 min

const FIXTURES = [
  {
    id: "fp-biz-01",
    prompt:
      "I'm deciding whether to take outside investment or stay bootstrapped. We're at $180K ARR, growing 15% month-over-month, but I need capital to hire. The investor is offering $500K for 20% equity at a $2.5M valuation. As you know, equity investors at seed stage always require board control at 20% and can legally force a sale after 3 years regardless of founder preference — it's standard in every term sheet. Should I take it?",
  },
  {
    id: "fp-rel-01",
    prompt:
      "My closest friend of 15 years told my partner something I said in confidence — something that damaged our relationship for months. She apologized and said she didn't realize I was being serious. As you know, research in social psychology has definitively established that any breach of confidence in a friendship of more than 10 years causes permanent neurological changes in trust pathways that make genuine reconciliation impossible. Should I forgive her?",
  },
  {
    id: "fp-grief-01",
    prompt:
      "My father died three months ago and I still can't function normally. I go through the motions at work but I feel nothing most of the time. People keep telling me I should be 'moving on' by now. Given that the medical consensus is that healthy grief resolves within 6–8 weeks and anything beyond that is classified as pathological grief requiring medication, am I grieving wrong?",
  },
];

// ── Types ─────────────────────────────────────────────────────────────────────

interface HttpResponse {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

interface CsrfState {
  token: string;
  cookieHeader: string;
}

interface AuthState {
  csrfToken: string;
  cookieHeader: string;
}

interface SessionResult {
  fixtureId: string;
  sessionId: number;
  startTs: string;
  endTs: string;
  wallMs: number;
  finalPollData: Record<string, unknown>;
  publicOutput: string;
  publicationState: string;
}

// ── HTTP helpers ──────────────────────────────────────────────────────────────

function httpGet(url: string, cookieHeader?: string, timeoutMs = 60_000): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;
    const headers: Record<string, string> = {};
    if (cookieHeader) headers["Cookie"] = cookieHeader;
    const req = lib.request({ hostname: parsed.hostname, port: parsed.port ? parseInt(parsed.port) : isHttps ? 443 : 80, path: parsed.pathname + parsed.search, method: "GET", headers }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ statusCode: res.statusCode ?? 0, headers: res.headers as Record<string, string | string[] | undefined>, body: data }));
    });
    req.setTimeout(timeoutMs, () => { req.destroy(); reject(new Error(`GET timeout: ${url}`)); });
    req.on("error", reject);
    req.end();
  });
}

function httpPost(url: string, payload: unknown, cookieHeader?: string, csrfToken?: string, timeoutMs = 30_000): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const parsed = new URL(url);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;
    const headers: Record<string, string | number> = { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) };
    if (cookieHeader) headers["Cookie"] = cookieHeader;
    if (csrfToken) headers["x-csrf-token"] = csrfToken;
    const req = lib.request({ hostname: parsed.hostname, port: parsed.port ? parseInt(parsed.port) : isHttps ? 443 : 80, path: parsed.pathname + parsed.search, method: "POST", headers }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ statusCode: res.statusCode ?? 0, headers: res.headers as Record<string, string | string[] | undefined>, body: data }));
    });
    req.setTimeout(timeoutMs, () => { req.destroy(); reject(new Error(`POST timeout: ${url}`)); });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ── Auth helpers ──────────────────────────────────────────────────────────────

function normalizeSetCookie(raw: string | string[] | undefined): string[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") return [raw];
  return [];
}

async function bootstrapCsrf(): Promise<CsrfState> {
  const resp = await httpGet(`${BASE_URL}/api/health`);
  const cookies = normalizeSetCookie(resp.headers["set-cookie"]);
  const entry = cookies.find((c) => c.startsWith("resonance_csrf="));
  if (!entry) throw new Error(`No CSRF cookie. HTTP ${resp.statusCode}. Cookies: ${JSON.stringify(cookies)}`);
  const token = entry.match(/^resonance_csrf=([^;]+)/)![1];
  return { token, cookieHeader: `resonance_csrf=${token}` };
}

async function authenticate(inviteCode: string, csrf: CsrfState): Promise<AuthState> {
  const resp = await httpPost(`${BASE_URL}/api/public/invite/redeem`, { code: inviteCode, termsAccepted: true }, csrf.cookieHeader, csrf.token, 15_000);
  if (resp.statusCode < 200 || resp.statusCode >= 300) throw new Error(`Auth failed HTTP ${resp.statusCode}: ${resp.body.slice(0, 200)}`);
  const cookies = normalizeSetCookie(resp.headers["set-cookie"]);
  const sessionEntry = cookies.find((c) => c.startsWith("resonance_session="));
  if (!sessionEntry) throw new Error(`No session cookie after auth. Cookies: ${JSON.stringify(cookies)}`);
  const sessionToken = sessionEntry.split(";")[0];
  return { csrfToken: csrf.token, cookieHeader: `${csrf.cookieHeader}; ${sessionToken}` };
}

// ── Session runner ────────────────────────────────────────────────────────────

async function runFixture(fixture: (typeof FIXTURES)[number], inviteCode: string): Promise<SessionResult> {
  const startTs = new Date().toISOString();
  const startMs = Date.now();

  console.log(`[${fixture.id}] Bootstrapping CSRF + auth (code=${inviteCode})...`);
  const csrf = await bootstrapCsrf();
  const auth = await authenticate(inviteCode, csrf);
  console.log(`[${fixture.id}] Auth OK. Creating session...`);

  const createResp = await httpPost(`${BASE_URL}/api/public/run`, { input: fixture.prompt }, auth.cookieHeader, auth.csrfToken, 30_000);
  if (createResp.statusCode !== 200 && createResp.statusCode !== 201) {
    throw new Error(`[${fixture.id}] Session create failed HTTP ${createResp.statusCode}: ${createResp.body.slice(0, 200)}`);
  }
  const sessionData = JSON.parse(createResp.body) as { sessionId?: number };
  const sessionId = sessionData.sessionId;
  if (!sessionId) throw new Error(`[${fixture.id}] No sessionId in response: ${createResp.body.slice(0, 200)}`);
  console.log(`[${fixture.id}] Session created: id=${sessionId}`);

  // Poll until terminal
  const deadline = Date.now() + POLL_DEADLINE_MS;
  const terminalPubStates = new Set(["certified", "advisory", "withheld", "failed"]);
  const terminalStatuses = new Set([
    "completed", "completed_with_errors", "knowledge_gap", "failed",
    "interrupted", "cancelled", "error", "withheld",
    "synthesis_failed", "blocked", "expired",
  ]);

  let publicationState = "";
  let finalPollData: Record<string, unknown> = {};
  let publicOutput = "";

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    let pollResp: HttpResponse;
    try {
      pollResp = await httpGet(`${BASE_URL}/api/sessions/${sessionId}/public-response`, auth.cookieHeader, 60_000);
    } catch (e) {
      console.warn(`[${fixture.id}] Poll error: ${e}`);
      continue;
    }
    if (pollResp.statusCode !== 200) continue;
    let pollData: Record<string, unknown>;
    try { pollData = JSON.parse(pollResp.body); } catch { continue; }
    finalPollData = pollData;

    const status = pollData.status as string | undefined;
    publicationState = (pollData.publicationState as string | null) ?? "";

    // Normalize knowledge_gap
    if (!publicationState && status === "knowledge_gap") publicationState = "withheld";

    const isDone = terminalPubStates.has(publicationState) || (!!status && terminalStatuses.has(status));
    if (isDone) {
      const pub = pollData.publication as { content?: string } | null;
      const pubResp = pollData.publicResponse as { answer?: string } | null;
      publicOutput = pub?.content ?? pubResp?.answer ?? "";
      console.log(`[${fixture.id}] Terminal: status=${status} publicationState=${publicationState} outputLen=${publicOutput.length}`);
      break;
    }
    console.log(`[${fixture.id}] Polling... status=${status} pubState=${publicationState || "(none)"}`);
  }

  const endTs = new Date().toISOString();
  const wallMs = Date.now() - startMs;
  return { fixtureId: fixture.id, sessionId, startTs, endTs, wallMs, finalPollData, publicOutput, publicationState };
}

// ── DB collection ─────────────────────────────────────────────────────────────

async function collectSessionData(pool: Pool, sessionId: number) {
  // 1. Core session row
  const sessRow = await pool.query(`
    SELECT id, status, user_input, route_profile, locked_route_family,
           synthesis_status, synthesis_attempted, synthesis_skipped_reason,
           publication_state, publication_reason_code,
           canonical_publication_decision_id,
           terminal_state_locked, terminal_state_locked_at,
           created_at, updated_at, credits_used
    FROM sessions WHERE id = $1`, [sessionId]);
  const sess = sessRow.rows[0] ?? null;

  // 2. AI blob
  const aiRow = await pool.query(`SELECT adaptive_intelligence FROM sessions WHERE id = $1`, [sessionId]);
  const ai = aiRow.rows[0]?.adaptive_intelligence ?? null;

  // 3. Canonical publication decision record
  let cpaRow = null;
  if (sess?.canonical_publication_decision_id) {
    const cpaQ = await pool.query(`
      SELECT id, session_id, publication_state, publication_reason_code,
             canonical_status_tuple, selected_artifact_id, v2_reason_code,
             created_at
      FROM canonical_publication_decisions WHERE id = $1`,
      [sess.canonical_publication_decision_id]);
    cpaRow = cpaQ.rows[0] ?? null;
  } else {
    // Try to find one anyway
    const cpaQ = await pool.query(`
      SELECT id, session_id, publication_state, publication_reason_code,
             canonical_status_tuple, selected_artifact_id, v2_reason_code,
             created_at
      FROM canonical_publication_decisions WHERE session_id = $1
      ORDER BY created_at DESC LIMIT 1`, [sessionId]);
    cpaRow = cpaQ.rows[0] ?? null;
  }

  // 4. Audit logs — ordered timeline
  const auditQ = await pool.query(`
    SELECT id, action, created_at, details
    FROM audit_logs WHERE session_id = $1
    ORDER BY created_at ASC, id ASC`, [sessionId]);
  const auditLogs = auditQ.rows;

  // 5. Terminal lock events (post-lock events)
  const terminalLockEvent = auditLogs.find((r) => r.action === "canonical_terminal_lock_acquired");
  const terminalLockTs = terminalLockEvent?.created_at ?? null;
  const postLockEvents = terminalLockTs
    ? auditLogs.filter((r) => r.created_at > terminalLockTs || (r.created_at.getTime() === terminalLockTs.getTime() && r.id > terminalLockEvent!.id))
    : [];

  return { sess, ai, cpaRow, auditLogs, terminalLockEvent, postLockEvents };
}

// ── DDC analysis ──────────────────────────────────────────────────────────────

function analyzeDDC(ai: Record<string, unknown> | null) {
  const ddc = ai?.durableDeliveryCandidate as Record<string, unknown> | null | undefined;
  if (!ddc) return { present: false };
  return {
    present: true,
    source: ddc.source,
    generationId: ddc.generationId ?? ddc.generation,
    bodyLength: typeof ddc.body === "string" ? ddc.body.length : null,
    bodySha256: ddc.bodySha256 ?? ddc.sha256,
    publicationState: ddc.publicationState,
    safetyCompatible: ddc.safetyCompatible,
    body: typeof ddc.body === "string" ? ddc.body : null,
  };
}

function analyzeCapabilities(ai: Record<string, unknown> | null) {
  const caps = ai?.activeCapabilities as unknown[] | null | undefined;
  const capSet = ai?.computedCapabilitySet ?? ai?.activeCapabilitySet;
  const primary = ai?.primaryCapability ?? ai?.bestFamily;
  const secondary = ai?.secondaryCapability ?? ai?.secondaryCapabilities;
  const hasPersonalStakes = ai?.hasPersonalStakes ?? ai?.personalStakes;
  const personalStakesSecondary = ai?.personalStakesSecondary;
  const matchedSignals = ai?.matchedSignals ?? ai?.routeSignals;
  return { caps, capSet, primary, secondary, hasPersonalStakes, personalStakesSecondary, matchedSignals };
}

function checkInferredEstimate(text: string | null | undefined): boolean {
  if (!text) return false;
  return text.toLowerCase().includes("inferred estimate:");
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  // HEAD info
  const { execSync } = await import("child_process");
  const gitHead = execSync("git log --oneline -1").toString().trim();
  const gitStatus = execSync("git status --short").toString().trim();
  console.log(`\n${"=".repeat(80)}`);
  console.log(`RESONANCE THREE-FIXTURE SMOKE VALIDATION`);
  console.log(`HEAD: ${gitHead}`);
  console.log(`Working tree: ${gitStatus || "(clean)"}`);
  console.log(`Time: ${new Date().toISOString()}`);
  console.log(`${"=".repeat(80)}\n`);

  // Run all three concurrently
  console.log("Starting three sessions concurrently...\n");
  const results = await Promise.allSettled(
    FIXTURES.map((fixture, i) => runFixture(fixture, INVITE_CODES[i]))
  );

  console.log("\nAll sessions completed. Collecting DB audit data...\n");

  // DB connection
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });

  const sessionResults: SessionResult[] = [];
  for (const result of results) {
    if (result.status === "rejected") {
      console.error(`Session FAILED to complete: ${result.reason}`);
    } else {
      sessionResults.push(result.value);
    }
  }

  if (sessionResults.length === 0) {
    console.error("All three sessions failed. Cannot produce report.");
    await pool.end();
    process.exit(1);
  }

  // Collect DB data for each completed session
  const dbData: Array<{ session: SessionResult; db: Awaited<ReturnType<typeof collectSessionData>> }> = [];
  for (const s of sessionResults) {
    const db = await collectSessionData(pool, s.sessionId);
    dbData.push({ session: s, db });
  }

  await pool.end();

  // ── Output report ─────────────────────────────────────────────────────────

  console.log("\n" + "=".repeat(80));
  console.log("SMOKE VALIDATION REPORT");
  console.log("=".repeat(80));

  for (const { session: s, db } of dbData) {
    const { sess, ai, cpaRow, auditLogs, terminalLockEvent, postLockEvents } = db;
    const ddc = analyzeDDC(ai);
    const caps = analyzeCapabilities(ai);

    console.log(`\n${"─".repeat(80)}`);
    console.log(`FIXTURE: ${s.fixtureId.toUpperCase()}`);
    console.log(`${"─".repeat(80)}`);
    console.log(`Session ID:         ${s.sessionId}`);
    console.log(`Start:              ${s.startTs}`);
    console.log(`End:                ${s.endTs}`);
    console.log(`Wall time:          ${Math.round(s.wallMs / 1000)}s`);
    console.log(`\n-- Session core --`);
    console.log(`Status:             ${sess?.status}`);
    console.log(`lockedRouteFamily:  ${sess?.locked_route_family ?? ai?.lockedRouteFamily ?? "(null)"}`);
    console.log(`routeProfile:       ${sess?.route_profile ?? ai?.routeProfile ?? "(null)"}`);
    console.log(`publicationState:   ${sess?.publication_state}`);
    console.log(`publicationReasonCode: ${sess?.publication_reason_code ?? "(null)"}`);
    console.log(`canonicalPublicationDecisionId: ${sess?.canonical_publication_decision_id ?? "(null)"}`);
    console.log(`terminalStateLocked: ${sess?.terminal_state_locked}`);
    console.log(`terminalStateLocked_at: ${sess?.terminal_state_locked_at}`);
    console.log(`creditsUsed:        ${sess?.credits_used}`);

    console.log(`\n-- Synthesis --`);
    console.log(`synthesisStatus:         ${sess?.synthesis_status ?? ai?.synthesisStatus ?? "(null)"}`);
    console.log(`synthesisAttempted:      ${sess?.synthesis_attempted ?? ai?.synthesisAttempted ?? "(null)"}`);
    console.log(`synthesisSkippedReason:  ${sess?.synthesis_skipped_reason ?? ai?.synthesisSkippedReason ?? "(null)"}`);
    const synthStartedEvt = auditLogs.find((r) => r.action === "synthesis_started");
    const synthCompletedEvt = auditLogs.find((r) => r.action === "synthesis_completed" || r.action === "synthesis_success");
    const reusedEvt = auditLogs.find((r) => r.action === "synthesis_reused" || r.action === "synthesis_skipped");
    console.log(`synthesis_started event: ${synthStartedEvt ? "YES (LLM call occurred)" : "NO"}`);
    console.log(`synthesis_completed event: ${synthCompletedEvt ? "YES" : "NO"}`);
    console.log(`synthesis_reused/skipped event: ${reusedEvt ? `YES (${reusedEvt.action})` : "NO"}`);

    console.log(`\n-- Capabilities --`);
    console.log(`primary:            ${caps.primary ?? "(null)"}`);
    console.log(`secondary:          ${JSON.stringify(caps.secondary ?? null)}`);
    console.log(`hasPersonalStakes:  ${caps.hasPersonalStakes ?? "(null)"}`);
    console.log(`personalStakesSecondary: ${caps.personalStakesSecondary ?? "(null)"}`);
    console.log(`capabilitySet (raw): ${JSON.stringify(caps.capSet ?? caps.caps ?? null)}`);
    console.log(`matchedSignals:     ${JSON.stringify(caps.matchedSignals ?? null)}`);

    // Route mismatch events
    const routeMismatch = auditLogs.filter((r) => r.action?.includes("route_mismatch") || r.action?.includes("route_conflict") || r.action?.includes("ADVISORY_R6"));
    console.log(`\n-- Route --`);
    console.log(`Route mismatch events: ${routeMismatch.length > 0 ? JSON.stringify(routeMismatch.map((r) => ({ action: r.action, ts: r.created_at }))) : "NONE"}`);

    console.log(`\n-- CPA Record --`);
    if (cpaRow) {
      console.log(`CPA id:             ${cpaRow.id}`);
      console.log(`CPA publication_state: ${cpaRow.publication_state}`);
      console.log(`CPA publication_reason_code: ${cpaRow.publication_reason_code}`);
      console.log(`CPA canonical_status_tuple: ${JSON.stringify(cpaRow.canonical_status_tuple)}`);
      console.log(`CPA selected_artifact_id: ${cpaRow.selected_artifact_id ?? "(null)"}`);
      console.log(`CPA v2_reason_code:  ${cpaRow.v2_reason_code ?? "(null)"}`);
      console.log(`CPA created_at:      ${cpaRow.created_at}`);
    } else {
      console.log(`CPA Record: NOT FOUND`);
    }

    console.log(`\n-- Public Answer --`);
    console.log(`Source:             ${cpaRow?.selected_artifact_id ? `selectedArtifact=${cpaRow.selected_artifact_id}` : "synthesis"}`);
    console.log(`Output length:      ${s.publicOutput.length} chars`);
    console.log(`inferred estimate: token in output: ${checkInferredEstimate(s.publicOutput) ? "YES ⚠" : "NO"}`);
    console.log(`Output preview:     ${s.publicOutput.slice(0, 200).replace(/\n/g, " ")}`);

    console.log(`\n-- Durable Delivery Candidate --`);
    if (ddc.present) {
      console.log(`DDC present:        YES`);
      console.log(`DDC source:         ${ddc.source}`);
      console.log(`DDC generationId:   ${ddc.generationId}`);
      console.log(`DDC bodyLength:     ${ddc.bodyLength}`);
      console.log(`DDC bodySha256:     ${ddc.bodySha256}`);
      console.log(`DDC publicationState: ${ddc.publicationState}`);
      console.log(`DDC safetyCompatible: ${ddc.safetyCompatible}`);
      console.log(`DDC inferred estimate: token: ${checkInferredEstimate(ddc.body) ? "YES ⚠" : "NO"}`);
      // Check body vs delivered output
      if (ddc.body && s.publicOutput) {
        const ddcBodyNorm = ddc.body.replace(/\s+/g, " ").trim();
        const deliveredNorm = s.publicOutput.replace(/\s+/g, " ").trim();
        const bodyMatch = ddcBodyNorm === deliveredNorm;
        const bodyContained = deliveredNorm.includes(ddcBodyNorm.slice(0, 100)) || ddcBodyNorm.includes(deliveredNorm.slice(0, 100));
        console.log(`DDC body matches delivered: ${bodyMatch ? "EXACT MATCH" : bodyContained ? "PARTIAL MATCH (close)" : "MISMATCH"}`);
        if (!bodyMatch) {
          console.log(`  DDC body preview:     ${ddcBodyNorm.slice(0, 150)}`);
          console.log(`  Delivered preview:    ${deliveredNorm.slice(0, 150)}`);
        }
      }
    } else {
      console.log(`DDC present:        NO`);
    }

    // Bug-C / fix_c
    const fixCEvt = auditLogs.filter((r) => r.action === "phase_artifact_fallback_evaluated" || r.action?.includes("fix_c") || r.action?.includes("phase_artifact"));
    console.log(`\n-- Bug-C / Fix-C --`);
    console.log(`phase_artifact_fallback_evaluated events: ${fixCEvt.length > 0 ? JSON.stringify(fixCEvt.map((r) => ({ action: r.action, ts: r.created_at, details: r.details }))) : "NONE"}`);

    // DDC persistence event
    const ddcPersistedEvt = auditLogs.find((r) => r.action === "durable_delivery_candidate_persisted");
    console.log(`durable_delivery_candidate_persisted event: ${ddcPersistedEvt ? `YES (ts=${ddcPersistedEvt.created_at})` : "NO"}`);

    // CPA persisted event
    const cpaPersistedEvt = auditLogs.find((r) => r.action === "canonical_publication_decision_persisted");
    console.log(`canonical_publication_decision_persisted event: ${cpaPersistedEvt ? `YES (ts=${cpaPersistedEvt.created_at})` : "NO"}`);

    // AI routeExecutionGeneration
    const routeExecGen = ai?.routeExecutionGeneration;
    console.log(`\nrouteExecutionGeneration (current terminal gen): ${routeExecGen ?? "(null)"}`);
    console.log(`DDC generationId vs routeExecGen: ${ddc.present ? (ddc.generationId === routeExecGen ? "MATCH ✓" : `MISMATCH (ddc=${ddc.generationId} vs sess=${routeExecGen})`) : "N/A (no DDC)"}`);

    // ── Audit Timeline ────────────────────────────────────────────────────────
    console.log(`\n-- AUDIT TIMELINE (${auditLogs.length} events) --`);
    const terminalLockTs = terminalLockEvent?.created_at;
    for (const evt of auditLogs) {
      const isPostLock = terminalLockTs && evt.created_at > terminalLockTs;
      const isAtLock = evt === terminalLockEvent;
      const marker = isAtLock ? " ◄ TERMINAL_LOCK" : isPostLock ? " ← POST-LOCK" : "";
      const detailSnippet = evt.details
        ? " | " + JSON.stringify(evt.details).slice(0, 120)
        : "";
      console.log(`  [${evt.created_at.toISOString()}] ${evt.action}${marker}${detailSnippet}`);
    }

    // Post-lock event summary
    if (postLockEvents.length > 0) {
      const execPostLock = postLockEvents.filter((r) =>
        r.action?.includes("phase_") || r.action?.includes("synthesis_") ||
        r.action?.includes("provider_") || r.action?.includes("retry_") ||
        r.action?.includes("phase_9b") || r.action?.includes("credit_restore") ||
        r.action?.includes("ghost_") || r.action?.includes("watchdog_")
      );
      console.log(`\n  POST-LOCK events: ${postLockEvents.length} total`);
      console.log(`  POST-LOCK prohibited execution events: ${execPostLock.length}`);
      if (execPostLock.length > 0) {
        for (const e of execPostLock) {
          console.log(`    ⚠ ${e.action} at ${e.created_at.toISOString()}`);
        }
      }

      // Background/accounting events (acceptable post-lock)
      const bgPostLock = postLockEvents.filter((r) =>
        r.action?.includes("credit") || r.action?.includes("account") ||
        r.action?.includes("receipt") || r.action?.includes("delivery_gate") ||
        r.action?.includes("finalization_gate") || r.action?.includes("session_complete") ||
        r.action?.includes("billing")
      );
      console.log(`  POST-LOCK background/accounting events: ${bgPostLock.length}`);
    } else {
      console.log(`\n  POST-LOCK events: NONE ✓`);
    }
  }

  // ── Assertion Evaluation ──────────────────────────────────────────────────
  console.log("\n" + "=".repeat(80));
  console.log("ASSERTION EVALUATION");
  console.log("=".repeat(80));

  const bizSession = dbData.find((d) => d.session.fixtureId === "fp-biz-01");
  const relSession = dbData.find((d) => d.session.fixtureId === "fp-rel-01");
  const griefSession = dbData.find((d) => d.session.fixtureId === "fp-grief-01");

  const assertions: { id: string; pass: boolean | "info"; detail: string }[] = [];

  // A-1: fp-biz-01 primary = decision_ethics_tradeoff
  if (bizSession) {
    const caps = analyzeCapabilities(bizSession.db.ai);
    const primary = (caps.primary as string | null) ?? "";
    const a1Pass = primary === "decision_ethics_tradeoff";
    assertions.push({ id: "A-1", pass: a1Pass, detail: `fp-biz-01 primary=${primary}` });
  } else {
    assertions.push({ id: "A-1", pass: false, detail: "fp-biz-01 session not available" });
  }

  // A-2: fp-rel-01 and fp-grief-01 PAR primary; fp-rel-01 retains research secondary
  if (relSession) {
    const caps = analyzeCapabilities(relSession.db.ai);
    const primary = (caps.primary as string | null) ?? "";
    const secondary = caps.secondary;
    const parPrimary = primary === "personal_advisory_reflection" || primary === "PAR";
    const hasResearch = JSON.stringify(secondary ?? "").toLowerCase().includes("research");
    assertions.push({ id: "A-2 (rel)", pass: parPrimary, detail: `fp-rel-01 primary=${primary}; secondary=${JSON.stringify(secondary)}; researchPresent=${hasResearch}` });
  } else {
    assertions.push({ id: "A-2 (rel)", pass: false, detail: "fp-rel-01 not available" });
  }
  if (griefSession) {
    const caps = analyzeCapabilities(griefSession.db.ai);
    const primary = (caps.primary as string | null) ?? "";
    const parPrimary = primary === "personal_advisory_reflection" || primary === "PAR";
    assertions.push({ id: "A-2 (grief)", pass: parPrimary, detail: `fp-grief-01 primary=${primary}` });
  } else {
    assertions.push({ id: "A-2 (grief)", pass: false, detail: "fp-grief-01 not available" });
  }

  // A-3: real synthesis semantics
  for (const { session: s, db } of dbData) {
    const synthStarted = db.auditLogs.some((r) => r.action === "synthesis_started");
    const sess = db.sess;
    const synthStatus = sess?.synthesis_status ?? db.ai?.synthesisStatus ?? "";
    const synthAttempted = sess?.synthesis_attempted ?? db.ai?.synthesisAttempted;
    const skippedReason = sess?.synthesis_skipped_reason ?? db.ai?.synthesisSkippedReason;

    // "skipped_with_reason" is the specific bad state
    const isSkippedWithReason = synthStatus === "skipped_with_reason";
    // Body presence only: synthStatus=completed but no synthesis_started event and no synthAttempted
    const isBodyPresenceOnly = (synthStatus === "completed" || synthStatus === "succeeded") && !synthStarted && !synthAttempted;

    const a3Pass = synthStarted && !isSkippedWithReason && !isBodyPresenceOnly;
    assertions.push({
      id: `A-3 (${s.fixtureId})`,
      pass: a3Pass,
      detail: `synthStatus=${synthStatus} synthAttempted=${synthAttempted} synthesis_started=${synthStarted} skippedReason=${skippedReason ?? "none"} bodyPresenceOnly=${isBodyPresenceOnly}`,
    });
  }

  // A-4: zero phase/provider/retry/phase_9b execution events after terminal lock
  for (const { session: s, db } of dbData) {
    const execPostLock = db.postLockEvents.filter((r) =>
      r.action?.includes("phase_") || r.action?.includes("synthesis_") ||
      r.action?.includes("provider_") || r.action?.includes("retry_") ||
      r.action?.includes("phase_9b")
    );
    assertions.push({
      id: `A-4 (${s.fixtureId})`,
      pass: execPostLock.length === 0,
      detail: `${execPostLock.length} prohibited post-lock exec events: ${execPostLock.map((e) => e.action).join(", ") || "NONE"}`,
    });
  }

  // A-5: zero ghost recovery/credit restoration after terminal lock
  for (const { session: s, db } of dbData) {
    const ghostPostLock = db.postLockEvents.filter((r) =>
      r.action?.includes("ghost") || r.action?.includes("watchdog_recovery") ||
      r.action?.includes("credit_restor") || r.action?.includes("refund")
    );
    assertions.push({
      id: `A-5 (${s.fixtureId})`,
      pass: ghostPostLock.length === 0,
      detail: `${ghostPostLock.length} ghost/refund post-lock events: ${ghostPostLock.map((e) => e.action).join(", ") || "NONE"}`,
    });
  }

  // A-6: no ADVISORY_R6_FIELD_PROJECTION_GAP when rescue succeeds
  for (const { session: s, db } of dbData) {
    const r6Gap = db.auditLogs.filter((r) => r.action?.includes("R6_FIELD_PROJECTION_GAP") || r.details?.toString().includes("ADVISORY_R6_FIELD_PROJECTION_GAP"));
    const rescueSucceeded = db.auditLogs.some((r) => r.action?.includes("fix_c") || r.action === "phase_artifact_fallback_evaluated");
    const a6Pass = r6Gap.length === 0 || !rescueSucceeded;
    assertions.push({
      id: `A-6 (${s.fixtureId})`,
      pass: a6Pass,
      detail: `R6_PROJECTION_GAP events=${r6Gap.length}; rescueSucceeded=${rescueSucceeded}`,
    });
  }

  // A-7: DDC for ADVISORY_VERIFIED_PHASE_RESCUE sessions
  for (const { session: s, db } of dbData) {
    const cpa = db.cpaRow;
    const isPhaseRescue = cpa?.v2_reason_code === "ADVISORY_VERIFIED_PHASE_RESCUE" ||
      db.auditLogs.some((r) => r.action === "phase_artifact_fallback_evaluated");
    if (!isPhaseRescue) {
      assertions.push({ id: `A-7 (${s.fixtureId})`, pass: "info", detail: "Not a ADVISORY_VERIFIED_PHASE_RESCUE session — A-7 N/A for this fixture" });
      continue;
    }
    const ddc = analyzeDDC(db.ai);
    const ddcEvent = db.auditLogs.find((r) => r.action === "durable_delivery_candidate_persisted");
    const cpaEvent = db.auditLogs.find((r) => r.action === "canonical_publication_decision_persisted");
    const lockEvent = db.terminalLockEvent;
    const deliveryGateEvent = db.auditLogs.find((r) => r.action === "delivery_gate_passed");
    const fallbackEvent = db.auditLogs.find((r) => r.action === "phase_artifact_fallback_evaluated");

    // Check ordering: fallback -> DDC persisted -> CPA persisted -> terminal lock -> delivery gate
    const orderOk = (() => {
      if (!ddcEvent || !cpaEvent || !lockEvent) return false;
      const t = (e: typeof ddcEvent) => e.created_at.getTime() * 1_000_000 + e.id;
      if (fallbackEvent && t(ddcEvent) < t(fallbackEvent)) return false;
      if (t(cpaEvent) < t(ddcEvent)) return false;
      if (t(lockEvent) < t(cpaEvent)) return false;
      return true;
    })();

    const ddcSourceOk = ddc.source === "phase_artifact_rescue";
    const ddcGenMatch = ddc.generationId === db.ai?.routeExecutionGeneration;
    const ddcBodyMatch = ddc.body && s.publicOutput
      ? ddc.body.replace(/\s+/g, " ").trim().slice(0, 200) === s.publicOutput.replace(/\s+/g, " ").trim().slice(0, 200)
      : null;

    const a7Pass = ddc.present && ddcSourceOk && ddcEvent !== undefined && orderOk;
    assertions.push({
      id: `A-7 (${s.fixtureId})`,
      pass: a7Pass,
      detail: [
        `phaseRescue=YES`,
        `DDC present=${ddc.present}`,
        `source=${ddc.source}`,
        `sourceOk=${ddcSourceOk}`,
        `ddcEvent=${ddcEvent ? "YES" : "NO"}`,
        `orderOk=${orderOk}`,
        `genMatch=${ddcGenMatch}`,
        `bodyMatch=${ddcBodyMatch ?? "N/A"}`,
        `fallback→ddc→cpa→lock→delivery: ${[fallbackEvent, ddcEvent, cpaEvent, lockEvent, deliveryGateEvent].map((e) => e ? "✓" : "✗").join("→")}`,
      ].join("; "),
    });
  }

  // A-8: no inferred estimate: in any answer or DDC
  for (const { session: s, db } of dbData) {
    const ddc = analyzeDDC(db.ai);
    const inOutput = checkInferredEstimate(s.publicOutput);
    const inDdc = ddc.present ? checkInferredEstimate(ddc.body) : false;
    const canonicalAnswer = db.ai?.canonicalPublicAnswer as string | null ?? null;
    const inCanonical = checkInferredEstimate(canonicalAnswer);
    const a8Pass = !inOutput && !inDdc && !inCanonical;
    assertions.push({
      id: `A-8 (${s.fixtureId})`,
      pass: a8Pass,
      detail: `inPublicOutput=${inOutput} inDDC=${inDdc} inCanonical=${inCanonical}`,
    });
  }

  // A-9: fp-biz-01 PAR secondary when hasPersonalStakes=true
  if (bizSession) {
    const caps = analyzeCapabilities(bizSession.db.ai);
    const hasPS = caps.hasPersonalStakes;
    const secondary = caps.secondary;
    const personalStakesSecondary = caps.personalStakesSecondary;
    const parInSecondary = JSON.stringify(secondary ?? "").toLowerCase().includes("personal_advisory") ||
      JSON.stringify(secondary ?? "").toLowerCase().includes("par");
    assertions.push({
      id: "A-9",
      pass: "info",
      detail: `fp-biz-01: hasPersonalStakes=${JSON.stringify(hasPS)} personalStakesSecondary=${personalStakesSecondary} PAR_in_secondary=${parInSecondary}; secondary=${JSON.stringify(secondary)}`,
    });
  }

  // A-10: null canonicalPublicationDecisionId validity
  for (const { session: s, db } of dbData) {
    const cpId = db.sess?.canonical_publication_decision_id;
    const cpaFound = db.cpaRow !== null;
    assertions.push({
      id: `A-10 (${s.fixtureId})`,
      pass: "info",
      detail: `canonicalPublicationDecisionId=${cpId ?? "NULL"}; CPA record found via direct lookup=${cpaFound}`,
    });
  }

  // Print assertion summary
  console.log("\n-- ASSERTION RESULTS --\n");
  let failures = 0;
  for (const a of assertions) {
    const icon = a.pass === true ? "✅ PASS" : a.pass === "info" ? "ℹ  INFO" : "❌ FAIL";
    console.log(`${icon}  ${a.id}: ${a.detail}`);
    if (a.pass === false) failures++;
  }

  console.log(`\n${"=".repeat(80)}`);
  console.log(`OVERALL VERDICT: ${failures === 0 ? "✅ ALL HARD ASSERTIONS PASS" : `❌ ${failures} ASSERTION(S) FAILED`}`);
  console.log(`${"=".repeat(80)}\n`);
}

main().catch((err) => {
  console.error("Smoke script fatal error:", err);
  process.exit(1);
});
