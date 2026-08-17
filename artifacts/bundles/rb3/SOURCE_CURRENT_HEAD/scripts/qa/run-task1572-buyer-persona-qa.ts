#!/usr/bin/env tsx
/**
 * Task #1572 — Buyer Persona QA (15 prompts, GPT only, UI-equivalent path)
 *
 * Submits 15 buyer-persona prompts through the public API endpoints
 * (the same endpoints /api/public/run and /api/public/invite/redeem that
 * the browser UI calls). Each prompt gets its own isolated invite code
 * and user session — identical to what the UI does when a user redeems
 * a code and submits.
 *
 * Usage:
 *   BASE_URL=http://localhost:5000 \
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... \
 *     npx tsx scripts/qa/run-task1572-buyer-persona-qa.ts
 *
 * Optional:
 *   QA_OUT_DIR   — output directory (default: .local/qa/task1572/<timestamp>)
 *   POLL_TIMEOUT — seconds per prompt (default: 900)
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";

const BASE = process.env.BASE_URL ?? "http://localhost:5000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const POLL_TIMEOUT_MS = Number(process.env.POLL_TIMEOUT ?? 900) * 1000;
const SUBMIT_GAP_MS = 5000;
const OUT_DIR =
  process.env.QA_OUT_DIR ??
  `.local/qa/task1572/${new Date().toISOString().replace(/[:.]/g, "-")}`;

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD are required");
}

// ---------------------------------------------------------------------------
// The 15 buyer persona prompts from Task #1572 spec (verbatim)
// ---------------------------------------------------------------------------
interface BuyerPrompt {
  n: number;
  group: string;
  body: string;
}

const PROMPTS: BuyerPrompt[] = [
  // ── Business decision-maker ───────────────────────────────────────────────
  {
    n: 1,
    group: "Business decision-maker",
    body: "We are deciding whether to expand into a new market this year or consolidate our existing position. What are the strongest arguments on each side and how should we weigh them?",
  },
  {
    n: 2,
    group: "Business decision-maker",
    body: "A key employee has threatened to leave unless we promote them. We are not sure they are ready. How do we make this decision without damaging the team or losing them?",
  },
  {
    n: 3,
    group: "Business decision-maker",
    body: "We have two vendors offering similar services at different price points. The cheaper one has a slightly worse track record. How do we evaluate the real risk of going with them?",
  },
  {
    n: 4,
    group: "Business decision-maker",
    body: "Our board is pushing for faster growth but our operations team says the infrastructure is not ready. How do we resolve this tension responsibly?",
  },
  {
    n: 5,
    group: "Business decision-maker",
    body: "We need to cut costs but do not want to harm the parts of the business that are actually working. What framework should we use to decide where to cut?",
  },
  // ── Consultant / analyst ──────────────────────────────────────────────────
  {
    n: 6,
    group: "Consultant / analyst",
    body: "A client believes their declining sales are due to pricing, but the data suggests it might be a product-market fit issue. How do I present this finding without losing their trust?",
  },
  {
    n: 7,
    group: "Consultant / analyst",
    body: "I have been asked to evaluate whether a company's strategy is sound, but the CEO clearly has emotional investment in it. How do I give an honest assessment without derailing the engagement?",
  },
  {
    n: 8,
    group: "Consultant / analyst",
    body: "Two datasets I am working with are telling contradictory stories about customer behaviour. How do I determine which one to trust, or whether to trust either?",
  },
  {
    n: 9,
    group: "Consultant / analyst",
    body: "I need to make a recommendation with incomplete data and a tight deadline. What is the most defensible way to do this?",
  },
  {
    n: 10,
    group: "Consultant / analyst",
    body: "A client keeps changing the scope of a project mid-engagement. How do I handle this professionally without letting it undermine the quality of the work?",
  },
  // ── Someone evaluating AI tools ───────────────────────────────────────────
  {
    n: 11,
    group: "Evaluating AI tools",
    body: "I want to know if AI-generated analysis is actually trustworthy or if I should just use it as a starting point and redo the work myself.",
  },
  {
    n: 12,
    group: "Evaluating AI tools",
    body: "How would I know if an AI system was giving me a confident-sounding answer that was actually wrong?",
  },
  {
    n: 13,
    group: "Evaluating AI tools",
    body: "I am considering using AI for strategic decisions in my business. What are the real risks I should be aware of before I do?",
  },
  {
    n: 14,
    group: "Evaluating AI tools",
    body: "What makes one AI analysis tool meaningfully better than another, and how would I test that in practice?",
  },
  {
    n: 15,
    group: "Evaluating AI tools",
    body: "I asked two different AI systems the same question and got very different answers. How do I decide which one to trust, or whether to trust either?",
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

function readSetCookies(headers: Headers): string[] {
  const raw = (headers as any).getSetCookie?.() as string[] | undefined;
  if (raw && Array.isArray(raw)) return raw;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function request(
  jar: CookieJar,
  method: string,
  url: string,
  body?: unknown,
): Promise<{ status: number; json: any; text: string }> {
  const headers: Record<string, string> = {
    "user-agent": "QA-Task1572/1.0",
    origin: BASE,
    referer: `${BASE}/`,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const cookie = jar.toHeader();
  if (cookie) headers["cookie"] = cookie;
  const csrf = jar.get("resonance_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 60_000);
  try {
    const res = await fetch(`${BASE}${url}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    jar.ingest(readSetCookies(res.headers));
    const text = await res.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch { /* keep raw */ }
    return { status: res.status, json, text };
  } finally {
    clearTimeout(t);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// CSRF token acquisition — must be called before any state-changing POST
// ---------------------------------------------------------------------------

/**
 * Acquire and verify a non-empty CSRF token for `jar` using native fetch.
 * Tries GET /api/health first, falls back to GET /, and fails fast with a
 * clear error if the token is still absent or shorter than 32 characters
 * after both attempts (the server generates 64-char hex tokens).
 */
async function acquireCsrfToken(jar: CookieJar, label: string): Promise<string> {
  await request(jar, "GET", "/api/health").catch((err: unknown) => {
    console.warn(`[${label}] CSRF-seed GET /api/health failed: ${err}`);
  });

  let token = jar.get("resonance_csrf");
  if (!token) {
    await request(jar, "GET", "/").catch((err: unknown) => {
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
 * Call this immediately before every state-changing POST.
 */
function assertCsrfToken(jar: CookieJar, context: string): void {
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
 * 1. Verifies that a jar with no CSRF token is correctly absent.
 * 2. Verifies that CookieJar.ingest correctly extracts a resonance_csrf value
 *    from a fixture Set-Cookie string (the same format the server emits).
 * 3. Verifies that a short/malformed token fails the length guard.
 *
 * All assertions call process.exit(2) on failure so a regression is
 * immediately visible as a non-zero exit before any network call is made.
 */
function runCsrfRegressionAssertions(): void {
  // 1. Empty jar — token must be absent
  {
    const emptyJar = new CookieJar();
    const token = emptyJar.get("resonance_csrf");
    if (token !== undefined) {
      console.error("[CSRF-REGRESSION] FAIL: empty jar unexpectedly has resonance_csrf");
      process.exit(2);
    }
    if (token && (token as string).length >= 32) {
      console.error("[CSRF-REGRESSION] FAIL: empty-jar token passes length check");
      process.exit(2);
    }
  }

  // 2. Fixture extraction — ingest a realistic server Set-Cookie header
  {
    const fixtureToken = "b".repeat(64); // 64-char hex-like value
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

  // 3. Short token — must fail the 32-char length guard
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
// Admin setup
// ---------------------------------------------------------------------------
async function loginAdmin(): Promise<CookieJar> {
  const jar = new CookieJar();
  await acquireCsrfToken(jar, "admin-login");
  assertCsrfToken(jar, "admin-login POST /api/auth/login");
  const resp = await request(jar, "POST", "/api/auth/login", {
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
  });
  if (resp.status !== 200) {
    throw new Error(`Admin login failed: ${resp.status} — ${JSON.stringify(resp.json).slice(0, 200)}`);
  }
  console.log(`[admin] logged in as ${resp.json?.email ?? ADMIN_EMAIL}`);
  return jar;
}

async function mintInvite(adminJar: CookieJar, label: string): Promise<{ code: string; id: number }> {
  const suffix = Date.now().toString(36).toUpperCase().slice(-6);
  const customCode = `T1572${suffix}`;
  assertCsrfToken(adminJar, `mintInvite(${label})`);
  const resp = await request(adminJar, "POST", "/api/admin/invites", {
    label,
    maxUses: 1,
    customCode,
    adaptiveCalibrationEnabled: false,
  });
  if (![200, 201].includes(resp.status)) {
    throw new Error(`Invite mint failed: ${resp.status} — ${JSON.stringify(resp.json).slice(0, 200)}`);
  }
  return { code: resp.json?.code ?? customCode, id: resp.json?.id };
}

// ---------------------------------------------------------------------------
// Submit one prompt
// ---------------------------------------------------------------------------
async function submitPrompt(
  code: string,
  promptBody: string,
): Promise<{ sessionId: number | null; error: string | null; userJar: CookieJar }> {
  const userJar = new CookieJar();
  await acquireCsrfToken(userJar, `submitPrompt(${code})`);

  // Redeem invite
  assertCsrfToken(userJar, `submitPrompt.redeem(${code})`);
  const redeemResp = await request(userJar, "POST", "/api/public/invite/redeem", {
    code,
    termsAccepted: true,
  });
  if (redeemResp.status !== 200) {
    return {
      sessionId: null,
      error: `redeem failed: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 200)}`,
      userJar,
    };
  }

  // Submit run (GPT only, ANALYZE mode for deep analysis)
  assertCsrfToken(userJar, `submitPrompt.run(${code})`);
  const runResp = await request(userJar, "POST", "/api/public/run", {
    input: promptBody,
    provider: "openai",
    executionMode: "analyze",
  });
  if (![200, 201, 202].includes(runResp.status)) {
    return {
      sessionId: null,
      error: `run submit failed: ${runResp.status} — ${JSON.stringify(runResp.json).slice(0, 200)}`,
      userJar,
    };
  }

  const sid =
    runResp.json?.sessionId ??
    runResp.json?.session_id ??
    runResp.json?.id ??
    null;
  return { sessionId: sid ? Number(sid) : null, error: null, userJar };
}

// ---------------------------------------------------------------------------
// Poll until terminal
// ---------------------------------------------------------------------------
const TERMINAL_STATUSES = new Set([
  "completed", "failed", "knowledge_gap", "completed_with_errors",
  "hardlocked", "hardlocked_reviewable", "cancelled", "withheld",
]);

async function pollUntilTerminal(
  adminJar: CookieJar,
  sessionId: number,
  label: string,
): Promise<{ finalStatus: string; terminal: boolean }> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let pollCount = 0;
  while (Date.now() < deadline) {
    await sleep(12_000);
    pollCount++;
    try {
      const resp = await request(adminJar, "GET", `/api/admin/sessions/${sessionId}`);
      const sess: any =
        resp.status === 200
          ? (resp.json?.session ?? resp.json)
          : null;
      if (!sess) {
        if (pollCount % 5 === 0) console.log(`  [P${label}] Poll #${pollCount}: not found`);
        continue;
      }
      const status: string = sess.status ?? "";
      const completed: number = sess.completedCount ?? 0;
      const total: number = sess.routePhaseCount ?? 0;
      if (pollCount % 3 === 0 || TERMINAL_STATUSES.has(status)) {
        console.log(`  [P${label}] Poll #${pollCount}: ${status} (${completed}/${total})`);
      }
      if (TERMINAL_STATUSES.has(status)) {
        console.log(`  [P${label}] → terminal: ${status}`);
        return { finalStatus: status, terminal: true };
      }
    } catch (e: any) {
      if (pollCount % 5 === 0) console.log(`  [P${label}] Poll error: ${e?.message}`);
    }
  }
  console.log(`  [P${label}] Harness timeout`);
  return { finalStatus: "harness_timeout", terminal: false };
}

// ---------------------------------------------------------------------------
// Fetch synthesized output
// ---------------------------------------------------------------------------
interface CapturedOutput {
  adminContentStatus: number;
  publicationState: string | null;
  finalStatus: string | null;
  synthesizedOutput: string | null;
  standardOutput: string | null;
  finalAnswer: string | null;
  hardlockReason: string | null;
  withholdReason: string | null;
  certPresent: boolean;
  runId: string | null;
}

async function captureOutput(adminJar: CookieJar, sessionId: number): Promise<CapturedOutput> {
  const blank: CapturedOutput = {
    adminContentStatus: -1,
    publicationState: null,
    finalStatus: null,
    synthesizedOutput: null,
    standardOutput: null,
    finalAnswer: null,
    hardlockReason: null,
    withholdReason: null,
    certPresent: false,
    runId: null,
  };

  try {
    const resp = await request(adminJar, "GET", `/api/admin/sessions/${sessionId}/content`);
    if (resp.status !== 200 || !resp.json) {
      return { ...blank, adminContentStatus: resp.status };
    }
    const d = resp.json;
    const sess = d.session ?? {};
    const cert = d.certificate ?? d.decisionCertificate ?? d.proof ?? sess.certificate ?? null;
    return {
      adminContentStatus: 200,
      publicationState: sess.publicationState ?? d.publicationState ?? null,
      finalStatus: sess.finalStatus ?? sess.status ?? null,
      synthesizedOutput: d.synthesizedOutput ?? d.finalOutput ?? null,
      standardOutput: d.standardOutput ?? d.baselineOutput ?? null,
      finalAnswer: d.finalAnswer ?? d.answer ?? null,
      hardlockReason: sess.hardlockReason ?? d.hardlockReason ?? null,
      withholdReason: sess.withholdReason ?? d.withholdReason ?? null,
      certPresent: !!(cert?.runId || cert?.canonicalHash || d.runId),
      runId: cert?.runId ?? d.runId ?? sess.runId ?? null,
    };
  } catch {
    return blank;
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
interface PromptRecord {
  n: number;
  group: string;
  body: string;
  code: string;
  inviteId: number;
  sessionId: number | null;
  submitError: string | null;
  submittedAt: string;
  completedAt: string;
  durationSeconds: number;
  finalStatus: string;
  terminal: boolean;
  output: CapturedOutput;
}

async function main() {
  runCsrfRegressionAssertions();

  await fs.mkdir(OUT_DIR, { recursive: true });
  console.log(`\n[Task #1572 QA] Output: ${OUT_DIR}`);
  console.log(`[Task #1572 QA] Base: ${BASE}`);
  console.log(`[Task #1572 QA] ${PROMPTS.length} prompts, poll timeout: ${POLL_TIMEOUT_MS / 1000}s each\n`);

  // --- Phase 1: Admin login + mint invite codes ---
  const adminJar = await loginAdmin();

  console.log(`\n[Phase 1] Minting ${PROMPTS.length} invite codes...`);
  const codes: Array<{ code: string; id: number }> = [];
  for (const p of PROMPTS) {
    const inv = await mintInvite(adminJar, `T1572-P${p.n}-${p.group.replace(/\s+/g, "-")}`);
    codes.push(inv);
    console.log(`  P${p.n}: code=${inv.code}`);
    await sleep(500);
  }
  console.log(`[Phase 1] All codes minted.\n`);

  // --- Phase 2: Sequential submit ---
  console.log(`[Phase 2] Submitting ${PROMPTS.length} prompts sequentially...`);
  const records: PromptRecord[] = [];

  for (let i = 0; i < PROMPTS.length; i++) {
    const p = PROMPTS[i];
    const { code, id: inviteId } = codes[i];
    const submittedAt = new Date().toISOString();

    console.log(`\n  → P${p.n} [${p.group}]`);
    console.log(`    "${p.body.slice(0, 80)}..."`);

    const { sessionId, error } = await submitPrompt(code, p.body);

    if (error || !sessionId) {
      console.log(`    ✗ Submit error: ${error}`);
      records.push({
        n: p.n, group: p.group, body: p.body, code, inviteId,
        sessionId: null, submitError: error, submittedAt,
        completedAt: new Date().toISOString(), durationSeconds: 0,
        finalStatus: "submit_error", terminal: false,
        output: { adminContentStatus: -1, publicationState: null, finalStatus: null,
          synthesizedOutput: null, standardOutput: null, finalAnswer: null,
          hardlockReason: null, withholdReason: null, certPresent: false, runId: null },
      });
    } else {
      console.log(`    ✓ sessionId=${sessionId}`);
      records.push({
        n: p.n, group: p.group, body: p.body, code, inviteId,
        sessionId, submitError: null, submittedAt,
        completedAt: "", durationSeconds: 0,
        finalStatus: "pending", terminal: false,
        output: { adminContentStatus: -1, publicationState: null, finalStatus: null,
          synthesizedOutput: null, standardOutput: null, finalAnswer: null,
          hardlockReason: null, withholdReason: null, certPresent: false, runId: null },
      });
    }

    // Gap between submissions
    if (i < PROMPTS.length - 1) await sleep(SUBMIT_GAP_MS);
  }

  // Save checkpoint
  await fs.writeFile(path.join(OUT_DIR, "submissions.json"), JSON.stringify(records, null, 2));
  console.log(`\n[Phase 2] All submitted. Checkpoint saved.\n`);

  // --- Phase 3: Sequential poll ---
  console.log(`[Phase 3] Polling until all terminal...`);
  for (const rec of records) {
    if (!rec.sessionId) continue;
    const { finalStatus, terminal } = await pollUntilTerminal(adminJar, rec.sessionId, String(rec.n));
    rec.finalStatus = finalStatus;
    rec.terminal = terminal;

    // Capture output
    rec.output = await captureOutput(adminJar, rec.sessionId);
    rec.completedAt = new Date().toISOString();
    rec.durationSeconds = Math.round(
      (new Date(rec.completedAt).getTime() - new Date(rec.submittedAt).getTime()) / 1000,
    );

    const synLen = rec.output.synthesizedOutput?.length ?? 0;
    console.log(`  P${rec.n}: ${finalStatus} | ps=${rec.output.publicationState ?? "-"} | synthLen=${synLen}`);

    // Save per-prompt result
    await fs.writeFile(
      path.join(OUT_DIR, `p${String(rec.n).padStart(2, "0")}.json`),
      JSON.stringify(rec, null, 2),
    );

    // Save intermediate checkpoint
    await fs.writeFile(path.join(OUT_DIR, "submissions.json"), JSON.stringify(records, null, 2));
  }

  // --- Phase 4: Summary ---
  const summary = records.map((r) => ({
    n: r.n,
    group: r.group,
    sessionId: r.sessionId,
    finalStatus: r.finalStatus,
    publicationState: r.output.publicationState,
    durationSeconds: r.durationSeconds,
    synthLen: r.output.synthesizedOutput?.length ?? 0,
    stdLen: r.output.standardOutput?.length ?? 0,
    certPresent: r.output.certPresent,
    runId: r.output.runId,
    submitError: r.submitError,
  }));

  await fs.writeFile(path.join(OUT_DIR, "summary.json"), JSON.stringify(summary, null, 2));
  await fs.writeFile(path.join(OUT_DIR, "all-outputs.json"), JSON.stringify(records, null, 2));

  console.log(`\n[Task #1572 QA] Done. Results in ${OUT_DIR}`);
  console.log("\n=== SUMMARY ===");
  for (const s of summary) {
    const pass = ["completed", "certified", "advisory", "completed_with_errors"].includes(s.finalStatus ?? "");
    const icon = pass ? "✓" : "✗";
    console.log(`  ${icon} P${s.n}: ${s.finalStatus} | ps=${s.publicationState ?? "-"} | synth=${s.synthLen}c | dur=${s.durationSeconds}s`);
  }

  const scored = records.filter((r) => r.output.synthesizedOutput || r.output.finalAnswer || r.output.standardOutput);
  console.log(`\n  Scored: ${scored.length}/${records.length}`);
}

main().catch((e) => {
  console.error("FATAL:", e);
  process.exit(1);
});
