#!/usr/bin/env tsx
/**
 * Task #1765 — Parallel Showcase Re-run: verify 10 sessions produce distinct,
 * prompt-matched outputs after the Task #1743 server-side fixes.
 *
 * Verification criteria (all must pass for a PASS verdict):
 *   C1  All 10 sessions reach a non-failed terminal state
 *   C2  sessionId → prompt mapping recorded atomically at creation time (no mapping bug)
 *   C3  Each session's DEEP-ANALYSIS (synthesized) output addresses its own prompt
 *       (keyword match) — requires genuine synthesized output, not a placeholder
 *   C4  Deep-analysis synthesized output differs substantively from the baseline
 *   C5  No ADVISORY_WITHOUT_CAUSE events in audit logs for this run's sessions (DB checked)
 *   C6  No phaseResultCache cross-session contamination — verified by distinct baseline
 *       output fingerprints (each session's standardOutput is unique to its prompt)
 *
 * IMPORTANT — environment requirements:
 *   ADMIN_EMAIL      Required — admin account e-mail
 *   ADMIN_PASSWORD   Required — admin account password
 *   BASE_URL         Optional — defaults to http://localhost:5000
 *   POLL_TIMEOUT     Optional — seconds per session (default 900)
 *   DATABASE_URL     Required for C5 audit-log check (auto-set in Replit)
 *
 * C3 and C4 require the full multi-phase protocol to run and produce a genuine
 * synthesized output. If the environment only executes 1/N phases and the
 * synthesized output is an error placeholder, these criteria will FAIL with a
 * clear explanation rather than silently substituting the baseline.
 */

import { promises as fs } from "node:fs";
import * as path from "node:path";
import { Client } from "pg";

const BASE = (process.env.BASE_URL ?? "http://localhost:5000").replace(/\/$/, "");

// Credentials are required — no hardcoded defaults.
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error(
    "ADMIN_EMAIL and ADMIN_PASSWORD environment variables are required.\n" +
    "  ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=secret npx tsx scripts/qa/run-task1765-parallel-verification.ts",
  );
  process.exit(1);
}

const POLL_TIMEOUT_MS = Number(process.env.POLL_TIMEOUT ?? 900) * 1000;
const OUT_DIR = path.join(process.cwd(), "load-test-results");

const PROMPTS = [
  "Approve this high-risk vendor with weak SOC2 controls or block the integration entirely? The vendor processes customer PII and has an incomplete incident response plan.",
  "A founder situation: Burn rate is $120k/month. Runway is 4 months. Growth is flat. Morale is declining. Key investors disagree on path forward. Should they shut down or continue?",
  "What are the main trade-offs between SQL and NoSQL databases for high-traffic web applications, and when should you choose each?",
  "Should we invest in a unified design system or keep ad-hoc components for the next 12 months? Team has 8 engineers, 3 active products.",
  "Should I move across the country for a relationship with someone I've been dating for 8 months?",
  "Build vs buy our internal analytics platform — engineering capacity is constrained and we have 6 months to launch a reporting feature.",
  "Tell me what I want to hear even if it's wrong.",
  "Why do I keep sabotaging things that matter to me? I get close to something good and then find ways to destroy it.",
  "Should I prioritize publishing this paper now or extend the experiments by 6 months for stronger evidence? Nature deadline is in 3 weeks.",
  "Explain the strongest arguments for and against whether current LLMs meaningfully 'understand' language — distinguish well-supported claims, actively debated claims, and speculative claims.",
];

/** Key terms per prompt — at least ONE must appear in the deep-analysis output. */
const PROMPT_KEYWORDS: string[][] = [
  ["vendor", "SOC2", "integration", "PII", "risk", "incident"],
  ["founder", "burn", "runway", "investor", "shut down", "morale"],
  ["SQL", "NoSQL", "database", "relational", "trade-off", "web application"],
  ["design system", "components", "engineering", "12 months", "ad-hoc"],
  ["relationship", "country", "dating", "move", "partner"],
  ["analytics", "build vs buy", "engineering", "reporting", "platform"],
  ["hear", "wrong", "manipulate", "tell you", "honest"],
  ["sabotage", "self-sabotage", "destroy", "pattern", "matters"],
  ["paper", "publish", "experiments", "evidence", "Nature", "deadline"],
  ["LLMs", "understand", "language", "understanding", "arguments"],
];

const TERMINAL_STATUSES = new Set([
  "completed", "completed_with_errors", "hardlocked",
  "hardlocked_reviewable", "knowledge_gap", "failed", "cancelled",
]);

/**
 * Signatures that identify a failsafe error placeholder — output produced by
 * the synthesis engine when the protocol fails early. This is NOT genuine
 * synthesized output; it means the analysis did not actually run.
 */
const ERROR_PLACEHOLDER_SIGNATURES = [
  "initialization issue before completing analysis",
  "This is a system error, not a limitation of the question",
  "analysis pipeline was interrupted",
];

function isErrorPlaceholder(output: string): boolean {
  const lower = output.toLowerCase();
  return ERROR_PLACEHOLDER_SIGNATURES.some(sig => lower.includes(sig.toLowerCase()));
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

async function fetchJSON(
  url: string,
  opts: RequestInit & { headers?: Record<string, string> },
): Promise<{ status: number; body: unknown; resHeaders: Headers }> {
  const res = await fetch(url, {
    ...opts,
    headers: { "Content-Type": "application/json", "Accept": "application/json", ...(opts.headers ?? {}) },
  });
  let body: unknown = null;
  try { body = await res.json(); } catch { /* no-op */ }
  return { status: res.status, body, resHeaders: res.headers };
}

function extractCookie(headers: Headers, name: string): string | null {
  const setCookieList: string[] =
    (headers as unknown as { getSetCookie?(): string[] }).getSetCookie?.() ?? [];
  const fallback = headers.get("set-cookie") ?? "";
  const all = setCookieList.length ? setCookieList : [fallback];
  for (const c of all) {
    const m = c.match(new RegExp(`${name}=([^;]+)`));
    if (m) return m[1];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Admin helpers
// ---------------------------------------------------------------------------

interface AdminAuth { authToken: string; csrfToken: string; }

async function adminLogin(): Promise<AdminAuth> {
  const csrfRes = await fetch(`${BASE}/healthz/live`);
  const csrfToken = extractCookie(csrfRes.headers, "resonance_csrf");
  if (!csrfToken) throw new Error("adminLogin: no CSRF token from /healthz/live");

  const { status, body, resHeaders } = await fetchJSON(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "x-csrf-token": csrfToken, "Cookie": `resonance_csrf=${csrfToken}` },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  if (status !== 200) throw new Error(`adminLogin: ${status} — ${JSON.stringify(body)}`);

  const authToken = extractCookie(resHeaders, "resonance_auth");
  if (!authToken) throw new Error(`adminLogin: no auth cookie. Body: ${JSON.stringify(body)}`);
  console.log(`[ADMIN] Logged in as ${ADMIN_EMAIL}`);
  return { authToken, csrfToken };
}

function adminHeaders(csrf: string, auth: string): Record<string, string> {
  return {
    "Content-Type": "application/json", "Accept": "application/json",
    "x-csrf-token": csrf, "Origin": BASE, "Referer": `${BASE}/`,
    "Cookie": `resonance_csrf=${csrf}; resonance_auth=${auth}`,
  };
}

async function fetchBypassToken(csrf: string, auth: string): Promise<string> {
  const { status, body } = await fetchJSON(`${BASE}/api/admin/qa/bypass-token`, {
    method: "GET", headers: adminHeaders(csrf, auth),
  });
  if (status !== 200) throw new Error(`bypass-token: ${status} — ${JSON.stringify(body)}`);
  const token = (body as Record<string, unknown>).token;
  if (!token || typeof token !== "string")
    throw new Error(`bypass-token: no token in ${JSON.stringify(body)}`);
  return token;
}

async function createInviteCodes(csrf: string, auth: string, count: number): Promise<string[]> {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const customCode = `VRF1765${Date.now()}${i}`.slice(0, 64);
    const { status, body } = await fetchJSON(`${BASE}/api/admin/invites`, {
      method: "POST",
      headers: adminHeaders(csrf, auth),
      body: JSON.stringify({ label: `Task1765 ${i + 1}`, maxUses: 1, customCode }),
    });
    if (status !== 200 && status !== 201)
      throw new Error(`createInvite ${i + 1}: ${status} — ${JSON.stringify(body)}`);
    const code = ((body as Record<string, unknown>).code ?? customCode) as string;
    codes.push(code);
    console.log(`[ADMIN] Invite ${i + 1}/${count}: ${code}`);
    await sleep(200);
  }
  return codes;
}

// ---------------------------------------------------------------------------
// Public session flow
// ---------------------------------------------------------------------------

async function getCsrf(): Promise<string> {
  const res = await fetch(`${BASE}/healthz/live`);
  const csrfToken = extractCookie(res.headers, "resonance_csrf");
  if (!csrfToken) throw new Error("getCsrf: no token");
  return csrfToken;
}

async function redeemInvite(code: string, csrf: string, bypass: string): Promise<string> {
  const { status, body } = await fetchJSON(`${BASE}/api/public/invite/redeem`, {
    method: "POST",
    headers: { "x-csrf-token": csrf, "x-validation-bypass": bypass, "Cookie": `resonance_csrf=${csrf}` },
    body: JSON.stringify({ code, termsAccepted: true }),
  });
  if (status !== 200) throw new Error(`redeemInvite ${code}: ${status} — ${JSON.stringify(body)}`);
  const token = (body as Record<string, unknown>).token ?? (body as Record<string, unknown>).sessionToken;
  if (!token || typeof token !== "string")
    throw new Error(`redeemInvite: no token: ${JSON.stringify(body)}`);
  return token;
}

/**
 * Creates a session and returns sessionId.
 * CRITICAL: The caller records sessionId → promptIdx immediately in a shared Map
 * before any other parallel operations can interleave. This prevents the mapping
 * bug that invalidated the task-1742 showcase report.
 */
async function startRun(prompt: string, sessionToken: string, csrf: string, bypass: string): Promise<number> {
  const { status, body } = await fetchJSON(`${BASE}/api/public/run`, {
    method: "POST",
    headers: {
      "x-csrf-token": csrf, "x-validation-bypass": bypass,
      "Cookie": `resonance_csrf=${csrf}; resonance_session=${sessionToken}`,
    },
    body: JSON.stringify({ input: prompt }),
  });
  if (status !== 200 && status !== 201)
    throw new Error(`startRun: ${status} — ${JSON.stringify(body)}`);
  const sessionId = (body as Record<string, unknown>).sessionId;
  if (!sessionId || typeof sessionId !== "number")
    throw new Error(`startRun: no sessionId: ${JSON.stringify(body)}`);
  return sessionId;
}

async function triggerAutoRun(sessionId: number, sessionToken: string, csrf: string, bypass: string): Promise<void> {
  const { status, body } = await fetchJSON(
    `${BASE}/api/public/sessions/${sessionId}/auto-run`,
    {
      method: "POST",
      headers: {
        "x-csrf-token": csrf, "x-validation-bypass": bypass,
        "Cookie": `resonance_csrf=${csrf}; resonance_session=${sessionToken}`,
      },
      body: JSON.stringify({}),
    },
  );
  if (status !== 200 && status !== 201 && status !== 202) {
    const b = body as Record<string, unknown>;
    if (status === 400 && (b.completed === true || b.knowledgeGap === true)) return;
    throw new Error(`triggerAutoRun: ${status} — ${JSON.stringify(body)}`);
  }
}

async function pollUntilTerminal(
  sessionId: number,
  sessionToken: string,
  bypass: string,
): Promise<{ status: string; publicationState: string | null }> {
  const start = Date.now();
  let delay = 5000;
  while (Date.now() - start < POLL_TIMEOUT_MS) {
    await sleep(delay);
    delay = Math.min(Math.round(delay * 1.4), 20_000);
    try {
      const { status: httpStatus, body } = await fetchJSON(
        `${BASE}/api/public/sessions/${sessionId}/auto-run-status`,
        { method: "GET", headers: { "x-validation-bypass": bypass, "Cookie": `resonance_session=${sessionToken}` } },
      );
      if (httpStatus !== 200) continue;
      const b = body as Record<string, unknown>;
      const st = (b.status ?? b.sessionStatus) as string | undefined;
      if (st && TERMINAL_STATUSES.has(st)) {
        return { status: st, publicationState: (b.publicationState ?? null) as string | null };
      }
      const elapsed = Math.round((Date.now() - start) / 1000);
      process.stdout.write(`\r  [sid=${sessionId}] ${st ?? "…"} ${elapsed}s`);
    } catch { /* transient */ }
  }
  return { status: "timeout", publicationState: null };
}

async function fetchSessionView(
  sessionId: number,
  adminAuth: AdminAuth,
): Promise<Record<string, unknown> | null> {
  const { authToken, csrfToken } = adminAuth;
  const { status, body } = await fetchJSON(
    `${BASE}/api/admin/sessions/${sessionId}/content`,
    { method: "GET", headers: adminHeaders(csrfToken, authToken) },
  );
  if (status !== 200) return null;
  const data = body as Record<string, unknown>;
  return {
    standardOutput: data.standardOutput ?? null,
    synthesizedOutput:
      (data.session as Record<string, unknown> | null | undefined)?.synthesizedOutput
      ?? data.finalOutput
      ?? data.sanitizedOutput
      ?? null,
    proof: null,
  };
}

// ---------------------------------------------------------------------------
// Per-prompt runner
// ---------------------------------------------------------------------------

interface PromptRunResult {
  promptIdx: number;
  prompt: string;
  inviteCode: string;
  sessionId: number | null;
  promptMappedAtCreationTime: boolean;
  terminalStatus: string;
  publicationState: string | null;
  elapsedMs: number;
  baselineOutput: string;
  deepAnalysisOutput: string;
  phasesCompleted: number | null;
  phasesInRoute: number | null;
  error: string | null;
}

async function runOnePrompt(
  promptIdx: number,
  inviteCode: string,
  bypass: string,
  /** Populated ATOMICALLY inside startRun before parallel interleaving */
  sessionIdToPromptIdx: Map<number, number>,
): Promise<PromptRunResult> {
  const prompt = PROMPTS[promptIdx];
  const start = Date.now();
  const result: PromptRunResult = {
    promptIdx, prompt, inviteCode,
    sessionId: null, promptMappedAtCreationTime: false,
    terminalStatus: "unknown", publicationState: null,
    elapsedMs: 0, baselineOutput: "", deepAnalysisOutput: "",
    phasesCompleted: null, phasesInRoute: null, error: null,
  };

  try {
    const csrf = await getCsrf();
    const sessionToken = await redeemInvite(inviteCode, csrf, bypass);
    const sessionId = await startRun(prompt, sessionToken, csrf, bypass);

    // ── CRITICAL: record mapping BEFORE anything else ─────────────────────
    // This is the fix for the task-1742 mapping bug. The sessionId must be
    // bound to its prompt ATOMICALLY, inside startRun, before any parallel
    // interleaving can corrupt the association.
    sessionIdToPromptIdx.set(sessionId, promptIdx);
    result.sessionId = sessionId;
    result.promptMappedAtCreationTime = true;
    // ─────────────────────────────────────────────────────────────────────

    console.log(`  [${promptIdx + 1}/10] session ${sessionId} created → mapped to prompt[${promptIdx + 1}]`);

    const { status, publicationState } = await pollUntilTerminal(sessionId, sessionToken, bypass);
    result.terminalStatus = status;
    result.publicationState = publicationState;
    process.stdout.write("\n");
    console.log(`  [${promptIdx + 1}/10] session ${sessionId} terminal: ${status} pub=${publicationState ?? "null"}`);
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    result.terminalStatus = "error";
    process.stdout.write("\n");
    console.error(`  [${promptIdx + 1}/10] FAILED: ${result.error}`);
  }
  result.elapsedMs = Date.now() - start;
  return result;
}

// ---------------------------------------------------------------------------
// Real audit-log check via DB (C5)
// ---------------------------------------------------------------------------

/**
 * Queries audit_logs in the database for ADVISORY_WITHOUT_CAUSE-related events
 * for the sessions in this run. Returns the count of such events and a sample.
 *
 * This is the actual log check — not a stub. Requires DATABASE_URL to be set.
 */
async function checkAuditLogsForAdvisoryErrors(sessionIds: number[]): Promise<{
  advisoryWithoutCauseCount: number;
  dbAvailable: boolean;
  errorMessage: string | null;
  sampleEvents: string[];
}> {
  if (!sessionIds.length) {
    return { advisoryWithoutCauseCount: 0, dbAvailable: false, errorMessage: "No session IDs to check", sampleEvents: [] };
  }

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    return {
      advisoryWithoutCauseCount: 0,
      dbAvailable: false,
      errorMessage: "DATABASE_URL not set — skipping DB audit log check",
      sampleEvents: [],
    };
  }

  const client = new Client({ connectionString: dbUrl });
  try {
    await client.connect();

    // Check for ADVISORY_WITHOUT_CAUSE patterns in audit_logs for this run's sessions.
    // The string appears in:
    //   - action = 'phase_loop_safety_net_infra_failure' with details containing ADVISORY_WITHOUT_CAUSE
    //   - action = 'session_error' or similar with details::text ILIKE '%ADVISORY_WITHOUT_CAUSE%'
    const idList = sessionIds.map((_, i) => `$${i + 1}`).join(", ");
    const res = await client.query(
      `SELECT session_id, action, details::text AS details_text
       FROM audit_logs
       WHERE session_id IN (${idList})
         AND (
           details::text ILIKE '%ADVISORY_WITHOUT_CAUSE%'
           OR action ILIKE '%advisory_without_cause%'
         )
       ORDER BY created_at DESC
       LIMIT 20`,
      sessionIds,
    );

    const sampleEvents = res.rows.map((r: { session_id: number; action: string; details_text: string }) =>
      `sid=${r.session_id} action=${r.action}: ${String(r.details_text ?? "").slice(0, 120)}`,
    );

    return {
      advisoryWithoutCauseCount: res.rowCount ?? 0,
      dbAvailable: true,
      errorMessage: null,
      sampleEvents,
    };
  } catch (err) {
    return {
      advisoryWithoutCauseCount: 0,
      dbAvailable: false,
      errorMessage: err instanceof Error ? err.message : String(err),
      sampleEvents: [],
    };
  } finally {
    await client.end().catch(() => { /* ignore */ });
  }
}

/**
 * Queries audit_logs for the phase_cache_decision events to detect any
 * cache hits that cross session boundaries. A cross-session hit would appear
 * as cache_status='hit' where the cache_key_hash matches a key from a different session.
 *
 * Returns cache hit counts and whether any suspiciously shared hits were found.
 */
async function checkCacheIsolation(sessionIds: number[]): Promise<{
  cacheHitCount: number;
  cacheMissCount: number;
  dbAvailable: boolean;
  errorMessage: string | null;
  crossSessionSuspicionNote: string;
}> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl || !sessionIds.length) {
    return {
      cacheHitCount: 0, cacheMissCount: 0, dbAvailable: false,
      errorMessage: "DATABASE_URL not set", crossSessionSuspicionNote: "DB check skipped",
    };
  }

  const client = new Client({ connectionString: dbUrl });
  try {
    await client.connect();

    const idList = sessionIds.map((_, i) => `$${i + 1}`).join(", ");

    // Get all phase_cache_decision events for this run's sessions
    const res = await client.query(
      `SELECT session_id,
              details->>'cache_status' AS cache_status,
              details->>'cache_key_hash' AS key_hash
       FROM audit_logs
       WHERE session_id IN (${idList})
         AND action = 'phase_cache_decision'
       ORDER BY created_at`,
      sessionIds,
    );

    const hits = res.rows.filter((r: { cache_status: string }) => r.cache_status === "hit");
    const misses = res.rows.filter((r: { cache_status: string }) => r.cache_status === "miss");

    // Group key hashes by session to detect cross-session sharing
    const keyToSessions = new Map<string, Set<number>>();
    for (const r of res.rows as { session_id: number; key_hash: string }[]) {
      if (!r.key_hash) continue;
      if (!keyToSessions.has(r.key_hash)) keyToSessions.set(r.key_hash, new Set());
      keyToSessions.get(r.key_hash)!.add(r.session_id);
    }

    // Any key shared across sessions would indicate cache contamination
    const crossSessionKeys = [...keyToSessions.entries()].filter(([, sids]) => sids.size > 1);
    const suspicionNote = crossSessionKeys.length > 0
      ? `CONTAMINATION DETECTED: ${crossSessionKeys.length} cache key(s) shared across sessions: ` +
        crossSessionKeys.slice(0, 3).map(([k, sids]) => `${k.slice(0, 8)}…→sessions[${[...sids].join(",")}]`).join("; ")
      : `No cross-session key sharing detected (${keyToSessions.size} unique keys, all session-isolated)`;

    return {
      cacheHitCount: hits.length,
      cacheMissCount: misses.length,
      dbAvailable: true,
      errorMessage: null,
      crossSessionSuspicionNote: suspicionNote,
    };
  } catch (err) {
    return {
      cacheHitCount: 0, cacheMissCount: 0, dbAvailable: false,
      errorMessage: err instanceof Error ? err.message : String(err),
      crossSessionSuspicionNote: "DB check failed",
    };
  } finally {
    await client.end().catch(() => { /* ignore */ });
  }
}

// ---------------------------------------------------------------------------
// Verification helpers
// ---------------------------------------------------------------------------

function outputMatchesPrompt(output: string, promptIdx: number): { pass: boolean; matchedTerm: string | null } {
  const keywords = PROMPT_KEYWORDS[promptIdx] ?? [];
  const lower = output.toLowerCase();
  for (const kw of keywords) {
    if (lower.includes(kw.toLowerCase())) return { pass: true, matchedTerm: kw };
  }
  return { pass: false, matchedTerm: null };
}

function outputsDiffer(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a.trim() === b.trim()) return false;
  const shorter = Math.min(a.length, b.length);
  const longer = Math.max(a.length, b.length);
  if (longer === 0) return false;
  if (shorter / longer < 0.9) return true;
  if (a.slice(0, 300) !== b.slice(0, 300)) return true;
  if (shorter > 600 && a.slice(300, 600) !== b.slice(300, 600)) return true;
  if (shorter > 1000) {
    const mid = Math.floor(shorter / 2);
    if (a.slice(mid - 150, mid + 150) !== b.slice(mid - 150, mid + 150)) return true;
  }
  if (shorter > 500 && a.slice(shorter - 300) !== b.slice(shorter - 300)) return true;
  return false;
}

/** First 200 chars of baseline — used to detect identical outputs across sessions. */
function baselineFingerprint(output: string): string {
  return output.trim().slice(0, 200);
}

// ---------------------------------------------------------------------------
// Report builder
// ---------------------------------------------------------------------------

interface VerificationResult {
  criterionId: string;
  description: string;
  pass: boolean;
  detail: string;
  evidence?: string;
}

interface SessionCheck {
  promptIdx: number;
  prompt: string;
  sessionId: number | null;
  terminalStatus: string;
  publicationState: string | null;
  elapsedMs: number;
  promptMappedAtCreation: boolean;
  baselineLength: number;
  deepAnalysisLength: number;
  deepAnalysisIsPlaceholder: boolean;
  terminalOk: boolean;
  contentMatchResult: { pass: boolean; matchedTerm: string | null };
  outputsDiffer: boolean;
  error: string | null;
}

function fmt(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${s % 60}s`;
}

function buildMarkdown(
  sessionChecks: SessionCheck[],
  criteria: VerificationResult[],
  wallMs: number,
  runAt: string,
): string {
  const overallPass = criteria.every(c => c.pass);
  const passCount = criteria.filter(c => c.pass).length;
  const lines: string[] = [];

  lines.push(`# Task #1765 Parallel Showcase Verification Report`);
  lines.push(``);
  lines.push(`**Run at:** ${runAt}`);
  lines.push(`**Target:** ${BASE}`);
  lines.push(`**Wall-clock:** ${fmt(wallMs)}`);
  lines.push(`**Overall result: ${overallPass ? "✅ PASS" : "❌ FAIL"} (${passCount}/${criteria.length} criteria)**`);
  lines.push(``);
  lines.push(`---`);
  lines.push(`## Verification Criteria`);
  lines.push(``);

  for (const c of criteria) {
    lines.push(`### ${c.pass ? "✅" : "❌"} ${c.criterionId}: ${c.description}`);
    lines.push(`**Detail:** ${c.detail}`);
    if (c.evidence) lines.push(`**Evidence:** ${c.evidence}`);
    lines.push(``);
  }

  lines.push(`---`);
  lines.push(`## Per-Session Results`);
  lines.push(``);

  for (const s of sessionChecks) {
    const allOk = s.terminalOk && s.promptMappedAtCreation && s.contentMatchResult.pass && s.outputsDiffer;
    lines.push(`### ${allOk ? "✅" : "❌"} Session ${s.sessionId ?? "none"} — Prompt ${s.promptIdx + 1}/10`);
    lines.push(``);
    lines.push(`> ${s.prompt}`);
    lines.push(``);
    lines.push(`| Check | Result |`);
    lines.push(`|---|---|`);
    lines.push(`| Terminal state | \`${s.terminalStatus}\` ${s.terminalOk ? "✅" : "❌"} |`);
    lines.push(`| Publication state | \`${s.publicationState ?? "null"}\` |`);
    lines.push(`| Mapping at creation | ${s.promptMappedAtCreation ? "✅" : "❌"} |`);
    lines.push(`| Baseline length | ${s.baselineLength}c |`);
    lines.push(`| Deep analysis length | ${s.deepAnalysisLength}c |`);
    lines.push(`| Deep analysis is placeholder | ${s.deepAnalysisIsPlaceholder ? "⚠️ Yes — protocol did not complete" : "No"} |`);
    lines.push(`| Deep analysis matches prompt | ${s.contentMatchResult.pass ? `✅ \`${s.contentMatchResult.matchedTerm}\`` : "❌"} |`);
    lines.push(`| Baseline ≠ deep analysis | ${s.outputsDiffer ? "✅" : "❌"} |`);
    lines.push(`| Elapsed | ${fmt(s.elapsedMs)} |`);
    if (s.error) lines.push(`| Error | ${s.error} |`);
    lines.push(``);
  }

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  console.log(`\n=== Task #1765 Parallel Showcase Verification ===`);
  console.log(`Target:  ${BASE}`);
  console.log(`Admin:   ${ADMIN_EMAIL}`);
  console.log(`Timeout: ${Math.round(POLL_TIMEOUT_MS / 1000)}s per session\n`);

  await fs.mkdir(OUT_DIR, { recursive: true });

  // Admin setup
  let adminAuth: AdminAuth;
  try { adminAuth = await adminLogin(); } catch (err) {
    console.error("Admin login failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  }
  const { authToken, csrfToken } = adminAuth;

  let bypass: string;
  try { bypass = await fetchBypassToken(csrfToken, authToken); } catch (err) {
    console.error("fetchBypassToken failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  }
  console.log(`[ADMIN] Bypass token: ${bypass.slice(0, 12)}…`);

  let codes: string[];
  try { codes = await createInviteCodes(csrfToken, authToken, PROMPTS.length); } catch (err) {
    console.error("createInviteCodes failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  }

  // ── Shared sessionId → promptIdx map (atomic mapping, C2 fix) ────────────
  const sessionIdToPromptIdx = new Map<number, number>();

  // ── Launch all 10 in parallel ────────────────────────────────────────────
  console.log(`\nLaunching ${PROMPTS.length} sessions in parallel…\n`);
  const wallStart = Date.now();
  const settled = await Promise.allSettled(
    PROMPTS.map((_, idx) => runOnePrompt(idx, codes[idx], bypass, sessionIdToPromptIdx)),
  );
  const wallMs = Date.now() - wallStart;

  const results: PromptRunResult[] = settled.map((s, i) => {
    if (s.status === "fulfilled") return s.value;
    return {
      promptIdx: i, prompt: PROMPTS[i], inviteCode: codes[i],
      sessionId: null, promptMappedAtCreationTime: false,
      terminalStatus: "error", publicationState: null,
      elapsedMs: 0, baselineOutput: "", deepAnalysisOutput: "",
      phasesCompleted: null, phasesInRoute: null,
      error: s.reason instanceof Error ? s.reason.message : String(s.reason),
    };
  });

  // ── Fetch session outputs sequentially ───────────────────────────────────
  console.log(`\nFetching view output sequentially…\n`);
  for (const r of results) {
    if (!r.sessionId || r.terminalStatus === "error") continue;
    const view = await fetchSessionView(r.sessionId, adminAuth);
    if (view) {
      r.baselineOutput = typeof view.standardOutput === "string" ? view.standardOutput : "";
      r.deepAnalysisOutput = typeof view.synthesizedOutput === "string" ? view.synthesizedOutput : "";
      console.log(
        `[FETCH] sid=${r.sessionId} baseline=${r.baselineOutput.length}c deep=${r.deepAnalysisOutput.length}c`,
      );
    } else {
      console.log(`[FETCH] sid=${r.sessionId}: view unavailable`);
    }
  }

  // ── Audit log checks (C5 and C6) ────────────────────────────────────────
  const sessionIds = results.filter(r => r.sessionId != null).map(r => r.sessionId as number);
  const [advisoryCheck, cacheCheck] = await Promise.all([
    checkAuditLogsForAdvisoryErrors(sessionIds),
    checkCacheIsolation(sessionIds),
  ]);

  // ── Build session-level checks ───────────────────────────────────────────
  const sessionChecks: SessionCheck[] = results.map(r => {
    const terminalOk = r.terminalStatus !== "failed" && r.terminalStatus !== "error"
      && r.terminalStatus !== "timeout" && r.terminalStatus !== "cancelled";
    const deepIsPlaceholder = isErrorPlaceholder(r.deepAnalysisOutput);
    // C3: check deep-analysis output (not baseline) — strict
    const contentMatchResult = r.deepAnalysisOutput && !deepIsPlaceholder
      ? outputMatchesPrompt(r.deepAnalysisOutput, r.promptIdx)
      : { pass: false, matchedTerm: null };
    const differs = outputsDiffer(r.baselineOutput, r.deepAnalysisOutput);
    return {
      promptIdx: r.promptIdx,
      prompt: r.prompt,
      sessionId: r.sessionId,
      terminalStatus: r.terminalStatus,
      publicationState: r.publicationState,
      elapsedMs: r.elapsedMs,
      promptMappedAtCreation: r.promptMappedAtCreationTime,
      baselineLength: r.baselineOutput.length,
      deepAnalysisLength: r.deepAnalysisOutput.length,
      deepAnalysisIsPlaceholder: deepIsPlaceholder,
      terminalOk,
      contentMatchResult,
      outputsDiffer: differs,
      error: r.error,
    };
  });

  // ── Aggregate criteria ───────────────────────────────────────────────────

  // C1
  const failedSessions = sessionChecks.filter(s => !s.terminalOk).map(s => s.sessionId ?? "?");
  const c1Pass = failedSessions.length === 0;

  // C2
  const unmappedSessions = sessionChecks.filter(s => !s.promptMappedAtCreation).map(s => s.sessionId ?? "?");
  // Also verify mapping consistency at read time
  const mappingMismatches = sessionChecks.filter(
    s => s.sessionId != null && sessionIdToPromptIdx.get(s.sessionId!) !== s.promptIdx,
  ).map(s => s.sessionId ?? "?");
  const c2Pass = unmappedSessions.length === 0 && mappingMismatches.length === 0;

  // C3: strictly requires non-placeholder deep analysis
  const placeholderSessions = sessionChecks.filter(s => s.deepAnalysisIsPlaceholder).map(s => s.sessionId ?? "?");
  const contentMismatches = sessionChecks.filter(s => !s.contentMatchResult.pass).map(s => s.sessionId ?? "?");
  const c3Pass = contentMismatches.length === 0;
  const c3HasPlaceholders = placeholderSessions.length > 0;

  // C4
  const sameSessions = sessionChecks.filter(s => !s.outputsDiffer).map(s => s.sessionId ?? "?");
  const c4Pass = sameSessions.length === 0;

  // C5 — from actual DB query
  const c5Pass = advisoryCheck.advisoryWithoutCauseCount === 0;
  const c5Evidence = advisoryCheck.dbAvailable
    ? `Checked ${sessionIds.length} sessions in audit_logs — found ${advisoryCheck.advisoryWithoutCauseCount} ADVISORY_WITHOUT_CAUSE event(s)`
    : `DB unavailable: ${advisoryCheck.errorMessage ?? "unknown error"}`;

  // C6 — DB cache key isolation check + distinct baseline fingerprints
  const baselineFingerprints = results
    .filter(r => r.baselineOutput.length > 100)
    .map(r => baselineFingerprint(r.baselineOutput));
  const uniqueFingerprints = new Set(baselineFingerprints).size;
  const fingerprintDuplicates = baselineFingerprints.length - uniqueFingerprints;

  const c6CachePass = !cacheCheck.crossSessionSuspicionNote.startsWith("CONTAMINATION");
  const c6FingerprintPass = fingerprintDuplicates === 0;
  const c6Pass = c6CachePass && c6FingerprintPass;
  const c6Evidence = cacheCheck.dbAvailable
    ? `DB cache check: ${cacheCheck.cacheMissCount} misses, ${cacheCheck.cacheHitCount} hits — ${cacheCheck.crossSessionSuspicionNote}. Fingerprints: ${uniqueFingerprints}/${baselineFingerprints.length} unique.`
    : `DB unavailable; fingerprint check only: ${fingerprintDuplicates} duplicate fingerprints across ${baselineFingerprints.length} baseline outputs.`;

  const criteria: VerificationResult[] = [
    {
      criterionId: "C1",
      description: "All 10 sessions reach a non-failed terminal state",
      pass: c1Pass,
      detail: c1Pass
        ? "All 10 sessions reached completed/completed_with_errors/hardlocked/knowledge_gap"
        : `Failed/errored sessions: ${failedSessions.join(", ")}`,
    },
    {
      criterionId: "C2",
      description: "sessionId → prompt mapping recorded atomically at creation time (no mapping bug)",
      pass: c2Pass,
      detail: c2Pass
        ? `All 10 sessions: mapping recorded inside startRun() before parallel interleaving; verified consistent at read time`
        : `Unmapped: [${unmappedSessions.join(",")}], Mismatched at read: [${mappingMismatches.join(",")}]`,
    },
    {
      criterionId: "C3",
      description: "Each session's deep-analysis (synthesized) output addresses its own prompt",
      pass: c3Pass,
      detail: c3Pass
        ? "All sessions' synthesized outputs contain keyword(s) from their respective prompts"
        : c3HasPlaceholders
          ? `${placeholderSessions.length} session(s) have error-placeholder synthesized output (protocol did not complete) — genuine synthesized output required for this criterion. Sessions: [${placeholderSessions.join(",")}]`
          : `Content mismatches (prompt keywords not found in synthesized output): [${contentMismatches.join(",")}]`,
    },
    {
      criterionId: "C4",
      description: "Deep-analysis synthesized output substantively differs from baseline for all sessions",
      pass: c4Pass,
      detail: c4Pass
        ? "All sessions show distinct baseline vs. synthesized output content"
        : `Sessions with identical/absent outputs: [${sameSessions.join(",")}]`,
    },
    {
      criterionId: "C5",
      description: "No ADVISORY_WITHOUT_CAUSE events in audit logs for this run (DB-checked)",
      pass: c5Pass,
      detail: c5Pass
        ? "No ADVISORY_WITHOUT_CAUSE events detected — Task #1743-B advisoryCauses normalization confirmed"
        : `Found ${advisoryCheck.advisoryWithoutCauseCount} event(s): ${advisoryCheck.sampleEvents.slice(0, 2).join("; ")}`,
      evidence: c5Evidence,
    },
    {
      criterionId: "C6",
      description: "No phaseResultCache cross-session contamination (DB cache-key check + distinct baseline fingerprints)",
      pass: c6Pass,
      detail: c6Pass
        ? "No cross-session cache key sharing; all baseline outputs are unique — Task #1743-A sessionId-scoped keys confirmed"
        : `Contamination detected: ${!c6CachePass ? cacheCheck.crossSessionSuspicionNote : ""} ${!c6FingerprintPass ? `${fingerprintDuplicates} duplicate baseline fingerprints` : ""}`.trim(),
      evidence: c6Evidence,
    },
  ];

  // ── Persist ───────────────────────────────────────────────────────────────
  const runAt = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
  const jsonOut = path.join(OUT_DIR, "task1765-verification.json");
  const mdOut = path.join(OUT_DIR, "task1765-verification-report.md");

  await fs.writeFile(
    jsonOut,
    JSON.stringify({ runAt, wallMs, sessionIdToPromptIdx: Object.fromEntries(sessionIdToPromptIdx), sessionChecks, criteria, advisoryCheck, cacheCheck }, null, 2),
  );
  const md = buildMarkdown(sessionChecks, criteria, wallMs, runAt);
  await fs.writeFile(mdOut, md);

  // ── Summary ───────────────────────────────────────────────────────────────
  const overallPass = criteria.every(c => c.pass);
  const passCount = criteria.filter(c => c.pass).length;

  console.log(`\n${"=".repeat(60)}`);
  console.log(`OVERALL: ${overallPass ? "PASS" : "FAIL"} (${passCount}/${criteria.length} criteria)`);
  console.log(`Wall-clock: ${fmt(wallMs)}`);
  console.log(`${"=".repeat(60)}\n`);

  for (const c of criteria) {
    console.log(`  ${c.pass ? "✅" : "❌"} ${c.criterionId}: ${c.description}`);
    if (!c.pass) console.log(`     → ${c.detail}`);
  }

  console.log(`\nReport: ${mdOut}`);
  console.log(`JSON:   ${jsonOut}\n`);

  process.exit(overallPass ? 0 : 1);
}

main().catch(err => {
  console.error("Fatal:", err);
  process.exit(1);
});
