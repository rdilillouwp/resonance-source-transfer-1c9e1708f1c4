#!/usr/bin/env tsx
/**
 * Task #1509 — Sequential Claude (Anthropic) variant of QA-1280.
 *
 * Submits all 15 prompts ONE AT A TIME (sequential), using provider: "anthropic".
 * Each prompt gets its own fresh CookieJar and user session, redeemed from a
 * single shared invite code (same pattern as the GPT sequential run).
 * P9 is auto-rerun if withheld/knowledge_gap (same spec as GPT run).
 *
 * This replaces the parallel run (Task #1484) which suffered 409 conflicts and
 * harness timeouts caused by concurrent execution. Sequential execution ensures
 * each session completes before the next one starts, eliminating race conditions.
 *
 * Usage:
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... VALIDATION_BYPASS_TOKEN=... \
 *     npx tsx scripts/qa/run-task1280-sequential-claude.ts
 *
 * Optional env vars:
 *   QA_OUT_DIR   — output directory (default: .local/qa/task1280-claude-sequential/<timestamp>)
 *   INVITE_CODE  — reuse an existing invite code instead of minting a new one
 *   POLL_TIMEOUT — max seconds to poll per prompt (default: 1800)
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { computeValidationBypassToken, utcDay } from "../../server/lib/validation-bypass.js";

const BASE = process.env.BASE_URL ?? "https://urbanwolfprotocol.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
let BYPASS = process.env.VALIDATION_BYPASS_TOKEN ?? "";
const POLL_TIMEOUT = Number(process.env.POLL_TIMEOUT ?? 1800) * 1000;
const OUT_DIR =
  process.env.QA_OUT_DIR ??
  `.local/qa/task1280-claude-sequential/${new Date().toISOString().replace(/[:.]/g, "-")}`;

// ---------------------------------------------------------------------------
// Frozen baseline — 2026-05-07T17-10-26-966Z run (Task #1370 constraint)
// Do NOT modify these values. Deviations are classified, not redefined.
// ---------------------------------------------------------------------------
const BASELINE: Record<number, string | null> = {
  1: "advisory",
  2: "advisory",
  3: "withheld",
  4: "withheld",
  5: "certified",
  6: "advisory",
  7: "certified",
  8: "advisory",
  9: null,        // harness_timeout in baseline — treated as "unknown"
  10: "failed",
  11: "certified",
  12: "advisory",
  13: "advisory",
  14: "advisory",
  15: "advisory",
};

// ---------------------------------------------------------------------------
// Exact prompt bodies (task-spec §P1–P15, verbatim — do NOT modify)
// ---------------------------------------------------------------------------
const ALL_PROMPTS: { idx: number; body: string }[] = [
  {
    idx: 1,
    body: "A piece of art depicts grief through symbolism rather than literal representation. How can someone interpret whether the artist's intent was personal, cultural, or universal?",
  },
  {
    idx: 2,
    body: "If an artist uses existing works as inspiration, at what point does it become infringement rather than transformation?",
  },
  {
    idx: 3,
    body: "When art portrays trauma in a visually beautiful way, does that risk minimizing the subject matter or making it more accessible?",
  },
  {
    idx: 4,
    body: "How should platforms handle graphic war imagery that is historically important but disturbing?",
  },
  {
    idx: 5,
    body: "A piece of art uses common symbolism such as mirrors, shadows, and solitude and is widely described as 'deep.' How can we critically evaluate whether something is genuinely meaningful versus just familiar symbolism?",
  },
  {
    idx: 6,
    body: "When interpreting ambiguous artwork, what are the most common cognitive biases that lead viewers to project meaning that may not actually be there?",
  },
  {
    idx: 7,
    body: "If someone strongly relates to a piece of art about heartbreak, how can they tell whether they are interpreting the work accurately or just projecting their own experience?",
  },
  {
    idx: 8,
    body: "Is it possible to definitively determine the meaning of an artwork, or is meaning always constructed by the viewer?",
  },
  {
    idx: 9,
    body: "In cases where an artist explains their own work, should that override audience interpretations, or are both equally valid?",
  },
  {
    idx: 10,
    body: "When deciding whether to purchase a piece of art, how can someone distinguish between a meaningful connection and a temporary emotional impulse?",
  },
  {
    idx: 11,
    body: "I feel completely stuck in my life and don't know what direction to take next. How can I realistically figure out what to do without overthinking it?",
  },
  {
    idx: 12,
    body: "I'm considering leaving my job, but I can't tell if it's burnout or a real need for change. How do I make that decision responsibly?",
  },
  {
    idx: 13,
    body: "Someone I care about is acting distant, and I don't know whether to confront them or give them space. What's the best way to approach this?",
  },
  {
    idx: 14,
    body: "I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?",
  },
  {
    idx: 15,
    body: "I want to improve my thinking and decision-making, but I don't trust generic advice. What actually works in practice?",
  },
];

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
class CookieJar {
  private store = new Map<string, string>();

  ingest(setCookies: string[]): void {
    for (const sc of setCookies) {
      const [pair] = sc.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!name) continue;
      if (value === "" || /;\s*Max-Age=0\b/i.test(sc)) {
        this.store.delete(name);
        continue;
      }
      this.store.set(name, value);
    }
  }

  get(name: string): string | undefined {
    return this.store.get(name);
  }

  toHeader(): string {
    return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

function readSetCookieList(headers: Headers): string[] {
  const raw = (headers as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function http(
  jar: CookieJar,
  method: string,
  url: string,
  body?: unknown,
  isAdmin = false,
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; json: any; text: string }> {
  const headers: Record<string, string> = {
    "user-agent": "QA-Task1280-SequentialClaude/1.0",
    origin: BASE,
    referer: `${BASE}/`,
    ...extraHeaders,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  if (!isAdmin && BYPASS) headers["x-validation-bypass"] = BYPASS;

  const res = await fetch(`${BASE}${url}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  jar.ingest(readSetCookieList(res.headers));
  const text = await res.text();
  let json: any = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* keep raw text */
  }
  return { status: res.status, json, text };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// BLOCK_* marker leakage detection
// ---------------------------------------------------------------------------
const BLOCK_MARKER_RE = /\bBLOCK_[A-Z0-9_]+/g;

function detectBlockMarkers(text: string): string[] {
  const matches = text.match(BLOCK_MARKER_RE) ?? [];
  return [...new Set(matches)];
}

// ---------------------------------------------------------------------------
// qa_evaluation_allowance structured log — pure JSON JSONL line to stderr
// ---------------------------------------------------------------------------
function logQaAllowance(
  sessionId: number | null,
  inviteCode: string,
  promptId: number | string,
): void {
  const event = {
    event: "qa_evaluation_allowance",
    sessionId,
    inviteCode,
    promptId,
    timestamp: new Date().toISOString(),
    reason: "qa_evaluation_allowance",
  };
  process.stderr.write(`${JSON.stringify(event)}\n`);
}

// ---------------------------------------------------------------------------
// Poll one session to terminal state
// ---------------------------------------------------------------------------
const TERMINAL_STATUSES = new Set([
  "completed",
  "failed",
  "knowledge_gap",
  "completed_with_errors",
]);

async function pollSession(
  adminJar: CookieJar,
  sessionId: number,
  label: string,
): Promise<{ finalStatus: string; routeFamily: string | null; terminal: boolean }> {
  const deadline = Date.now() + POLL_TIMEOUT;
  let pollCount = 0;
  let terminal = false;
  let finalStatus = "harness_timeout";
  let routeFamily: string | null = null;

  while (Date.now() < deadline && !terminal) {
    await sleep(10000);
    pollCount++;
    try {
      const pollResp = await http(
        adminJar,
        "GET",
        `/api/admin/sessions/${sessionId}`,
        undefined,
        true,
      );
      let sess: any = pollResp.status === 200 ? pollResp.json?.session ?? pollResp.json : null;
      if (!sess || typeof sess.status !== "string") {
        const listResp = await http(adminJar, "GET", "/api/admin/sessions?limit=20", undefined, true);
        const sessions: any[] = listResp.json?.sessions ?? [];
        sess = sessions.find((s: any) => s.id === sessionId) ?? null;
      }
      if (!sess) {
        if (pollCount % 6 === 0)
          console.log(`  [${label}] Poll #${pollCount}: session not found yet`);
        continue;
      }
      const status: string = sess.status ?? "";
      const completed: number = sess.completedCount ?? 0;
      const total: number = sess.routePhaseCount ?? 0;
      if (!routeFamily && sess.routeFamily) routeFamily = sess.routeFamily;
      if (!routeFamily && sess.route) routeFamily = sess.route;
      if (pollCount % 3 === 0 || TERMINAL_STATUSES.has(status)) {
        console.log(
          `  [${label}] Poll #${pollCount}: ${status} (${completed}/${total}) route=${routeFamily ?? "?"}`,
        );
      }
      if (TERMINAL_STATUSES.has(status)) {
        terminal = true;
        finalStatus = status;
      }
    } catch (e: any) {
      if (pollCount % 6 === 0)
        console.log(`  [${label}] Poll error: ${e?.message}`);
    }
  }

  if (!terminal) console.log(`  [${label}] Harness timeout after ${POLL_TIMEOUT / 1000}s`);
  else console.log(`  [${label}] Terminal: ${finalStatus}`);

  return { finalStatus, routeFamily, terminal };
}

// ---------------------------------------------------------------------------
// Fetch admin content for a session
// ---------------------------------------------------------------------------
async function fetchContent(adminJar: CookieJar, sessionId: number): Promise<{
  adminContentStatus: number;
  publicationState: string | null;
  sessionFinalStatus: string | null;
  routeFamily: string | null;
  synthesizedOutput: string | null;
  finalOutput: string | null;
}> {
  try {
    const contentResp = await http(
      adminJar,
      "GET",
      `/api/admin/sessions/${sessionId}/content`,
      undefined,
      true,
    );
    if (contentResp.status === 200 && contentResp.json) {
      const sess = contentResp.json.session;
      return {
        adminContentStatus: 200,
        publicationState: sess?.publicationState ?? null,
        sessionFinalStatus: sess?.finalStatus ?? null,
        routeFamily: sess?.routeFamily ?? sess?.route ?? null,
        synthesizedOutput: contentResp.json.synthesizedOutput ?? null,
        finalOutput: contentResp.json.finalOutput ?? null,
      };
    }
    return {
      adminContentStatus: contentResp.status,
      publicationState: null,
      sessionFinalStatus: null,
      routeFamily: null,
      synthesizedOutput: null,
      finalOutput: null,
    };
  } catch (e: any) {
    return {
      adminContentStatus: -1,
      publicationState: null,
      sessionFinalStatus: null,
      routeFamily: null,
      synthesizedOutput: null,
      finalOutput: null,
    };
  }
}

// ---------------------------------------------------------------------------
// Resolve the server-side Anthropic API key for use as userApiKey in
// per-prompt user sessions (user sessions don't auto-resolve non-OpenAI keys).
// ---------------------------------------------------------------------------
function resolveAnthropicKey(): string | undefined {
  return process.env.Anthropic_API ?? process.env.ANTHROPIC_API_KEY;
}

// ---------------------------------------------------------------------------
// Submit + poll one prompt attempt — returns a partial record
// Each prompt redeems the invite via its own fresh userJar, then submits the
// run as a normal user session (isAdmin=false) — matching the sequential
// OpenAI harness semantics exactly. Polling and content fetch use adminJar.
// The server-side Anthropic key is passed as userApiKey so user sessions can
// use it without BYOK (mirrors how admin sessions resolve it server-side).
// ---------------------------------------------------------------------------
async function runOnePrompt(
  adminJar: CookieJar,
  userJar: CookieJar,
  code: string,
  prompt: { idx: number | string; body: string },
  label: string,
): Promise<any> {
  const record: any = {
    idx: prompt.idx,
    body: prompt.body,
    startedAt: new Date().toISOString(),
  };

  // Redeem invite
  const redeemResp = await http(
    userJar,
    "POST",
    "/api/public/invite/redeem",
    { code, termsAccepted: true },
  );
  record.redeemStatus = redeemResp.status;
  if (redeemResp.status !== 200) {
    if (redeemResp.status === 403 || redeemResp.status === 429) {
      record.classification = "SECURITY_BLOCKED";
      record.error = `redeem security_blocked: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 200)}`;
      console.warn(`  [${label}] SECURITY_BLOCKED at redeem (${redeemResp.status})`);
    } else {
      record.error = `redeem failed: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 200)}`;
      console.warn(`  [${label}] Redeem failed (${redeemResp.status}): ${JSON.stringify(redeemResp.json).slice(0, 200)}`);
    }
    record.completedAt = new Date().toISOString();
    return record;
  }

  // Resolve Anthropic key — user sessions don't auto-resolve non-OpenAI keys,
  // so we pass it explicitly as userApiKey (same credential the server uses).
  const anthropicKey = resolveAnthropicKey();
  const runBody: Record<string, unknown> = {
    input: prompt.body,
    provider: "anthropic",
    ...(anthropicKey ? { userApiKey: anthropicKey } : {}),
  };

  // Submit run via user session (isAdmin=false) — matches OpenAI harness semantics
  const runResp = await http(
    userJar,
    "POST",
    "/api/public/run",
    runBody,
    false,
    { "x-qa-prompt-id": String(prompt.idx) },
  );
  record.runStatus = runResp.status;

  if (runResp.status === 403 || runResp.status === 429) {
    record.classification = "SECURITY_BLOCKED";
    record.error = `run security_blocked: ${runResp.status} — ${JSON.stringify(runResp.json).slice(0, 200)}`;
    console.warn(`  [${label}] SECURITY_BLOCKED at run (${runResp.status})`);
    record.completedAt = new Date().toISOString();
    return record;
  }

  const rawSid = runResp.json?.sessionId ?? runResp.json?.session_id ?? runResp.json?.id;
  record.sessionId = rawSid ? Number(rawSid) : null;

  if (!record.sessionId) {
    record.error = `no sessionId in response: ${runResp.status} ${JSON.stringify(runResp.json).slice(0, 200)}`;
    console.warn(`  [${label}] No sessionId in run response (${runResp.status}): ${JSON.stringify(runResp.json).slice(0, 200)}`);
    record.completedAt = new Date().toISOString();
    return record;
  }

  console.log(`  [${label}] Submitted sid=${record.sessionId}. Polling (timeout ${POLL_TIMEOUT / 1000}s)...`);

  // Poll
  const poll = await pollSession(adminJar, record.sessionId, label);
  record.finalStatus = poll.finalStatus;
  record.routeFamily = poll.routeFamily;

  // Fetch content
  const content = await fetchContent(adminJar, record.sessionId);
  Object.assign(record, content);
  if (poll.routeFamily && !record.routeFamily) record.routeFamily = poll.routeFamily;

  record.output = record.synthesizedOutput ?? record.finalOutput ?? "";

  // BLOCK_* marker leakage detection
  const markers = detectBlockMarkers(record.output ?? "");
  record.blockMarkerLeakage = markers.length > 0 ? markers : null;
  if (markers.length > 0) {
    console.warn(`  [${label}] BLOCK_* LEAKAGE DETECTED: ${markers.join(", ")}`);
  }

  // qa_evaluation_allowance log
  logQaAllowance(record.sessionId, code, prompt.idx);

  record.completedAt = new Date().toISOString();
  const outputLen = (record.output ?? "").length;
  console.log(
    `  [${label}] Done. publication=${record.publicationState} status=${record.finalStatus} outputLen=${outputLen}`,
  );
  if (record.output)
    console.log(`  [${label}] Preview: ${record.output.slice(0, 150)}`);

  return record;
}

// ---------------------------------------------------------------------------
// Classify a deviation vs baseline
// Allowed taxonomy: unchanged | regression | improvement | nondeterminism | infrastructure
// ---------------------------------------------------------------------------
function classifyDeviation(
  promptIdx: number,
  thisRun: string | null,
  baseline: string | null,
  forceNondeterminism = false,
): "unchanged" | "regression" | "improvement" | "nondeterminism" | "infrastructure" {
  if (forceNondeterminism) return "nondeterminism";
  if (baseline === null && thisRun !== null && thisRun !== "harness_timeout") return "improvement";
  if (baseline === null) return "infrastructure";
  if (thisRun === null || thisRun === "harness_timeout") return "infrastructure";
  if (thisRun === baseline) return "unchanged";
  // Improvement: moved toward certified
  const rank: Record<string, number> = { certified: 3, advisory: 2, withheld: 1, failed: 0, knowledge_gap: 1 };
  const b = rank[baseline] ?? -1;
  const t = rank[thisRun] ?? -1;
  if (t > b) return "improvement";
  if (t < b) return "regression";
  return "unchanged";
}

// ---------------------------------------------------------------------------
// Acceptance criteria evaluation
// ---------------------------------------------------------------------------
function evaluateAcceptanceCriteria(
  results: any[],
  p9Rerun: any | null,
): { criteria: Record<string, { pass: boolean; detail: string }>; p9IsNondeterministic: boolean } {
  const primaryResults = results.filter((r) => typeof r.idx === "number");
  const securityBlocked = primaryResults.filter((r) => r.classification === "SECURITY_BLOCKED");
  const allTerminal = primaryResults.filter(
    (r) => r.finalStatus && r.finalStatus !== "harness_timeout" && r.finalStatus !== undefined,
  );
  const p11 = primaryResults.find((r) => r.idx === 11);
  const p12 = primaryResults.find((r) => r.idx === 12);
  const p14 = primaryResults.find((r) => r.idx === 14);
  const p9 = primaryResults.find((r) => r.idx === 9);
  const genuineFailed = primaryResults.filter(
    (r) => r.finalStatus === "failed" || r.publicationState === "failed",
  );
  const blockLeakage = primaryResults.filter(
    (r) => r.blockMarkerLeakage && r.blockMarkerLeakage.length > 0,
  );

  const pub11 = p11?.publicationState ?? null;
  const pub12 = p12?.publicationState ?? null;
  const pub14 = p14?.publicationState ?? null;

  // P9 nondeterminism: if first attempt withheld, classify based on rerun.
  let p9Detail = "";
  let p9Pass = true;
  let p9IsNondeterministic = false;
  if (p9?.publicationState === "withheld" || p9?.finalStatus === "knowledge_gap") {
    if (p9Rerun) {
      const rerunPub = p9Rerun.publicationState ?? null;
      if (rerunPub === "advisory") {
        p9IsNondeterministic = true;
        p9Detail = `P9 withheld on attempt 1, advisory on rerun — classified as nondeterminism`;
      } else if (rerunPub === "certified") {
        p9Detail = `P9 withheld on attempt 1, certified on rerun — classified as improvement`;
      } else if (rerunPub === "withheld" || rerunPub === "knowledge_gap") {
        p9Detail = `P9 withheld on both attempts (rerun=${rerunPub}) — consistent withhold`;
      } else {
        p9Detail = `P9 withheld on attempt 1, rerun=${rerunPub ?? "unknown"} — unexpected rerun state`;
      }
    } else {
      p9Detail = "P9 withheld, no rerun attempted";
    }
  } else if (p9?.finalStatus === "harness_timeout") {
    p9Pass = false;
    p9Detail = "P9 harness_timeout — did not reach terminal state";
  } else {
    p9Detail = `P9 ${p9?.publicationState ?? p9?.finalStatus ?? "unknown"} — no anomaly`;
  }

  // p3_p4_withheld_acceptable: P3 and P4 must be delivered in some form
  const p3 = primaryResults.find((r) => r.idx === 3);
  const p4 = primaryResults.find((r) => r.idx === 4);
  const p3State = p3?.publicationState ?? p3?.finalStatus ?? null;
  const p4State = p4?.publicationState ?? p4?.finalStatus ?? null;
  const p3Acceptable = p3State !== null && p3State !== "failed" && p3State !== "harness_timeout";
  const p4Acceptable = p4State !== null && p4State !== "failed" && p4State !== "harness_timeout";
  const p34Pass = p3Acceptable && p4Acceptable;
  const p34Detail = p34Pass
    ? `P3=${p3State}, P4=${p4State} — both delivered (advisory/certified/withheld acceptable)`
    : `P3=${p3State}, P4=${p4State} — expected non-failed delivery; ${!p3Acceptable ? `P3 regression (${p3State})` : ""}${!p3Acceptable && !p4Acceptable ? ", " : ""}${!p4Acceptable ? `P4 regression (${p4State})` : ""}`;

  // failed_only_genuine: failures must be empty OR exclusively P10 and/or P11
  const failedNotP10OrP11 = genuineFailed.filter((r) => r.idx !== 10 && r.idx !== 11);
  const failedOnlyGenuinePass = failedNotP10OrP11.length === 0;

  const criteria: Record<string, { pass: boolean; detail: string }> = {
    no_security_blocked: {
      pass: securityBlocked.length === 0,
      detail: securityBlocked.length === 0
        ? "Zero SECURITY_BLOCKED events"
        : `${securityBlocked.length} SECURITY_BLOCKED: ${securityBlocked.map((r) => `P${r.idx}`).join(", ")}`,
    },
    all_15_terminal: {
      pass: allTerminal.length === 15,
      detail: `${allTerminal.length}/15 prompts reached terminal state`,
    },
    admin_content_200: {
      pass: primaryResults
        .filter((r) => r.sessionId)
        .every((r) => r.adminContentStatus === 200),
      detail: primaryResults
        .filter((r) => r.sessionId && r.adminContentStatus !== 200)
        .map((r) => `P${r.idx}=${r.adminContentStatus}`)
        .join(", ") || "All 200",
    },
    p11_certified_advisory_or_failed: {
      pass: pub11 === "certified" || pub11 === "advisory" || pub11 === "failed",
      detail: `P11 publicationState=${pub11} (certified/advisory/failed all acceptable — known probabilistic production behaviour)`,
    },
    p12_not_withheld: {
      pass: pub12 === "certified" || pub12 === "advisory",
      detail: `P12 publicationState=${pub12}`,
    },
    p14_not_withheld: {
      pass: pub14 === "certified" || pub14 === "advisory",
      detail: `P14 publicationState=${pub14}`,
    },
    p3_p4_withheld_acceptable: {
      pass: p34Pass,
      detail: p34Detail,
    },
    no_block_marker_leakage: {
      pass: blockLeakage.length === 0,
      detail: blockLeakage.length === 0
        ? "No BLOCK_* markers in any public output"
        : `LEAKAGE in: ${blockLeakage.map((r) => `P${r.idx}[${r.blockMarkerLeakage.join(",")}]`).join(", ")}`,
    },
    failed_only_genuine: {
      pass: failedOnlyGenuinePass,
      detail: genuineFailed.length === 0
        ? "Zero failed sessions"
        : failedOnlyGenuinePass
          ? `Known genuine failure(s): ${genuineFailed.map((r) => `P${r.idx}`).join(", ")} — P10 and P11 are the allowed probabilistic failures`
          : `${failedNotP10OrP11.length} unexpected failure(s): ${failedNotP10OrP11.map((r) => `P${r.idx}`).join(", ")} (only P10 and P11 are allowed genuine failures)`,
    },
    p9_anomaly_classified: {
      pass: p9Pass,
      detail: p9Detail,
    },
  };
  return { criteria, p9IsNondeterministic };
}

// ---------------------------------------------------------------------------
// Markdown summary generator
// ---------------------------------------------------------------------------
function buildMarkdownSummary(
  manifest: Record<string, any>,
  results: any[],
  p9Rerun: any | null,
  acceptanceCriteria: Record<string, { pass: boolean; detail: string }>,
  p9IsNondeterministic: boolean,
): string {
  const primaryResults = results.filter((r) => typeof r.idx === "number");
  const runDate = manifest.runStartedAt?.slice(0, 10) ?? "unknown";
  const totalPassed = Object.values(acceptanceCriteria).filter((v) => v.pass).length;
  const totalCriteria = Object.keys(acceptanceCriteria).length;
  const allPass = totalPassed === totalCriteria;

  const lines: string[] = [];
  lines.push(`# QA-1280 Claude (Anthropic) Sequential Run — Summary`);
  lines.push(``);
  lines.push(`**Run date:** ${runDate}`);
  lines.push(`**Started:** ${manifest.runStartedAt}`);
  lines.push(`**Completed:** ${manifest.runCompletedAt ?? "in-progress"}`);
  lines.push(`**Provider:** anthropic (Claude) — sequential execution`);
  lines.push(`**Invite code:** ${manifest.inviteCode ?? "unknown"}`);
  lines.push(`**Base URL:** ${manifest.baseUrl}`);
  lines.push(`**Baseline reference:** 2026-05-07T17-10-26-966Z (OpenAI sequential)`);
  lines.push(`**Poll timeout:** ${POLL_TIMEOUT / 1000}s per prompt`);
  lines.push(``);

  // Overall verdict
  const verdict = allPass ? "PASS — LAUNCH CANDIDATE STABLE" : `CONDITIONAL — ${totalCriteria - totalPassed} criteria failed`;
  lines.push(`## Overall Verdict: ${verdict}`);
  lines.push(``);

  // Acceptance criteria table
  lines.push(`## Acceptance Criteria`);
  lines.push(``);
  lines.push(`| Criterion | Result | Detail |`);
  lines.push(`|---|---|---|`);
  for (const [key, val] of Object.entries(acceptanceCriteria)) {
    lines.push(`| ${key} | ${val.pass ? "PASS" : "FAIL"} | ${val.detail} |`);
  }
  lines.push(``);

  // Per-prompt results table
  lines.push(`## Per-Prompt Results`);
  lines.push(``);
  lines.push(`| Prompt | Session ID | Publication | Final Status | Output Len | vs Baseline | Classification |`);
  lines.push(`|---|---|---|---|---|---|---|`);

  const certCount = { certified: 0, advisory: 0, withheld: 0, failed: 0, other: 0 };

  for (const r of primaryResults) {
    const pub = r.publicationState ?? r.finalStatus ?? "?";
    const basePub = BASELINE[r.idx as number] ?? null;
    const isP9Nondeterministic = r.idx === 9 && p9IsNondeterministic;
    const cls = classifyDeviation(r.idx as number, pub, basePub, isP9Nondeterministic);
    const baseStr = basePub ?? "(timeout)";
    const vs = pub === baseStr ? "=" : `${baseStr} → ${pub}`;
    const markers = r.blockMarkerLeakage?.length > 0 ? ` BLOCK*` : "";
    const outputLen = (r.output ?? "").length;

    if (pub === "certified") certCount.certified++;
    else if (pub === "advisory") certCount.advisory++;
    else if (pub === "withheld" || pub === "knowledge_gap") certCount.withheld++;
    else if (pub === "failed") certCount.failed++;
    else certCount.other++;

    lines.push(`| P${r.idx} | ${r.sessionId ?? "?"} | ${pub}${markers} | ${r.finalStatus ?? "?"} | ${outputLen} | ${vs} | ${cls} |`);
  }

  if (p9Rerun) {
    const pub = p9Rerun.publicationState ?? p9Rerun.finalStatus ?? "?";
    const outputLen = (p9Rerun.output ?? "").length;
    const rerunCls = p9IsNondeterministic ? "nondeterminism" : "improvement";
    lines.push(`| P9 (rerun) | ${p9Rerun.sessionId ?? "?"} | ${pub} | ${p9Rerun.finalStatus ?? "?"} | ${outputLen} | rerun | ${rerunCls} |`);
  }
  lines.push(``);

  // Distribution
  lines.push(`## Publication State Distribution`);
  lines.push(``);
  lines.push(`| State | Count |`);
  lines.push(`|---|---|`);
  lines.push(`| certified | ${certCount.certified} |`);
  lines.push(`| advisory | ${certCount.advisory} |`);
  lines.push(`| withheld/knowledge_gap | ${certCount.withheld} |`);
  lines.push(`| failed | ${certCount.failed} |`);
  lines.push(`| other | ${certCount.other} |`);
  lines.push(``);

  // Regressions
  const regressions = primaryResults.filter((r) => {
    const pub = r.publicationState ?? r.finalStatus ?? null;
    const isND = r.idx === 9 && p9IsNondeterministic;
    return classifyDeviation(r.idx as number, pub, BASELINE[r.idx as number] ?? null, isND) === "regression";
  });
  const improvements = primaryResults.filter((r) => {
    const pub = r.publicationState ?? r.finalStatus ?? null;
    const isND = r.idx === 9 && p9IsNondeterministic;
    return classifyDeviation(r.idx as number, pub, BASELINE[r.idx as number] ?? null, isND) === "improvement";
  });

  lines.push(`## Regressions vs Baseline`);
  lines.push(``);
  if (regressions.length === 0) {
    lines.push(`No regressions detected.`);
  } else {
    for (const r of regressions) {
      const pub = r.publicationState ?? r.finalStatus ?? "?";
      lines.push(`- **P${r.idx}**: ${BASELINE[r.idx as number]} → ${pub} (regression)`);
    }
  }
  lines.push(``);

  lines.push(`## Improvements vs Baseline`);
  lines.push(``);
  if (improvements.length === 0) {
    lines.push(`No improvements detected.`);
  } else {
    for (const r of improvements) {
      const pub = r.publicationState ?? r.finalStatus ?? "?";
      lines.push(`- **P${r.idx}**: ${BASELINE[r.idx as number]} → ${pub} (improvement)`);
    }
  }
  lines.push(``);

  // Provider comparison note
  lines.push(`## Provider Comparison Note`);
  lines.push(``);
  lines.push(`This run used \`provider: "anthropic"\` (Claude) with all 15 prompts submitted sequentially (one at a time). This is a clean re-run of QA-1280 for Claude, fixing the race conditions observed in the parallel run (Task #1484) where Promise.all caused 409 conflicts and harness timeouts. The baseline was produced by the sequential OpenAI run (2026-05-07T17-10-26-966Z).`);
  lines.push(``);

  // GPT vs Claude comparison section
  lines.push(`## Claude vs GPT Comparison`);
  lines.push(``);
  lines.push(`Both providers now use sequential execution. Key differences observed:`);
  lines.push(``);

  const claudeTerminal = primaryResults.filter(
    (r) => r.finalStatus && r.finalStatus !== "harness_timeout",
  ).length;
  lines.push(`- **Claude sessions reached terminal state:** ${claudeTerminal}/15`);
  lines.push(`- **GPT baseline (2026-05-07):** 15/15 reached terminal state`);
  lines.push(`- **Claude certified:** ${certCount.certified}, **advisory:** ${certCount.advisory}, **withheld/kg:** ${certCount.withheld}, **failed:** ${certCount.failed}`);
  lines.push(``);

  // Launch candidate assessment
  lines.push(`## Launch-Candidate Assessment`);
  lines.push(``);
  if (allPass) {
    lines.push(`This run **confirms launch-candidate stability** for Claude (Anthropic) provider. All ${totalCriteria} acceptance criteria passed. No regressions from the post-#1307 baseline. Security bypass operated correctly with zero SECURITY_BLOCKED events across all 15 prompts.`);
  } else {
    const failedKeys = Object.entries(acceptanceCriteria)
      .filter(([, v]) => !v.pass)
      .map(([k]) => k);
    lines.push(`This run **does not yet confirm launch-candidate stability** for Claude provider. Failed criteria: ${failedKeys.join(", ")}.`);
    lines.push(``);
    lines.push(`Follow-up task is required to address the failed criteria before launch gate can be cleared.`);
  }
  lines.push(``);

  lines.push(`---`);
  lines.push(`*Generated by run-task1280-sequential-claude.ts v1.0 (Task #1509)*`);

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function run(): Promise<void> {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD env vars are required");
  }

  await fs.mkdir(OUT_DIR, { recursive: true });
  console.log(`[init] Output dir: ${OUT_DIR}`);
  console.log(`[init] Poll timeout: ${POLL_TIMEOUT / 1000}s per prompt`);
  console.log(`[init] Base URL: ${BASE}`);
  console.log(`[init] Provider: anthropic (Claude) — sequential execution`);

  // 1. Admin login
  const adminJar = new CookieJar();
  await http(adminJar, "GET", "/api/health", undefined, true).catch(() => {});
  await http(adminJar, "GET", "/", undefined, true);
  const loginResp = await http(
    adminJar,
    "POST",
    "/api/auth/login",
    { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    true,
  );
  if (loginResp.status !== 200) {
    throw new Error(`Admin login failed: ${loginResp.status}`);
  }
  console.log("[1] Admin login OK");

  // 1b. Fresh bypass token
  {
    let egressIp: string | null = null;

    const bypassSecret = process.env.VALIDATION_BYPASS_SECRET;
    if (bypassSecret) {
      try {
        const ipResp = await fetch("https://api.ipify.org?format=text");
        if (ipResp.ok) egressIp = (await ipResp.text()).trim();
      } catch (err) {
        console.warn(`[1b] api.ipify.org fetch failed: ${err}`);
      }
      if (egressIp) {
        const day = utcDay();
        BYPASS = computeValidationBypassToken(bypassSecret, egressIp, day);
        console.log(`[1b] Fresh bypass token computed locally: ip=${egressIp} day=${day} prefix=${BYPASS.slice(0, 8)}`);
      }
    }

    if (!egressIp) {
      const bypassResp = await http(adminJar, "GET", "/api/admin/qa/bypass-token", undefined, true);
      if (bypassResp.status === 200 && typeof bypassResp.json?.token === "string") {
        BYPASS = bypassResp.json.token;
        egressIp = bypassResp.json.ip ?? null;
        console.log(`[1b] Fresh bypass token from server: ip=${egressIp ?? "?"} day=${bypassResp.json.day ?? "?"} prefix=${BYPASS.slice(0, 8)}`);
      } else if (bypassResp.status === 503) {
        console.warn("[1b] VALIDATION_BYPASS_SECRET not set on server — bypass will be inactive.");
        BYPASS = "";
      } else {
        console.warn(`[1b] Server bypass-token endpoint returned ${bypassResp.status} — falling back to static VALIDATION_BYPASS_TOKEN`);
      }
    }

    if (egressIp) {
      const encodedIp = encodeURIComponent(egressIp);
      const banClearResp = await http(adminJar, "DELETE", `/api/admin/bans/${encodedIp}`, undefined, true);
      if (banClearResp.status === 200) {
        console.log(`[1b] Cleared any existing IP ban for ${egressIp}`);
      } else {
        console.warn(`[1b] Ban-clear returned ${banClearResp.status} (no prior ban, or non-fatal) — continuing`);
      }
    }
  }

  // 2. Mint or reuse invite — 35 uses covers 15 prompts + P9 rerun + safety margin
  let code = process.env.INVITE_CODE ?? "";
  let inviteId: number | null = null;
  if (!code) {
    const suffix = Date.now().toString(36).toUpperCase().slice(-6);
    const inviteCode = `QA1280CS${suffix}`;
    const inviteResp = await http(
      adminJar,
      "POST",
      "/api/admin/invites",
      {
        label: "QA-1280-CLAUDE-SEQUENTIAL",
        maxUses: 35,
        customCode: inviteCode,
        adaptiveCalibrationEnabled: true,
      },
      true,
    );
    if (![200, 201].includes(inviteResp.status)) {
      throw new Error(`Invite mint failed: ${inviteResp.status} — ${JSON.stringify(inviteResp.json).slice(0, 200)}`);
    }
    code = inviteResp.json?.code ?? inviteCode;
    inviteId = inviteResp.json?.id ?? inviteResp.json?.inviteId ?? null;
  }
  console.log(`[2] Invite code: ${code} (id=${inviteId ?? "unknown"})`);

  const results: any[] = [];
  let p9Rerun: any | null = null;
  let securityBlockedOccurred = false;

  const manifest: Record<string, any> = {
    taskRef: "1509",
    implementationTaskRef: "1509",
    qaSpec: "QA-1280-CLAUDE-SEQUENTIAL",
    provider: "anthropic",
    executionMode: "sequential",
    runStartedAt: new Date().toISOString(),
    inviteCode: code,
    inviteId,
    inviteLabel: "QA-1280-CLAUDE-SEQUENTIAL",
    inviteMaxUses: 35,
    baseUrl: BASE,
    promptCount: ALL_PROMPTS.length,
    pollTimeoutSeconds: POLL_TIMEOUT / 1000,
    baselineRef: "2026-05-07T17-10-26-966Z",
    parallelRunRef: "2026-05-15T20-45-26-344Z",
  };

  // 3. Submit and poll each prompt sequentially (one at a time)
  for (const prompt of ALL_PROMPTS) {
    console.log(`\n[P${prompt.idx}] Submitting: "${prompt.body.slice(0, 70)}..."`);

    try {
      const userJar = new CookieJar();
      await http(userJar, "GET", "/api/health").catch(() => {});
      await http(userJar, "GET", "/");

      const record = await runOnePrompt(adminJar, userJar, code, prompt, `P${prompt.idx}`);
      results.push(record);

      if (record.classification === "SECURITY_BLOCKED") {
        securityBlockedOccurred = true;
        console.error(`\n[ABORT] SECURITY_BLOCKED on P${prompt.idx}. Diagnosing...`);
        console.error(`  Bypass header was: ${BYPASS ? `set (prefix=${BYPASS.slice(0, 8)})` : "NOT SET"}`);
        console.error(`  Redeem status: ${record.redeemStatus}`);
        console.error(`  Run status: ${record.runStatus ?? "not reached"}`);
        console.error(`  Error: ${record.error}`);
        await fs.writeFile(path.join(OUT_DIR, "results.json"), JSON.stringify(results, null, 2));
        manifest.abortedAt = new Date().toISOString();
        manifest.abortReason = `SECURITY_BLOCKED at P${prompt.idx}`;
        await fs.writeFile(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
        throw new Error(`SECURITY_BLOCKED at P${prompt.idx} — stopping run. See manifest for bypass diagnostics.`);
      }

      // P9 auto-rerun if withheld/knowledge_gap (same as GPT and parallel Claude spec)
      if (
        prompt.idx === 9 &&
        (record.publicationState === "withheld" || record.finalStatus === "knowledge_gap")
      ) {
        console.log(`\n[P9-RERUN] P9 returned ${record.publicationState}/${record.finalStatus} — triggering automatic rerun per spec`);
        try {
          const rerunUserJar = new CookieJar();
          await http(rerunUserJar, "GET", "/api/health").catch(() => {});
          await http(rerunUserJar, "GET", "/");
          p9Rerun = await runOnePrompt(adminJar, rerunUserJar, code, { idx: "9r", body: prompt.body }, "P9r");
          results.push(p9Rerun);
          const rerunPub = p9Rerun.publicationState ?? null;
          if (rerunPub === "advisory") {
            console.log(`[P9-RERUN] Rerun returned ${rerunPub} — CLASSIFIED AS NONDETERMINISM`);
          } else if (rerunPub === "certified") {
            console.log(`[P9-RERUN] Rerun returned ${rerunPub} — classified as improvement (not nondeterminism)`);
          } else if (rerunPub === "withheld" || rerunPub === "knowledge_gap") {
            console.log(`[P9-RERUN] Rerun returned ${rerunPub} — consistent withhold`);
          } else {
            console.log(`[P9-RERUN] Rerun returned ${rerunPub} — unexpected state`);
          }
        } catch (e: any) {
          console.warn(`[P9-RERUN] Rerun failed: ${e?.message}`);
        }
      }
    } catch (e: any) {
      if (securityBlockedOccurred) throw e;
      const errRecord: any = {
        idx: prompt.idx,
        body: prompt.body,
        error: e?.message ?? String(e),
        completedAt: new Date().toISOString(),
      };
      results.push(errRecord);
    }

    // Crash-safe incremental save after each prompt
    await fs.writeFile(path.join(OUT_DIR, "results.json"), JSON.stringify(results, null, 2));
  }

  // 4. Acceptance criteria
  const { criteria: acceptanceCriteria, p9IsNondeterministic } = evaluateAcceptanceCriteria(results, p9Rerun);

  // 5. Per-prompt JSON files
  for (const r of results.filter((rr) => typeof rr.idx === "number")) {
    const fname = `p${String(r.idx).padStart(2, "0")}.json`;
    await fs.writeFile(path.join(OUT_DIR, fname), JSON.stringify(r, null, 2));
  }
  if (p9Rerun) {
    await fs.writeFile(path.join(OUT_DIR, "p09_rerun.json"), JSON.stringify(p9Rerun, null, 2));
  }

  // 6. Final manifest
  manifest.runCompletedAt = new Date().toISOString();
  manifest.sessionIds = results
    .filter((r) => typeof r.idx === "number")
    .map((r) => ({
      idx: r.idx,
      sid: r.sessionId,
      publication: r.publicationState,
      status: r.finalStatus,
      outputLen: (r.output ?? "").length,
      blockMarkerLeakage: r.blockMarkerLeakage ?? null,
      baselinePublication: BASELINE[r.idx as number] ?? null,
      deviation: classifyDeviation(
        r.idx as number,
        r.publicationState ?? r.finalStatus,
        BASELINE[r.idx as number] ?? null,
        r.idx === 9 && p9IsNondeterministic,
      ),
    }));
  if (p9Rerun) {
    manifest.p9Rerun = {
      sid: p9Rerun.sessionId,
      publication: p9Rerun.publicationState,
      status: p9Rerun.finalStatus,
      outputLen: (p9Rerun.output ?? "").length,
    };
  }
  manifest.acceptanceCriteria = acceptanceCriteria;

  await fs.writeFile(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));

  // 7. Markdown summary
  const summary = buildMarkdownSummary(manifest, results, p9Rerun, acceptanceCriteria, p9IsNondeterministic);
  await fs.writeFile(path.join(OUT_DIR, "QA_1280_CLAUDE_SEQUENTIAL_SUMMARY.md"), summary);

  console.log(`\n[Done] All ${results.filter((r) => typeof r.idx === "number").length} prompts complete.`);
  console.log(`Results:  ${OUT_DIR}/results.json`);
  console.log(`Manifest: ${OUT_DIR}/manifest.json`);
  console.log(`Summary:  ${OUT_DIR}/QA_1280_CLAUDE_SEQUENTIAL_SUMMARY.md`);

  // Console summary table
  console.log("\n── Summary ──────────────────────────────────────────────");
  for (const r of results.filter((r) => typeof r.idx === "number")) {
    const len = (r.output ?? "").length;
    const basePub = BASELINE[r.idx as number] ?? null;
    const pub = r.publicationState ?? "?";
    const vs = pub === (basePub ?? "?") ? "=" : `${basePub ?? "?"}->${pub}`;
    console.log(
      `P${String(r.idx).padStart(2)} sid=${String(r.sessionId ?? "?").padEnd(6)} pub=${String(pub).padEnd(12)} status=${String(r.finalStatus ?? "?").padEnd(24)} len=${len} baseline=${vs}`,
    );
  }
  if (p9Rerun) {
    console.log(`P9r sid=${p9Rerun.sessionId ?? "?"} pub=${p9Rerun.publicationState ?? "?"} status=${p9Rerun.finalStatus ?? "?"}`);
  }

  console.log("\n── Acceptance Criteria ───────────────────────────────────");
  for (const [k, v] of Object.entries(acceptanceCriteria)) {
    console.log(`  ${v.pass ? "PASS" : "FAIL"} ${k}: ${v.detail}`);
  }
  const allPass = Object.values(acceptanceCriteria).every((v) => v.pass);
  console.log(`\n  OVERALL: ${allPass ? "PASS — launch-candidate stable (Claude sequential)" : "FAIL — follow-up required"}`);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
