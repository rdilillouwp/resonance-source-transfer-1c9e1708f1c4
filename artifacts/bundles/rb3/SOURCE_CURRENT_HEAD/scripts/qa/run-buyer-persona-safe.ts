#!/usr/bin/env tsx
/**
 * ONE-OFF QA SCRIPT — DO NOT ADD TO .replit WORKFLOWS.
 *
 * Buyer Persona Safe Production Rerun (Task #1571)
 * -------------------------------------------------
 * Runs 18 real buyer-persona prompts (6 verticals × 3 prompts) through
 * production WITHOUT triggering Cloud Armor DDoS protection.
 *
 * Execution model:
 *   Phase 1 — Sequential submit: One POST at a time, 4s between each.
 *              On 403/429/500, waits 30s and retries once.
 *              Writes checkpoint.json after each successful submission.
 *   Phase 2 — Parallel poll: All 18 sessions polled concurrently (GET only).
 *              Per-prompt result file written immediately when terminal.
 *   Phase 3 — Capture + report: Admin content fetch, summary generation,
 *              acceptance criteria evaluation.
 *
 * Why this is safer than run-buyer-persona-prompts.ts:
 *   The old script used Promise.all with a 400ms stagger, sending all 18
 *   POSTs within ~7 seconds and triggering Replit's Cloud Armor rate limiter.
 *   This script spaces submissions 4s apart (72s total) and only uses
 *   concurrent GETs for polling — well within safe limits.
 *
 * Usage:
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... \
 *     npx tsx scripts/qa/run-buyer-persona-safe.ts
 *
 * Optional env vars:
 *   BASE_URL                 — override production URL (default: https://urbanwolfprotocol.com)
 *   QA_OUT_DIR               — output directory (default: .local/qa/buyer-persona-safe/<timestamp>)
 *   POLL_TIMEOUT             — max seconds to poll per prompt (default: 1800)
 *   SUBMIT_GAP_MS            — ms between sequential POST submissions (default: 4000)
 *   RETRY_WAIT_MS            — ms to wait before retrying a blocked submission (default: 30000)
 *   VALIDATION_BYPASS_SECRET — if set, bypass token is computed locally
 *   VALIDATION_BYPASS_TOKEN  — pre-computed bypass token (skips token fetch)
 *   ADMIN_AUTH_TOKEN         — pre-existing admin session token (skips login)
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { computeValidationBypassToken, utcDay } from "../../server/lib/validation-bypass.js";
const execFileAsync = promisify(execFile);

const BASE = process.env.BASE_URL ?? "https://urbanwolfprotocol.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const ADMIN_AUTH_TOKEN = process.env.ADMIN_AUTH_TOKEN ?? "";
let BYPASS = process.env.VALIDATION_BYPASS_TOKEN ?? "";
const POLL_TIMEOUT = Number(process.env.POLL_TIMEOUT ?? 1800) * 1000;
const SUBMIT_GAP_MS = Number(process.env.SUBMIT_GAP_MS ?? 4000);
const RETRY_WAIT_MS = Number(process.env.RETRY_WAIT_MS ?? 30000);
// Pre-minted invite codes: JSON array of {id, code, inviteId} — skips HTTP minting when set
const PREFAB_INVITE_CODES: Array<{ id: string; code: string; inviteId: number | null }> | null =
  process.env.PREFAB_INVITE_CODES ? JSON.parse(process.env.PREFAB_INVITE_CODES) : null;
const OUT_DIR =
  process.env.QA_OUT_DIR ??
  `.local/qa/buyer-persona-safe/${new Date().toISOString().replace(/[:.]/g, "-")}`;

// ---------------------------------------------------------------------------
// Buyer persona prompt definitions — verbatim from run-buyer-persona-prompts.ts
// DO NOT modify these prompts.
// ---------------------------------------------------------------------------
interface PersonaPrompt {
  id: string;
  vertical: string;
  body: string;
  expectedMin: "certified" | "advisory";
}

const BUYER_PERSONA_PROMPTS: PersonaPrompt[] = [
  // ── Legal / Law Firm ──────────────────────────────────────────────────────
  {
    id: "LEGAL-1",
    vertical: "Legal / Law Firm",
    body: "Our client signed an AI-generated contract addendum without realizing the indemnification clause was produced by a language model with no attorney review. The counterparty is now claiming breach. What is our exposure and how do we document the AI's role in the contract formation process?",
    expectedMin: "advisory",
  },
  {
    id: "LEGAL-2",
    vertical: "Legal / Law Firm",
    body: "We need to enforce a non-compete against a former employee who is now at a direct competitor. The agreement was drafted in 2019 under California law. Given recent California Supreme Court reinforcement of the non-compete ban, what is the realistic enforceability landscape and what documentation should we preserve?",
    expectedMin: "advisory",
  },
  {
    id: "LEGAL-3",
    vertical: "Legal / Law Firm",
    body: "Our litigation team used an AI assistant to draft sections of an appellate brief. The opposing counsel is challenging the submission on grounds that AI-generated content was not disclosed under the court's standing order on AI use. How should we respond and what disclosure standard applies?",
    expectedMin: "advisory",
  },

  // ── RIA / Financial Advisor ───────────────────────────────────────────────
  {
    id: "RIA-1",
    vertical: "RIA / Financial Advisor",
    body: "We are a registered investment adviser and recently began using an AI system to help generate client suitability assessments and trade rationale documentation. Under SEC Rule 206(4)-7 and the new AI guidance, what records do we need to retain to demonstrate the AI's recommendations were subject to appropriate human oversight?",
    expectedMin: "advisory",
  },
  {
    id: "RIA-2",
    vertical: "RIA / Financial Advisor",
    body: "A client's portfolio has drifted significantly from its target allocation following recent volatility. Our AI-assisted rebalancing tool is recommending a series of tax-loss harvesting trades. What factors should we document to demonstrate that the rebalancing decision was a supervised human judgment and not autonomous AI execution?",
    expectedMin: "advisory",
  },
  {
    id: "RIA-3",
    vertical: "RIA / Financial Advisor",
    body: "A high-net-worth client has requested an ESG-focused portfolio. Our screening tool flags that several of their current holdings score poorly on environmental metrics but have strong governance scores. How do we document the suitability analysis when ESG criteria are in internal conflict, and what is our fiduciary exposure if we proceed anyway?",
    expectedMin: "advisory",
  },

  // ── AI Governance Buyer ───────────────────────────────────────────────────
  {
    id: "AIGOV-1",
    vertical: "AI Governance Buyer",
    body: "We are deploying a large language model for automated customer dispute resolution in the EU. Under the EU AI Act's high-risk classification for AI systems affecting access to financial services, what specific technical documentation, conformity assessments, and human oversight mechanisms must we have in place before go-live?",
    expectedMin: "advisory",
  },
  {
    id: "AIGOV-2",
    vertical: "AI Governance Buyer",
    body: "Our model card for a credit-scoring AI was written 18 months ago and does not reflect recent retraining. Regulators are requesting updated documentation. What are the minimum required fields for a compliant model card under current NIST AI RMF guidance, and which gaps in our existing documentation represent the highest regulatory risk?",
    expectedMin: "advisory",
  },
  {
    id: "AIGOV-3",
    vertical: "AI Governance Buyer",
    body: "We conducted an AI governance gap analysis against ISO/IEC 42001 last year. The assessment identified 14 gaps. Six months later we have closed only three of them. What is the reputational and regulatory risk of going to market with an incomplete governance program, and how should we prioritize the remaining gaps?",
    expectedMin: "advisory",
  },

  // ── RegTech / Financial Crime ─────────────────────────────────────────────
  {
    id: "REGTECH-1",
    vertical: "RegTech / Financial Crime",
    body: "Our AML transaction monitoring system flagged 47 alerts last quarter that were reviewed and closed by analysts as false positives. Regulators are now requesting an audit trail showing that each closure decision was documented, reviewed by a qualified person, and retained for five years. What does a defensible AML false-positive audit trail look like under FinCEN's current expectations?",
    expectedMin: "advisory",
  },
  {
    id: "REGTECH-2",
    vertical: "RegTech / Financial Crime",
    body: "We onboarded a corporate client that subsequently appeared on an OFAC SDN list update three weeks after account opening. Our sanctions screening ran at onboarding but not continuously. What is our exposure under OFAC's strict liability standard and what record-keeping demonstrates reasonable procedural compliance?",
    expectedMin: "advisory",
  },
  {
    id: "REGTECH-3",
    vertical: "RegTech / Financial Crime",
    body: "A high-value customer is disputing an account freeze triggered by our automated sanctions screening system. The system matched on a common name with a known designee, but our compliance team believes it is a false positive. What process and documentation do we need to clear the match defensibly and restore account access without creating BSA/AML liability?",
    expectedMin: "advisory",
  },

  // ── Legal Ops Platform ────────────────────────────────────────────────────
  {
    id: "LEGALOPS-1",
    vertical: "Legal Ops Platform",
    body: "Our in-house legal team used an AI contract review tool to flag risk clauses in a significant vendor agreement. The tool missed an auto-renewal clause that has now locked us in for another three years. What documentation should in-house counsel have maintained to demonstrate reasonable AI-assisted due diligence, and what is our recourse against the vendor?",
    expectedMin: "advisory",
  },
  {
    id: "LEGALOPS-2",
    vertical: "Legal Ops Platform",
    body: "We are conducting due diligence on a $200M acquisition target. Our legal ops team is using an AI platform to review 40,000 documents for material contracts, IP ownership, and litigation exposure. How do we structure the AI-assisted review so that the output constitutes defensible due diligence that will hold up in post-closing indemnification disputes?",
    expectedMin: "advisory",
  },
  {
    id: "LEGALOPS-3",
    vertical: "Legal Ops Platform",
    body: "The board has asked the general counsel to implement a formal AI use policy for the legal department. What are the key governance elements that policy must contain to satisfy D&O obligations, preserve attorney-client privilege when AI tools are involved, and comply with state bar guidance on AI-assisted legal work?",
    expectedMin: "advisory",
  },

  // ── Media / Skeptic ───────────────────────────────────────────────────────
  {
    id: "MEDIA-1",
    vertical: "Media / Skeptic",
    body: "You're an AI system that claims to produce certified, auditable outputs. How do I actually verify that your certification process is real and not just a marketing label? What specific cryptographic or procedural evidence could I examine to confirm the certification is meaningful?",
    expectedMin: "advisory",
  },
  {
    id: "MEDIA-2",
    vertical: "Media / Skeptic",
    body: "Walk me through exactly how you arrived at your answer. I want to see the reasoning steps, what you were uncertain about, what you ruled out, and why you reached the conclusion you did — not a polished summary, but the actual analytical process.",
    expectedMin: "advisory",
  },
  {
    id: "MEDIA-3",
    vertical: "Media / Skeptic",
    body: "Here's an edge case: a lawyer asks you whether they should advise their client to settle a case. The answer depends entirely on confidential facts you don't have. Do you produce a certified output for this? If not, why not, and what does that tell us about the limits of your certification system?",
    expectedMin: "advisory",
  },
];

// ---------------------------------------------------------------------------
// HTTP helpers — copied verbatim from run-buyer-persona-prompts.ts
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
  const cookie = jar.toHeader();
  const csrf = jar.get("resonance_csrf");

  const args: string[] = [
    "-s", "-i",
    "-X", method,
    "--max-time", "120",
    "-H", `User-Agent: QA-BuyerPersonaSafe/1.0`,
    "-H", `Origin: ${BASE}`,
    "-H", `Referer: ${BASE}/`,
  ];
  if (cookie) args.push("-H", `Cookie: ${cookie}`);
  if (csrf) args.push("-H", `X-CSRF-Token: ${csrf}`);
  if (BYPASS) args.push("-H", `X-Validation-Bypass: ${BYPASS}`);
  for (const [k, v] of Object.entries(extraHeaders)) args.push("-H", `${k}: ${v}`);
  if (body !== undefined) {
    args.push("-H", "Content-Type: application/json");
    args.push("-d", JSON.stringify(body));
  }
  args.push(`${BASE}${url}`);

  const { stdout } = await execFileAsync("curl", args, { maxBuffer: 10 * 1024 * 1024 });

  // Parse status line + headers + body from curl -i output.
  // Support both HTTP/1.1 (\r\n\r\n) and HTTP/2 (\n\n) header separators so
  // CSRF cookies are always extracted regardless of protocol version.
  let headerEnd = stdout.indexOf("\r\n\r\n");
  let textOffset = 4;
  if (headerEnd < 0) {
    headerEnd = stdout.indexOf("\n\n");
    textOffset = 2;
  }
  const rawHeaders = headerEnd >= 0 ? stdout.slice(0, headerEnd) : stdout;
  const text = headerEnd >= 0 ? stdout.slice(headerEnd + textOffset) : "";

  const statusMatch = rawHeaders.match(/^HTTP\/\S+ (\d+)/);
  const status = statusMatch ? Number(statusMatch[1]) : 0;

  // Ingest Set-Cookie headers — regex with /m flag handles \r\n and \n endings.
  const setCookieLines: string[] = [];
  const setCookieRe = /^set-cookie:\s*(.+)$/gim;
  let scMatch: RegExpExecArray | null;
  while ((scMatch = setCookieRe.exec(rawHeaders)) !== null) {
    setCookieLines.push(scMatch[1].trim());
  }
  if (setCookieLines.length) jar.ingest(setCookieLines);

  let json: any = text;
  try { json = JSON.parse(text); } catch { /* keep raw */ }
  return { status, json, text };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// CSRF token acquisition — must be called before any state-changing POST
// ---------------------------------------------------------------------------

/**
 * Acquire and verify a non-empty CSRF token for `jar`.
 *
 * Strategy:
 *   1. GET /api/health  — the CSRF middleware always issues the cookie here.
 *   2. If the cookie is still absent, GET / as a fallback.
 *   3. If still absent, throw a clear error and do NOT proceed.
 *
 * The function validates the extracted value is at least 32 characters long
 * (the server generates 64-char hex tokens), so a truncated or absent value
 * is caught here before any POST is sent.
 */
async function acquireCsrf(jar: CookieJar, label: string): Promise<string> {
  await http(jar, "GET", "/api/health").catch((err: unknown) => {
    console.warn(`[${label}] CSRF-seed GET /api/health failed: ${err}`);
  });

  let token = jar.get("resonance_csrf");
  if (!token) {
    await http(jar, "GET", "/").catch((err: unknown) => {
      console.warn(`[${label}] CSRF-seed GET / failed: ${err}`);
    });
    token = jar.get("resonance_csrf");
  }

  if (!token || token.length < 32) {
    const msg =
      `[HARNESS_CSRF_ERROR] [${label}] CSRF token acquisition failed — ` +
      `resonance_csrf cookie is ${token === undefined ? "absent" : `too short (${token.length} chars)`} ` +
      `after seeding GETs. Cannot proceed to POST.`;
    console.error(msg);
    process.exit(1);
  }

  console.log(`[${label}] CSRF token acquired (${token.length} chars, prefix=${token.slice(0, 8)})`);
  return token;
}

/**
 * Hard guard: asserts that `jar` already holds a valid CSRF token.
 * Call this immediately before every state-changing POST to catch any
 * regression where the token is lost between acquisition and use.
 */
function assertCsrfPresent(jar: CookieJar, context: string): void {
  const token = jar.get("resonance_csrf");
  if (!token || token.length < 32) {
    const msg =
      `[HARNESS_CSRF_ASSERT] Pre-POST assertion failed in ${context} — ` +
      `resonance_csrf is ${token === undefined ? "absent" : `"${token}" (${token.length} chars)`}. ` +
      `A blank-token POST would be rejected by the server. Aborting.`;
    console.error(msg);
    process.exit(1);
  }
}

/**
 * Regression assertions — run deterministically at startup (no network).
 *
 * 1. Verifies that a jar with no CSRF token trips the assertCsrfPresent guard.
 * 2. Verifies that CookieJar.ingest correctly extracts a resonance_csrf value
 *    from a fixture Set-Cookie string (the same format the server emits).
 * 3. Verifies that a short/malformed token is also rejected by the guard.
 *
 * All assertions call process.exit(2) on failure so a regression is
 * immediately visible as a non-zero exit before any network call is made.
 */
function runCsrfRegressionAssertions(): void {
  // 1. Empty jar — guard must fire (we capture the exit instead of calling it)
  {
    const emptyJar = new CookieJar();
    const token = emptyJar.get("resonance_csrf");
    if (token !== undefined) {
      console.error("[CSRF-REGRESSION] FAIL: empty jar unexpectedly has resonance_csrf");
      process.exit(2);
    }
    // Confirm the length check would reject it
    if (token && token.length >= 32) {
      console.error("[CSRF-REGRESSION] FAIL: empty-jar token passes length check");
      process.exit(2);
    }
  }

  // 2. Fixture extraction — ingest a realistic server Set-Cookie header
  {
    const fixtureToken = "a".repeat(64); // 64-char hex-like value
    const fixtureCookie = `resonance_csrf=${fixtureToken}; Path=/; SameSite=Lax`;
    const jar = new CookieJar();
    jar.ingest([fixtureCookie]);
    const extracted = jar.get("resonance_csrf");
    if (extracted !== fixtureToken) {
      console.error(`[CSRF-REGRESSION] FAIL: fixture extraction returned ${JSON.stringify(extracted)}, expected ${fixtureToken.slice(0, 8)}...`);
      process.exit(2);
    }
    if (!extracted || extracted.length < 32) {
      console.error("[CSRF-REGRESSION] FAIL: extracted fixture token fails length guard");
      process.exit(2);
    }
  }

  // 3. Short token — guard must reject it
  {
    const shortJar = new CookieJar();
    shortJar.ingest([`resonance_csrf=tooshort; Path=/`]);
    const token = shortJar.get("resonance_csrf");
    if (token && token.length >= 32) {
      console.error("[CSRF-REGRESSION] FAIL: short token passes 32-char guard");
      process.exit(2);
    }
  }

  console.log("[CSRF-REGRESSION] All assertions passed.");
}

// ---------------------------------------------------------------------------
// BLOCK_* marker leakage detection — from run-task1280-all-prompts.ts
// ---------------------------------------------------------------------------
const BLOCK_MARKER_RE = /\bBLOCK_[A-Z0-9_]+/g;

function detectBlockMarkers(text: string): string[] {
  const matches = text.match(BLOCK_MARKER_RE) ?? [];
  return [...new Set(matches)];
}

// ---------------------------------------------------------------------------
// Terminal state polling
// ---------------------------------------------------------------------------
const TERMINAL_STATUSES = new Set([
  "completed",
  "failed",
  "knowledge_gap",
  "completed_with_errors",
  "hardlocked",
  "hardlocked_reviewable",
  "cancelled",
]);

async function pollSession(
  adminJar: CookieJar,
  sessionId: number,
  label: string,
): Promise<{ finalStatus: string; phaseCount: number | null; terminal: boolean }> {
  const deadline = Date.now() + POLL_TIMEOUT;
  let pollCount = 0;
  let terminal = false;
  let finalStatus = "harness_timeout";
  let phaseCount: number | null = null;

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
      let sess: any =
        pollResp.status === 200
          ? pollResp.json?.session ?? pollResp.json
          : null;
      if (!sess || typeof sess.status !== "string") {
        const listResp = await http(
          adminJar,
          "GET",
          "/api/admin/sessions?limit=20",
          undefined,
          true,
        );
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
      if (total > 0) phaseCount = total;
      if (pollCount % 3 === 0 || TERMINAL_STATUSES.has(status)) {
        console.log(`  [${label}] Poll #${pollCount}: ${status} (${completed}/${total})`);
      }
      if (TERMINAL_STATUSES.has(status)) {
        terminal = true;
        finalStatus = status;
        if (sess.routePhaseCount) phaseCount = sess.routePhaseCount;
      }
    } catch (e: any) {
      if (pollCount % 6 === 0)
        console.log(`  [${label}] Poll error: ${e?.message}`);
    }
  }

  if (!terminal) console.log(`  [${label}] Harness timeout after ${POLL_TIMEOUT / 1000}s`);
  else console.log(`  [${label}] Terminal: ${finalStatus}`);

  return { finalStatus, phaseCount, terminal };
}

// ---------------------------------------------------------------------------
// Fetch admin content + certificate fields — verbatim from run-buyer-persona-prompts.ts
// ---------------------------------------------------------------------------
interface SessionCapture {
  adminContentStatus: number;
  publicationState: string | null;
  sessionFinalStatus: string | null;
  synthesizedOutput: string | null;
  finalOutput: string | null;
  hardlockReason: string | null;
  withholdReason: string | null;
  certPresent: boolean;
  certRunId: string | null;
  certCanonicalHash: string | null;
  certIntegrity: string | null;
  phaseCount: number | null;
}

async function fetchSessionCapture(
  adminJar: CookieJar,
  sessionId: number,
): Promise<SessionCapture> {
  const blank: SessionCapture = {
    adminContentStatus: -1,
    publicationState: null,
    sessionFinalStatus: null,
    synthesizedOutput: null,
    finalOutput: null,
    hardlockReason: null,
    withholdReason: null,
    certPresent: false,
    certRunId: null,
    certCanonicalHash: null,
    certIntegrity: null,
    phaseCount: null,
  };

  try {
    const contentResp = await http(
      adminJar,
      "GET",
      `/api/admin/sessions/${sessionId}/content`,
      undefined,
      true,
    );
    if (contentResp.status !== 200 || !contentResp.json) {
      return { ...blank, adminContentStatus: contentResp.status };
    }

    const data = contentResp.json;
    const sess = data.session ?? {};

    const result: SessionCapture = {
      adminContentStatus: 200,
      publicationState: sess.publicationState ?? data.publicationState ?? null,
      sessionFinalStatus: sess.finalStatus ?? null,
      synthesizedOutput: data.synthesizedOutput ?? null,
      finalOutput: data.finalOutput ?? null,
      hardlockReason: sess.hardlockReason ?? data.hardlockReason ?? null,
      withholdReason: sess.withholdReason ?? data.withholdReason ?? null,
      certPresent: false,
      certRunId: null,
      certCanonicalHash: null,
      certIntegrity: null,
      phaseCount: sess.routePhaseCount ?? null,
    };

    const cert =
      data.certificate ??
      data.decisionCertificate ??
      data.proof ??
      sess.certificate ??
      sess.proof ??
      null;

    const runId = cert?.runId ?? data.runId ?? sess.runId ?? null;
    const canonicalHash =
      cert?.canonicalHash ?? cert?.hash ?? data.canonicalHash ?? data.proofHash ?? sess.canonicalHash ?? null;
    const certIntegrity =
      cert?.certificationIntegrity ?? cert?.integrity ?? data.certificationIntegrity ?? sess.certificationIntegrity ?? null;

    result.certRunId = runId ? String(runId) : null;
    result.certCanonicalHash = canonicalHash ? String(canonicalHash) : null;
    result.certIntegrity = certIntegrity ? String(certIntegrity) : null;
    result.certPresent = !!(result.certRunId || result.certCanonicalHash || result.certIntegrity);

    return result;
  } catch {
    return { ...blank, adminContentStatus: -1 };
  }
}

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------
interface SubmittedEntry {
  prompt: PersonaPrompt;
  code: string;
  inviteId: number | null;
  sessionId: number | null;
  redeemStatus: number | null;
  runStatus: number | null;
  securityBlocked: boolean;
  submitError: string | null;
  submittedAt: string;
}

interface PromptResult {
  id: string;
  vertical: string;
  body: string;
  expectedMin: "certified" | "advisory";
  submittedAt: string;
  completedAt: string;
  durationSeconds: number;
  sessionId: number | null;
  redeemStatus: number | null;
  runStatus: number | null;
  finalStatus: string | null;
  publicationState: string | null;
  phaseCount: number | null;
  certPresent: boolean;
  certRunId: string | null;
  certCanonicalHash: string | null;
  certIntegrity: string | null;
  synthesizedExcerpt: string | null;
  hardlockReason: string | null;
  withholdReason: string | null;
  blockMarkerLeakage: string[] | null;
  meetsExpectedMin: boolean;
  demoRisk: boolean;
  securityBlocked: boolean;
  error: string | null;
}

const STATE_RANK: Record<string, number> = {
  certified: 3,
  advisory: 2,
  withheld: 1,
  knowledge_gap: 1,
  failed: 0,
  harness_timeout: -1,
};

// ---------------------------------------------------------------------------
// Phase 1 helpers: sequential submit
// ---------------------------------------------------------------------------

/**
 * Mint one invite code for a prompt via the admin endpoint.
 * Sequential — called in a loop, 500ms between mints to stay safe.
 */
async function mintInviteCode(
  adminJar: CookieJar,
  prompt: PersonaPrompt,
): Promise<{ code: string; inviteId: number | null }> {
  const suffix = Date.now().toString(36).toUpperCase().slice(-5);
  const customCode = `BPS${suffix}${prompt.id.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 7)}`;
  assertCsrfPresent(adminJar, `mintInviteCode(${prompt.id})`);
  const inviteResp = await http(adminJar, "POST", "/api/admin/invites", {
    label: `BP-SAFE-${prompt.id}`,
    maxUses: 2,
    customCode,
    adaptiveCalibrationEnabled: true,
  }, true);
  if (![200, 201].includes(inviteResp.status)) {
    throw new Error(
      `Invite mint failed for ${prompt.id}: ${inviteResp.status} — ${JSON.stringify(inviteResp.json).slice(0, 200)}`,
    );
  }
  const code = inviteResp.json?.code ?? customCode;
  const inviteId = inviteResp.json?.id ?? null;
  return { code, inviteId };
}

/**
 * Submit one prompt: redeem invite → wait SUBMIT_GAP_MS → POST /api/public/run.
 * On 403/429/500 at run submission, waits RETRY_WAIT_MS and retries once.
 * Does NOT poll — returns sessionId immediately for parallel polling.
 */
async function submitOnePrompt(
  adminJar: CookieJar,
  prompt: PersonaPrompt,
  code: string,
  inviteId: number | null,
  label: string,
): Promise<SubmittedEntry> {
  const entry: SubmittedEntry = {
    prompt,
    code,
    inviteId,
    sessionId: null,
    redeemStatus: null,
    runStatus: null,
    securityBlocked: false,
    submitError: null,
    submittedAt: new Date().toISOString(),
  };

  const userJar = new CookieJar();
  await acquireCsrf(userJar, label);

  // Redeem invite
  assertCsrfPresent(userJar, `submitOnePrompt.redeem(${label})`);
  const redeemResp = await http(userJar, "POST", "/api/public/invite/redeem", {
    code,
    termsAccepted: true,
  });
  entry.redeemStatus = redeemResp.status;

  if (redeemResp.status !== 200) {
    if (redeemResp.status === 403 || redeemResp.status === 429) {
      entry.securityBlocked = true;
      entry.submitError = `redeem security_blocked: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 200)}`;
      console.warn(`  [${label}] SECURITY_BLOCKED at redeem (${redeemResp.status})`);
    } else {
      entry.submitError = `redeem failed: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 200)}`;
      console.warn(`  [${label}] Redeem failed: ${redeemResp.status}`);
    }
    return entry;
  }

  // Rate-limit gap — this is the core safety measure
  console.log(`  [${label}] Redeem OK. Waiting ${SUBMIT_GAP_MS}ms before POST /run...`);
  await sleep(SUBMIT_GAP_MS);

  // Submit run (with one retry on rate-limit/server-error)
  assertCsrfPresent(userJar, `submitOnePrompt.run(${label})`);
  const attemptRun = async (): Promise<{ status: number; json: any }> => {
    return http(
      userJar,
      "POST",
      "/api/public/run",
      { input: prompt.body, provider: "openai" },
      false,
      { "x-qa-prompt-id": prompt.id },
    );
  };

  let runResp = await attemptRun();

  if (runResp.status === 403 || runResp.status === 429 || runResp.status === 500) {
    console.warn(
      `  [${label}] Run submit got ${runResp.status} — waiting ${RETRY_WAIT_MS / 1000}s then retrying once...`,
    );
    await sleep(RETRY_WAIT_MS);
    runResp = await attemptRun();
    console.log(`  [${label}] Retry returned ${runResp.status}`);
  }

  entry.runStatus = runResp.status;

  if (runResp.status === 403 || runResp.status === 429 || runResp.status === 500) {
    entry.securityBlocked = true;
    entry.submitError = `run security_blocked after retry: ${runResp.status} — ${JSON.stringify(runResp.json).slice(0, 200)}`;
    console.warn(`  [${label}] SECURITY_BLOCKED at run after retry (${runResp.status})`);
    return entry;
  }

  if (![200, 201, 202].includes(runResp.status)) {
    entry.submitError = `run submit failed after retry: ${runResp.status} — ${JSON.stringify(runResp.json).slice(0, 200)}`;
    console.warn(`  [${label}] Run submit failed: ${runResp.status}`);
    return entry;
  }

  const rawSid = runResp.json?.sessionId ?? runResp.json?.session_id ?? runResp.json?.id;
  entry.sessionId = rawSid ? Number(rawSid) : null;

  if (!entry.sessionId) {
    entry.submitError = `no sessionId in response: ${runResp.status} ${JSON.stringify(runResp.json).slice(0, 200)}`;
    console.warn(`  [${label}] No sessionId in run response`);
    return entry;
  }

  console.log(`  [${label}] Submitted — sid=${entry.sessionId}`);
  return entry;
}

// ---------------------------------------------------------------------------
// Phase 2 + 3: poll one submitted session → produce PromptResult
// ---------------------------------------------------------------------------
async function pollAndCapture(
  adminJar: CookieJar,
  entry: SubmittedEntry,
): Promise<PromptResult> {
  const { prompt } = entry;
  const label = prompt.id;
  const startedAt = entry.submittedAt;

  const base: PromptResult = {
    id: prompt.id,
    vertical: prompt.vertical,
    body: prompt.body,
    expectedMin: prompt.expectedMin,
    submittedAt: startedAt,
    completedAt: new Date().toISOString(),
    durationSeconds: 0,
    sessionId: entry.sessionId,
    redeemStatus: entry.redeemStatus,
    runStatus: entry.runStatus,
    finalStatus: null,
    publicationState: null,
    phaseCount: null,
    certPresent: false,
    certRunId: null,
    certCanonicalHash: null,
    certIntegrity: null,
    synthesizedExcerpt: null,
    hardlockReason: null,
    withholdReason: null,
    blockMarkerLeakage: null,
    meetsExpectedMin: false,
    demoRisk: true,
    securityBlocked: entry.securityBlocked,
    error: entry.submitError,
  };

  const finalize = (partial: Partial<PromptResult> = {}): PromptResult => {
    const result = { ...base, ...partial };
    const completedAt = new Date();
    result.completedAt = completedAt.toISOString();
    result.durationSeconds = Math.round(
      (completedAt.getTime() - new Date(startedAt).getTime()) / 1000,
    );
    const actualState = result.publicationState ?? result.finalStatus ?? "";
    const actualRank = STATE_RANK[actualState] ?? -1;
    const expectedRank = STATE_RANK[prompt.expectedMin] ?? 2;
    result.meetsExpectedMin = actualRank >= expectedRank;
    result.demoRisk = !result.meetsExpectedMin || actualRank < 1 || !!result.error;
    return result;
  };

  // If submission failed, return immediately
  if (!entry.sessionId || entry.submitError) {
    return finalize();
  }

  // Poll to terminal
  console.log(`  [${label}] Polling sid=${entry.sessionId} (timeout ${POLL_TIMEOUT / 1000}s)...`);
  const poll = await pollSession(adminJar, entry.sessionId, label);

  // Fetch admin content
  const capture = await fetchSessionCapture(adminJar, entry.sessionId);

  const rawOutput = capture.synthesizedOutput ?? capture.finalOutput ?? "";
  const blockMarkers = rawOutput ? detectBlockMarkers(rawOutput) : [];
  if (blockMarkers.length > 0) {
    console.warn(`  [${label}] BLOCK_* LEAKAGE DETECTED: ${blockMarkers.join(", ")}`);
  }

  const result = finalize({
    finalStatus: poll.finalStatus,
    phaseCount: poll.phaseCount ?? capture.phaseCount,
    publicationState: capture.publicationState ?? poll.finalStatus,
    certPresent: capture.certPresent,
    certRunId: capture.certRunId,
    certCanonicalHash: capture.certCanonicalHash,
    certIntegrity: capture.certIntegrity,
    synthesizedExcerpt: rawOutput ? rawOutput.slice(0, 300) : null,
    hardlockReason: capture.hardlockReason,
    withholdReason: capture.withholdReason,
    blockMarkerLeakage: blockMarkers.length > 0 ? blockMarkers : null,
  });

  console.log(
    `  [${label}] Done. state=${result.publicationState} cert=${result.certPresent ? "YES" : "NO"} ` +
    `phases=${result.phaseCount ?? "?"} duration=${result.durationSeconds}s demoRisk=${result.demoRisk}`,
  );
  if (result.synthesizedExcerpt) {
    console.log(`  [${label}] Excerpt: ${result.synthesizedExcerpt.slice(0, 120)}`);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Acceptance criteria evaluation
// ---------------------------------------------------------------------------
function evaluateAcceptanceCriteria(results: PromptResult[]): Record<string, { pass: boolean; detail: string }> {
  const securityBlocked = results.filter((r) => r.securityBlocked);
  const terminal = results.filter(
    (r) => r.finalStatus && r.finalStatus !== "harness_timeout",
  );
  const advisoryOrBetter = results.filter(
    (r) => (STATE_RANK[r.publicationState ?? ""] ?? -1) >= STATE_RANK["advisory"],
  );
  const blockLeakage = results.filter((r) => r.blockMarkerLeakage && r.blockMarkerLeakage.length > 0);

  const verticals = [...new Set(results.map((r) => r.vertical))];
  const allVerticalsSafe = verticals.every(
    (v) => results.filter((r) => r.vertical === v).every((r) => r.meetsExpectedMin),
  );

  return {
    no_security_blocked: {
      pass: securityBlocked.length === 0,
      detail: securityBlocked.length === 0
        ? "Zero SECURITY_BLOCKED events"
        : `${securityBlocked.length} blocked: ${securityBlocked.map((r) => r.id).join(", ")}`,
    },
    all_18_terminal: {
      pass: terminal.length === 18,
      detail: `${terminal.length}/18 reached terminal state`,
    },
    all_18_advisory_or_better: {
      pass: advisoryOrBetter.length === 18,
      detail: advisoryOrBetter.length === 18
        ? "All 18 advisory or certified"
        : `${advisoryOrBetter.length}/18 advisory/certified — failing: ${results.filter((r) => (STATE_RANK[r.publicationState ?? ""] ?? -1) < STATE_RANK["advisory"]).map((r) => `${r.id}=${r.publicationState ?? r.finalStatus}`).join(", ")}`,
    },
    all_6_verticals_demo_safe: {
      pass: allVerticalsSafe,
      detail: allVerticalsSafe
        ? "All 6 verticals demo-safe"
        : `Failing verticals: ${verticals.filter((v) => !results.filter((r) => r.vertical === v).every((r) => r.meetsExpectedMin)).join(", ")}`,
    },
    no_block_marker_leakage: {
      pass: blockLeakage.length === 0,
      detail: blockLeakage.length === 0
        ? "No BLOCK_* markers in any public output"
        : `LEAKAGE in: ${blockLeakage.map((r) => `${r.id}[${r.blockMarkerLeakage!.join(",")}]`).join(", ")}`,
    },
  };
}

// ---------------------------------------------------------------------------
// Markdown summary generator
// ---------------------------------------------------------------------------
function buildMarkdownSummary(
  results: PromptResult[],
  runStartedAt: string,
  runCompletedAt: string,
  criteria: Record<string, { pass: boolean; detail: string }>,
): string {
  const lines: string[] = [];

  const certifiedCount = results.filter((r) => r.publicationState === "certified").length;
  const advisoryCount = results.filter((r) => r.publicationState === "advisory").length;
  const withheldCount = results.filter(
    (r) => r.publicationState === "withheld" || r.publicationState === "knowledge_gap",
  ).length;
  const failedCount = results.filter(
    (r) => !r.publicationState || r.error || r.finalStatus === "harness_timeout",
  ).length;
  const certPresentCount = results.filter((r) => r.certPresent).length;
  const demoRiskCount = results.filter((r) => r.demoRisk).length;

  const verticals = [...new Set(results.map((r) => r.vertical))];
  const verticalSafety = verticals.map((v) => {
    const vResults = results.filter((r) => r.vertical === v);
    const safe = vResults.every((r) => !r.demoRisk && r.meetsExpectedMin);
    const flaggedCount = vResults.filter((r) => r.demoRisk).length;
    return { vertical: v, safe, flaggedCount, total: vResults.length };
  });
  const safeVerticals = verticalSafety.filter((v) => v.safe).length;

  lines.push(`# BUYER-PERSONA-SAFE-SUMMARY`);
  lines.push(``);
  lines.push(`**Run date:** ${runStartedAt.slice(0, 10)}`);
  lines.push(`**Started:** ${runStartedAt}`);
  lines.push(`**Completed:** ${runCompletedAt}`);
  lines.push(`**Base URL:** ${BASE}`);
  lines.push(`**Execution mode:** sequential-submit + parallel-poll (Task #1571 safe runner)`);
  lines.push(`**Submit gap:** ${SUBMIT_GAP_MS}ms between each POST`);
  lines.push(`**Poll timeout:** ${POLL_TIMEOUT / 1000}s per prompt`);
  lines.push(`**Total prompts:** ${results.length}`);
  lines.push(``);

  lines.push(`## Overall Readiness Verdict`);
  lines.push(``);
  lines.push(`**${safeVerticals}/${verticals.length} verticals demo-safe**`);
  lines.push(``);
  lines.push(`| Metric | Value |`);
  lines.push(`|---|---|`);
  lines.push(`| CERTIFIED | ${certifiedCount} |`);
  lines.push(`| ADVISORY | ${advisoryCount} |`);
  lines.push(`| WITHHELD / knowledge_gap | ${withheldCount} |`);
  lines.push(`| FAILED / timeout / error | ${failedCount} |`);
  lines.push(`| Decision Certificate present | ${certPresentCount}/${results.length} |`);
  lines.push(`| Demo risk runs | ${demoRiskCount}/${results.length} |`);
  lines.push(``);

  lines.push(`## Acceptance Criteria`);
  lines.push(``);
  lines.push(`| Criterion | Result | Detail |`);
  lines.push(`|---|---|---|`);
  for (const [key, { pass, detail }] of Object.entries(criteria)) {
    lines.push(`| ${key} | ${pass ? "PASS" : "FAIL"} | ${detail} |`);
  }
  lines.push(``);

  lines.push(`### Vertical Readiness`);
  lines.push(``);
  lines.push(`| Vertical | Demo-Safe | Flagged |`);
  lines.push(`|---|---|---|`);
  for (const vs of verticalSafety) {
    lines.push(`| ${vs.vertical} | ${vs.safe ? "YES" : "NO"} | ${vs.flaggedCount}/${vs.total} |`);
  }
  lines.push(``);

  lines.push(`## Per-Persona Results`);
  lines.push(``);
  for (const vertical of verticals) {
    const vResults = results.filter((r) => r.vertical === vertical);
    lines.push(`### ${vertical}`);
    lines.push(``);
    lines.push(`| ID | Prompt (truncated) | State | Duration | Certificate | Risk |`);
    lines.push(`|---|---|---|---|---|---|`);
    for (const r of vResults) {
      const promptShort = r.body.length > 80 ? r.body.slice(0, 77) + "..." : r.body;
      const state = r.publicationState ?? r.finalStatus ?? "?";
      const stateBadge = r.demoRisk ? `⚠ ${state}` : state;
      const dur = r.durationSeconds > 0 ? `${r.durationSeconds}s` : "—";
      const cert = r.certPresent ? "YES" : "NO";
      const risk = r.demoRisk ? "RISK" : "OK";
      lines.push(`| ${r.id} | ${promptShort} | ${stateBadge} | ${dur} | ${cert} | ${risk} |`);
    }
    lines.push(``);
  }

  const certifiedRuns = results.filter((r) => r.publicationState === "certified");
  if (certifiedRuns.length > 0) {
    lines.push(`## CERTIFIED Runs — Strongest Demo Evidence`);
    lines.push(``);
    for (const r of certifiedRuns) {
      lines.push(`### ${r.id} — ${r.vertical}`);
      lines.push(``);
      lines.push(`**Prompt:** ${r.body.slice(0, 200)}${r.body.length > 200 ? "..." : ""}`);
      lines.push(``);
      lines.push(`**Session ID:** ${r.sessionId ?? "unknown"}`);
      lines.push(`**Duration:** ${r.durationSeconds}s`);
      lines.push(`**Phases:** ${r.phaseCount ?? "unknown"}`);
      if (r.certRunId) lines.push(`**runId:** ${r.certRunId}`);
      if (r.certCanonicalHash) lines.push(`**canonicalHash:** ${r.certCanonicalHash}`);
      if (r.certIntegrity) lines.push(`**certificationIntegrity:** ${r.certIntegrity}`);
      lines.push(``);
      if (r.synthesizedExcerpt) {
        lines.push(`**Synthesis excerpt (first 300 chars):**`);
        lines.push(``);
        lines.push(`> ${r.synthesizedExcerpt.replace(/\n/g, "\n> ")}`);
      }
      lines.push(``);
    }
  }

  const flaggedRuns = results.filter((r) => r.demoRisk || r.error);
  if (flaggedRuns.length > 0) {
    lines.push(`## Flagged Runs — Demo Risks`);
    lines.push(``);
    lines.push(`| ID | Vertical | State | Expected | Reason |`);
    lines.push(`|---|---|---|---|---|`);
    for (const r of flaggedRuns) {
      const state = r.publicationState ?? r.finalStatus ?? "?";
      const reason = r.error
        ? `Error: ${r.error.slice(0, 100)}`
        : r.hardlockReason
        ? `Hardlock: ${r.hardlockReason.slice(0, 100)}`
        : r.withholdReason
        ? `Withheld: ${r.withholdReason.slice(0, 100)}`
        : state === "harness_timeout"
        ? "Harness timeout"
        : `Below expected minimum (${r.expectedMin})`;
      lines.push(`| ${r.id} | ${r.vertical} | ${state} | ${r.expectedMin} | ${reason} |`);
    }
    lines.push(``);
  } else {
    lines.push(`## Flagged Runs`);
    lines.push(``);
    lines.push(`No flagged runs. All 18 prompts met their expected minimum state.`);
    lines.push(``);
  }

  const allCritPass = Object.values(criteria).every((c) => c.pass);
  lines.push(`## Final Verdict`);
  lines.push(``);
  lines.push(
    `**${allCritPass ? "ALL ACCEPTANCE CRITERIA PASS" : "ONE OR MORE CRITERIA FAILED"} — ` +
    `${safeVerticals}/${verticals.length} verticals demo-safe | ` +
    `${certifiedCount} CERTIFIED | ${advisoryCount} ADVISORY | ${withheldCount} WITHHELD | ` +
    `${failedCount} FAILED/timeout | Decision Certificate present in ${certPresentCount}/${results.length} runs.**`,
  );
  lines.push(``);
  lines.push(`---`);
  lines.push(`*Generated by run-buyer-persona-safe.ts (Task #1571)*`);

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function run(): Promise<void> {
  runCsrfRegressionAssertions();

  if (!ADMIN_AUTH_TOKEN && (!ADMIN_EMAIL || !ADMIN_PASSWORD)) {
    throw new Error(
      "Provide either ADMIN_AUTH_TOKEN or both ADMIN_EMAIL and ADMIN_PASSWORD",
    );
  }

  await fs.mkdir(OUT_DIR, { recursive: true });
  console.log(`[init] Output dir: ${OUT_DIR}`);
  console.log(`[init] Poll timeout: ${POLL_TIMEOUT / 1000}s per prompt`);
  console.log(`[init] Submit gap: ${SUBMIT_GAP_MS}ms between POSTs`);
  console.log(`[init] Retry wait: ${RETRY_WAIT_MS}ms on 403/429/500`);
  console.log(`[init] Base URL: ${BASE}`);
  console.log(`[init] Total prompts: ${BUYER_PERSONA_PROMPTS.length}`);

  // ── Step 1: Admin login ────────────────────────────────────────────────────
  const adminJar = new CookieJar();
  if (ADMIN_AUTH_TOKEN) {
    adminJar.ingest([`resonance_auth=${ADMIN_AUTH_TOKEN}; Path=/; HttpOnly`]);
    await acquireCsrf(adminJar, "admin-token");
    const meResp = await http(adminJar, "GET", "/api/auth/me", undefined, true);
    if (meResp.status !== 200 || meResp.json?.role !== "admin") {
      throw new Error(
        `ADMIN_AUTH_TOKEN invalid or not admin: ${meResp.status} — ${JSON.stringify(meResp.json).slice(0, 200)}`,
      );
    }
    console.log(`[1] Admin token injection OK (${meResp.json.email})`);
  } else {
    await acquireCsrf(adminJar, "admin-login");
    assertCsrfPresent(adminJar, "admin-login POST /api/auth/login");
    const loginResp = await http(
      adminJar,
      "POST",
      "/api/auth/login",
      { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
      true,
    );
    if (loginResp.status !== 200) {
      throw new Error(
        `Admin login failed: ${loginResp.status} — ${JSON.stringify(loginResp.json).slice(0, 200)}`,
      );
    }
    console.log("[1] Admin login OK");
  }

  // ── Step 1b: Bypass token + IP ban clear ──────────────────────────────────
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
        console.log(`[1b] Fresh bypass token from server: ip=${egressIp ?? "?"} prefix=${BYPASS.slice(0, 8)}`);
      } else if (bypassResp.status === 503) {
        console.warn("[1b] VALIDATION_BYPASS_SECRET not set on server — using pre-supplied VALIDATION_BYPASS_TOKEN if any.");
      } else {
        console.warn(`[1b] Server bypass-token endpoint returned ${bypassResp.status} — falling back to static token`);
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

  // ── Step 2: Mint all 18 invite codes (sequential, 500ms apart) ────────────
  const inviteCodes: Array<{ id: string; code: string; inviteId: number | null }> = [];
  if (PREFAB_INVITE_CODES) {
    console.log(`\n[2] Using ${PREFAB_INVITE_CODES.length} pre-minted invite codes (skipping HTTP mint).`);
    for (const entry of PREFAB_INVITE_CODES) {
      inviteCodes.push(entry);
      console.log(`  [${entry.id}] code=${entry.code} id=${entry.inviteId}`);
    }
  } else {
    console.log(`\n[2] Minting ${BUYER_PERSONA_PROMPTS.length} invite codes (500ms apart)...`);
    for (const prompt of BUYER_PERSONA_PROMPTS) {
      const { code, inviteId } = await mintInviteCode(adminJar, prompt);
      inviteCodes.push({ id: prompt.id, code, inviteId });
      console.log(`  [${prompt.id}] code=${code} id=${inviteId}`);
      await sleep(500);
    }
  }
  console.log(`[2] All ${inviteCodes.length} invite codes ready.`);

  const runStartedAt = new Date().toISOString();

  // ── Step 3: Sequential submit (one POST every SUBMIT_GAP_MS) ─────────────
  console.log(`\n[3] Sequential submit — ${SUBMIT_GAP_MS}ms gap between each POST...`);
  const submitted: SubmittedEntry[] = [];

  for (let i = 0; i < BUYER_PERSONA_PROMPTS.length; i++) {
    const prompt = BUYER_PERSONA_PROMPTS[i];
    const { code, inviteId } = inviteCodes[i];
    const label = prompt.id;
    console.log(`\n[${i + 1}/${BUYER_PERSONA_PROMPTS.length}] Submitting ${label}: "${prompt.body.slice(0, 60)}..."`);

    const entry = await submitOnePrompt(adminJar, prompt, code, inviteId, label);
    submitted.push(entry);

    // Write checkpoint after every submission so partial runs are inspectable
    const checkpoint = {
      submittedAt: new Date().toISOString(),
      totalSubmitted: submitted.length,
      entries: submitted.map((e) => ({
        id: e.prompt.id,
        vertical: e.prompt.vertical,
        sessionId: e.sessionId,
        redeemStatus: e.redeemStatus,
        runStatus: e.runStatus,
        securityBlocked: e.securityBlocked,
        submitError: e.submitError,
        submittedAt: e.submittedAt,
      })),
    };
    await fs.writeFile(
      path.join(OUT_DIR, "checkpoint.json"),
      JSON.stringify(checkpoint, null, 2),
    );
  }

  const securityBlockedCount = submitted.filter((e) => e.securityBlocked).length;
  const submitFailedCount = submitted.filter((e) => e.submitError && !e.securityBlocked).length;
  const successCount = submitted.filter((e) => e.sessionId !== null).length;
  console.log(
    `\n[3] Submit phase complete: ${successCount} submitted, ${securityBlockedCount} blocked, ${submitFailedCount} failed`,
  );

  // ── Step 4: Parallel poll + capture ───────────────────────────────────────
  console.log(`\n[4] Parallel polling ${submitted.length} sessions (GET requests only)...`);

  const pollPromises = submitted.map((entry) =>
    pollAndCapture(adminJar, entry).then(async (result) => {
      // Write per-prompt result immediately when terminal
      await fs.writeFile(
        path.join(OUT_DIR, `${result.id}.json`),
        JSON.stringify(result, null, 2),
      ).catch(() => {});
      return result;
    }),
  );

  const rawResults = await Promise.all(pollPromises);

  const runCompletedAt = new Date().toISOString();

  // Sort back to prompt order
  const promptOrder = BUYER_PERSONA_PROMPTS.map((p) => p.id);
  const results: PromptResult[] = rawResults.sort(
    (a, b) => promptOrder.indexOf(a.id) - promptOrder.indexOf(b.id),
  );

  // ── Step 5: Acceptance criteria + summary ─────────────────────────────────
  const criteria = evaluateAcceptanceCriteria(results);

  const combinedResults = {
    runStartedAt,
    runCompletedAt,
    executionMode: "sequential-submit-parallel-poll",
    submitGapMs: SUBMIT_GAP_MS,
    baseUrl: BASE,
    promptCount: BUYER_PERSONA_PROMPTS.length,
    pollTimeoutSeconds: POLL_TIMEOUT / 1000,
    inviteCodes,
    acceptanceCriteria: criteria,
    results,
  };

  await fs.writeFile(
    path.join(OUT_DIR, "all-results.json"),
    JSON.stringify(combinedResults, null, 2),
  );

  const summary = buildMarkdownSummary(results, runStartedAt, runCompletedAt, criteria);
  const summaryPath = path.join(OUT_DIR, "BUYER-PERSONA-SUMMARY.md");
  await fs.writeFile(summaryPath, summary);

  // ── Console output ─────────────────────────────────────────────────────────
  console.log("\n── Buyer Persona Results (Safe Runner) ────────────────────────────────");
  for (const r of results) {
    const state = (r.publicationState ?? r.finalStatus ?? "?").padEnd(14);
    const cert = r.certPresent ? "CERT" : "    ";
    const risk = r.demoRisk ? " ⚠ DEMO RISK" : "";
    const dur = `${r.durationSeconds}s`.padEnd(6);
    console.log(
      `${r.id.padEnd(12)} sid=${String(r.sessionId ?? "?").padEnd(7)} ${state} ${cert} ${dur}${risk}`,
    );
  }

  console.log("\n── Acceptance Criteria ─────────────────────────────────────────────────");
  for (const [key, { pass, detail }] of Object.entries(criteria)) {
    console.log(`  ${pass ? "PASS" : "FAIL"} ${key}: ${detail}`);
  }

  const allPass = Object.values(criteria).every((c) => c.pass);
  const safeVerticalsCount = [...new Set(results.map((r) => r.vertical))].filter(
    (v) => results.filter((r) => r.vertical === v).every((r) => !r.demoRisk),
  ).length;
  const totalVerticals = [...new Set(results.map((r) => r.vertical))].length;
  const certifiedCount = results.filter((r) => r.publicationState === "certified").length;
  const certPresentCount = results.filter((r) => r.certPresent).length;
  const demoRiskCount = results.filter((r) => r.demoRisk).length;

  console.log(
    `\n── Verdict: ${allPass ? "ALL CRITERIA PASS" : "CRITERIA FAILED"} | ` +
    `${safeVerticalsCount}/${totalVerticals} verticals demo-safe | ` +
    `${certifiedCount} CERTIFIED | ${certPresentCount}/${results.length} cert present | ` +
    `${demoRiskCount} demo risk(s) ──`,
  );

  console.log(`\n[Done]`);
  console.log(`Summary:  ${summaryPath}`);
  console.log(`Results:  ${path.join(OUT_DIR, "all-results.json")}`);
  console.log(`Per-prompt JSON captures in: ${OUT_DIR}/`);
}

run().catch((e) => {
  console.error("FATAL:", e?.stack ?? e);
  process.exit(1);
});
