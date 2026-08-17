#!/usr/bin/env tsx
/**
 * Task #2833 — Pre-official certification diagnostic run.
 *
 * Runs 10 ordinary (non-benchmark) sessions against production covering
 * the 5 route families (2+ per type), then reads certificationDiagnostic
 * from adaptive_intelligence and produces the diagnostic table.
 */

import * as https from "https";
import * as http from "http";
import { Pool } from "pg";

// ── Config ─────────────────────────────────────────────────────────────────

const BASE_URL = process.env.DIAGNOSTIC_BASE_URL;
const INVITE_CODE = process.env.DIAGNOSTIC_INVITE_CODE;

if (!BASE_URL) {
  console.error(
    "[DIAG] ERROR: DIAGNOSTIC_BASE_URL is required. " +
    "Set it explicitly: DIAGNOSTIC_BASE_URL=https://... to avoid accidentally running against the wrong environment.",
  );
  process.exit(1);
}
if (!INVITE_CODE) {
  console.error(
    "[DIAG] ERROR: DIAGNOSTIC_INVITE_CODE is required. " +
    "Set it explicitly: DIAGNOSTIC_INVITE_CODE=<code> — do not rely on a default.",
  );
  process.exit(1);
}
const SESSION_TIMEOUT_MS = 10 * 60 * 1000; // 10 min per session
const POLL_INTERVAL_MS = 8_000;

// 10 prompts — 2 per route family:
//   personal_advisory_reflection (PAR): questions about personal choices, life decisions
//   decision_route: binary/ternary business or legal decision questions
//   research_evidence: requests for evidence-grounded factual analysis
//   technical_diagnostic: technical/engineering troubleshooting
//   symbolic_creative: creative, interpretive, or symbolic reasoning

const SESSIONS_TO_RUN: Array<{ route_family: string; prompt: string }> = [
  {
    route_family: "personal_advisory_reflection",
    prompt:
      "I have been offered a job in a new city that pays significantly more, but I would have to leave my aging parents who live nearby. I'm torn. What should I think about when making this decision?",
  },
  {
    route_family: "personal_advisory_reflection",
    prompt:
      "I've been in a relationship for four years and my partner wants to get married, but I feel uncertain. We are compatible in many ways but I sometimes wonder if there is someone better suited for me. How do I think through this?",
  },
  {
    route_family: "decision_route",
    prompt:
      "My small business is growing and I need to decide: should I take on a bank loan to expand now, or grow organically from cash flow and expand more slowly? The market is competitive. What is the better strategic choice?",
  },
  {
    route_family: "decision_route",
    prompt:
      "I am considering whether to hire a full-time employee or continue using contractors for my marketing work. The full-time hire would cost more but might be more reliable. Which option should I choose given a 12-month planning horizon?",
  },
  {
    route_family: "research_evidence",
    prompt:
      "What does the current scientific evidence say about the effectiveness of intermittent fasting for weight loss compared to continuous caloric restriction? Please analyze the key studies.",
  },
  {
    route_family: "research_evidence",
    prompt:
      "What is the evidence for and against the use of statins for primary prevention of cardiovascular disease in otherwise healthy adults with elevated LDL? Include major randomized controlled trials.",
  },
  {
    route_family: "technical_diagnostic",
    prompt:
      "My PostgreSQL database query is running very slowly — a SELECT with two JOINs and a WHERE clause is taking 30 seconds on a table with 5 million rows. I have already added indexes on the WHERE columns. What should I investigate next?",
  },
  {
    route_family: "technical_diagnostic",
    prompt:
      "My React application is experiencing memory leaks — the heap grows steadily over time and the browser eventually crashes. I've confirmed event listeners are being cleaned up. What else should I check and how do I diagnose the root cause?",
  },
  {
    route_family: "symbolic_creative",
    prompt:
      "Analyze the symbolism of the lighthouse in Virginia Woolf's 'To the Lighthouse'. What does it represent for the different characters, and how does its meaning shift across the novel's three sections?",
  },
  {
    route_family: "symbolic_creative",
    prompt:
      "Interpret the recurring motif of mirrors in Lewis Carroll's 'Through the Looking-Glass'. What do they symbolize about identity, perception, and the nature of reality in the story?",
  },
];

// ── HTTP helpers ────────────────────────────────────────────────────────────

interface HttpResponse {
  statusCode: number;
  body: string;
  headers: Record<string, string | string[] | undefined>;
}

function httpGet(url: string, cookieHeader?: string, timeoutMs = 30_000): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;
    const headers: Record<string, string> = {};
    if (cookieHeader) headers["Cookie"] = cookieHeader;
    const req = lib.request(
      { hostname: parsed.hostname, port: parsed.port ? parseInt(parsed.port) : (isHttps ? 443 : 80), path: parsed.pathname + parsed.search, method: "GET", headers },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ statusCode: res.statusCode ?? 0, body: data, headers: res.headers as Record<string, string | string[] | undefined> }));
      }
    );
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
    const headers: Record<string, string | number> = {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
    };
    if (cookieHeader) headers["Cookie"] = cookieHeader;
    if (csrfToken) headers["x-csrf-token"] = csrfToken;
    const req = lib.request(
      { hostname: parsed.hostname, port: parsed.port ? parseInt(parsed.port) : (isHttps ? 443 : 80), path: parsed.pathname + parsed.search, method: "POST", headers },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ statusCode: res.statusCode ?? 0, body: data, headers: res.headers as Record<string, string | string[] | undefined> }));
      }
    );
    req.setTimeout(timeoutMs, () => { req.destroy(); reject(new Error(`POST timeout: ${url}`)); });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ── Auth flow ──────────────────────────────────────────────────────────────

interface AuthContext {
  csrfToken: string;
  cookieHeader: string;
}

async function bootstrapAuth(): Promise<AuthContext> {
  console.log(`[AUTH] Bootstrapping CSRF from ${BASE_URL}/api/health`);
  const healthResp = await httpGet(`${BASE_URL}/api/health`);
  const setCookies = Array.isArray(healthResp.headers["set-cookie"])
    ? healthResp.headers["set-cookie"]
    : [healthResp.headers["set-cookie"] ?? ""];
  const csrfCookie = setCookies.find((c) => c?.startsWith("resonance_csrf="));
  if (!csrfCookie) throw new Error(`No resonance_csrf cookie from /api/health. Set-Cookie: ${JSON.stringify(setCookies)}`);
  const csrfToken = csrfCookie.split(";")[0].replace("resonance_csrf=", "");

  console.log(`[AUTH] Redeeming invite code: ${INVITE_CODE}`);
  const redeemResp = await httpPost(
    `${BASE_URL}/api/public/invite/redeem`,
    { code: INVITE_CODE, termsAccepted: true },
    `resonance_csrf=${csrfToken}`,
    csrfToken,
  );
  if (redeemResp.statusCode < 200 || redeemResp.statusCode >= 300) {
    throw new Error(`Invite redeem failed: HTTP ${redeemResp.statusCode} — ${redeemResp.body.slice(0, 300)}`);
  }
  const sessionCookies = Array.isArray(redeemResp.headers["set-cookie"])
    ? redeemResp.headers["set-cookie"]
    : [redeemResp.headers["set-cookie"] ?? ""];
  const sessionCookie = sessionCookies.find((c) => c?.startsWith("resonance_session="));
  if (!sessionCookie) throw new Error(`No resonance_session cookie. Set-Cookie: ${JSON.stringify(sessionCookies)}`);
  const sessionToken = sessionCookie.split(";")[0];
  const cookieHeader = `resonance_csrf=${csrfToken}; ${sessionToken}`;
  console.log(`[AUTH] Authenticated OK. Cookie ready.`);
  return { csrfToken, cookieHeader };
}

// ── Session runner ──────────────────────────────────────────────────────────

const TERMINAL_STATUSES = new Set([
  "completed", "completed_with_errors", "knowledge_gap", "failed",
  "hardlocked", "hardlocked_reviewable", "withheld", "canned_withheld",
  "cancelled", "personal_advisory", "advisory", "advisory_fallback",
]);

async function runOneSession(
  auth: AuthContext,
  prompt: string,
  routeFamily: string,
  index: number,
): Promise<{ sessionId: number; status: string; publicationState: string | null; routeFamily: string }> {
  console.log(`\n[SESSION ${index + 1}/10] route_family=${routeFamily}`);
  console.log(`  Prompt: ${prompt.slice(0, 80)}...`);

  // 1. Create session (POST /api/public/run)
  const runResp = await httpPost(
    `${BASE_URL}/api/public/run`,
    { input: prompt, provider: "openai" },
    auth.cookieHeader,
    auth.csrfToken,
    60_000,
  );
  if (runResp.statusCode < 200 || runResp.statusCode >= 300) {
    throw new Error(`POST /api/public/run failed: HTTP ${runResp.statusCode} — ${runResp.body.slice(0, 300)}`);
  }
  const runBody = JSON.parse(runResp.body);
  const sessionId: number = runBody.sessionId ?? runBody.id;
  if (!sessionId) throw new Error(`No sessionId in run response: ${runResp.body.slice(0, 200)}`);
  console.log(`  Session created: id=${sessionId}`);

  // 2. Trigger auto-run
  const autoRunResp = await httpPost(
    `${BASE_URL}/api/public/sessions/${sessionId}/auto-run`,
    {},
    auth.cookieHeader,
    auth.csrfToken,
    30_000,
  );
  if (autoRunResp.statusCode >= 400) {
    const body = autoRunResp.body;
    // If already running or completed that's fine
    if (!body.includes("already_running") && !body.includes("already completed")) {
      console.warn(`  auto-run warning: HTTP ${autoRunResp.statusCode} — ${body.slice(0, 200)}`);
    }
  }
  console.log(`  Auto-run triggered. Polling...`);

  // 3. Poll for completion
  const deadline = Date.now() + SESSION_TIMEOUT_MS;
  let lastStatus = "in_progress";
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    try {
      const pollResp = await httpGet(
        `${BASE_URL}/api/sessions/${sessionId}`,
        auth.cookieHeader,
        30_000,
      );
      if (pollResp.statusCode === 200) {
        const sessionData = JSON.parse(pollResp.body);
        lastStatus = sessionData.status ?? "unknown";
        const pubState = sessionData.publicationState ?? sessionData.publication_state ?? null;
        if (TERMINAL_STATUSES.has(lastStatus)) {
          console.log(`  ✓ Completed: status=${lastStatus} publicationState=${pubState}`);
          return { sessionId, status: lastStatus, publicationState: pubState, routeFamily };
        }
        process.stdout.write(`  . status=${lastStatus}\r`);
      }
    } catch (e) {
      console.warn(`  Poll error: ${e}`);
    }
  }
  throw new Error(`Session ${sessionId} timed out after ${SESSION_TIMEOUT_MS / 60000} min. Last status: ${lastStatus}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ── DB reader ──────────────────────────────────────────────────────────────

async function readCertDiagnosticFromDb(sessionIds: number[]): Promise<
  Array<{
    sessionId: number;
    status: string;
    publicationState: string | null;
    lockedRouteFamily: string | null;
    routeProfile: string | null;
    certDiagnostic: Record<string, unknown> | null;
  }>
> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const res = await pool.query(`
      SELECT
        id,
        status,
        publication_state,
        adaptive_intelligence->>'lockedRouteFamily' as locked_route_family,
        adaptive_intelligence->>'routeProfile' as route_profile,
        adaptive_intelligence->'certificationDiagnostic' as cert_diagnostic
      FROM sessions
      WHERE id = ANY($1::int[])
      ORDER BY id
    `, [sessionIds]);
    return res.rows.map((r) => ({
      sessionId: r.id,
      status: r.status,
      publicationState: r.publication_state,
      lockedRouteFamily: r.locked_route_family,
      routeProfile: r.route_profile,
      certDiagnostic: r.cert_diagnostic ?? null,
    }));
  } finally {
    await pool.end();
  }
}

// ── Diagnostic table builder ────────────────────────────────────────────────

interface DiagnosticRow {
  session_id: number;
  route: string;
  publicationState: string;
  certified: boolean;
  spineIntegrityFailed: boolean;
  fourLayerFailed: boolean;
  trustDegraded: boolean;
  unresolvedContradiction: boolean;
  groundingIncomplete: boolean;
  deterministicCognitionDegraded: boolean;
  requiredPhaseDegraded: boolean;
  validatorBlocking: boolean;
}

function buildDiagnosticRow(
  sessionId: number,
  status: string,
  publicationState: string | null,
  lockedRouteFamily: string | null,
  routeProfile: string | null,
  certDiagnostic: Record<string, unknown> | null,
): DiagnosticRow {
  const cd = certDiagnostic as {
    forbidden?: boolean;
    blockers?: Record<string, boolean>;
  } | null;
  const b = cd?.blockers ?? {};
  const certified = publicationState === "certified";

  return {
    session_id: sessionId,
    route: lockedRouteFamily ?? routeProfile ?? "unknown",
    publicationState: publicationState ?? status,
    certified,
    spineIntegrityFailed: b.spine_integrity_failed_or_absent === true,
    fourLayerFailed: b.four_layer_enforcement_failed === true || b.four_layer_run_failed === true,
    trustDegraded:
      b.adversarial_failure_unrepaired === true ||
      b.accepted_unverified_claim === true ||
      b.false_authority_or_false_premise_material === true,
    unresolvedContradiction: b.unresolved_major_hypothesis_conflict === true,
    groundingIncomplete:
      b.epistemic_grounding_failed_or_absent === true || b.claim_build_failed === true,
    deterministicCognitionDegraded: b.dvc_not_certified === true,
    requiredPhaseDegraded: b.route_required_enforcement_skipped === true,
    validatorBlocking:
      b.semantic_validation_failed_or_absent === true ||
      b.selection_mode_multi_outcome_unresolved === true ||
      b.selection_mode_selection_failed === true ||
      b.critical_fragile_assumption_present === true ||
      b.expo_block_certification === true,
  };
}

function printTable(rows: DiagnosticRow[]): void {
  const COLS = [
    "session_id", "route", "publicationState", "certified",
    "spineIntegrityFailed", "fourLayerFailed", "trustDegraded",
    "unresolvedContradiction", "groundingIncomplete",
    "deterministicCognitionDegraded", "requiredPhaseDegraded", "validatorBlocking",
  ];
  const header = COLS.join("\t");
  console.log("\n" + "=".repeat(120));
  console.log("CERTIFICATION DIAGNOSTIC TABLE");
  console.log("=".repeat(120));
  console.log(header);
  console.log("-".repeat(120));
  for (const r of rows) {
    const vals = COLS.map((c) => {
      const v = (r as Record<string, unknown>)[c];
      return v === true ? "TRUE" : v === false ? "false" : String(v ?? "?");
    });
    console.log(vals.join("\t"));
  }
  console.log("=".repeat(120));
}

function analyzeBlockers(rows: DiagnosticRow[]): void {
  const BLOCKER_COLS: Array<keyof DiagnosticRow> = [
    "spineIntegrityFailed", "fourLayerFailed", "trustDegraded",
    "unresolvedContradiction", "groundingIncomplete",
    "deterministicCognitionDegraded", "requiredPhaseDegraded", "validatorBlocking",
  ];
  console.log("\n--- BLOCKER ANALYSIS ---");
  const stuckBlockers: string[] = [];
  for (const col of BLOCKER_COLS) {
    const allTrue = rows.every((r) => r[col] === true);
    const trueCount = rows.filter((r) => r[col] === true).length;
    const flag = allTrue ? " ← STUCK GLOBALLY" : "";
    console.log(`  ${col}: ${trueCount}/${rows.length} sessions TRUE${flag}`);
    if (allTrue) stuckBlockers.push(col);
  }
  console.log("\n--- CERTIFICATION SUMMARY ---");
  const certCount = rows.filter((r) => r.certified).length;
  console.log(`  Certified: ${certCount}/${rows.length}`);
  if (stuckBlockers.length > 0) {
    console.log("\n⚠️  STUCK BLOCKERS DETECTED — DO NOT PROCEED TO BENCHMARK");
    console.log("  The following blocker(s) are TRUE in ALL 10 sessions:");
    for (const b of stuckBlockers) console.log(`    • ${b}`);
    console.log("\n  Diagnosis required before the official 45-fixture benchmark.");
  } else {
    console.log("\n✓ NO BLOCKER IS SYSTEMATICALLY STUCK ACROSS ALL 10 SESSIONS.");
    console.log("  Pre-benchmark gate checklist item for certification diagnostic: SATISFIED.");
    console.log("  Ready to proceed to the official benchmark.");
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log(`[DIAG] Starting pre-official certification diagnostic run`);
  console.log(`[DIAG] Target: ${BASE_URL}`);
  console.log(`[DIAG] Invite code: ${INVITE_CODE}`);
  console.log(`[DIAG] Sessions to run: ${SESSIONS_TO_RUN.length}`);

  // Auth
  const auth = await bootstrapAuth();

  // Run sessions sequentially (rate-limit safe)
  const completedSessions: Array<{ sessionId: number; routeFamily: string }> = [];
  for (let i = 0; i < SESSIONS_TO_RUN.length; i++) {
    const { route_family, prompt } = SESSIONS_TO_RUN[i];
    try {
      const result = await runOneSession(auth, prompt, route_family, i);
      completedSessions.push({ sessionId: result.sessionId, routeFamily: route_family });
    } catch (err) {
      console.error(`\n[SESSION ${i + 1}] FAILED: ${err}`);
      // Continue with remaining sessions
    }
  }

  if (completedSessions.length === 0) {
    console.error("[DIAG] No sessions completed. Cannot produce diagnostic table.");
    process.exit(1);
  }

  console.log(`\n[DIAG] ${completedSessions.length} sessions completed. Reading certificationDiagnostic from DB...`);
  const sessionIds = completedSessions.map((s) => s.sessionId);
  const dbRows = await readCertDiagnosticFromDb(sessionIds);

  // Build diagnostic rows
  const diagRows: DiagnosticRow[] = [];
  for (const cs of completedSessions) {
    const dbRow = dbRows.find((r) => r.sessionId === cs.sessionId);
    if (!dbRow) {
      console.warn(`[DIAG] No DB row found for session ${cs.sessionId} — skipping`);
      continue;
    }
    if (!dbRow.certDiagnostic) {
      console.warn(`[DIAG] Session ${cs.sessionId}: certificationDiagnostic is NULL — the P2 write may not have fired`);
    }
    const row = buildDiagnosticRow(
      cs.sessionId,
      dbRow.status,
      dbRow.publicationState,
      dbRow.lockedRouteFamily,
      dbRow.routeProfile,
      dbRow.certDiagnostic,
    );
    diagRows.push(row);
  }

  printTable(diagRows);
  analyzeBlockers(diagRows);

  // Write results as JSON for reference
  const outPath = `/tmp/cert-diagnostic-${Date.now()}.json`;
  const { writeFileSync } = await import("fs");
  writeFileSync(outPath, JSON.stringify({ rows: diagRows, sessionIds, runAt: new Date().toISOString() }, null, 2));
  console.log(`\n[DIAG] Full JSON written to: ${outPath}`);
}

main().catch((err) => {
  console.error("[DIAG] Fatal error:", err);
  process.exit(1);
});
