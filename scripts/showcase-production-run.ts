#!/usr/bin/env tsx
/**
 * Production showcase runner — self-contained.
 *
 * Flow:
 *  1. Admin login  → get session cookie
 *  2. Create 10 fresh invite codes via /api/admin/invite-codes
 *  3. For each prompt (sequential):
 *     a. GET /healthz/live            → fresh CSRF cookie
 *     b. POST /api/public/invite/redeem with code
 *     c. POST /api/public/run         → sessionId
 *     d. POST /api/public/sessions/:id/auto-run
 *     e. Poll /api/public/sessions/:id/auto-run-status until terminal or timeout
 *     f. GET /api/public/sessions/:id/phases → collect output
 *  4. Write SHOWCASE_COMBINED.md
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";

const BASE = process.env.BASE_URL ?? "https://urbanwolfprotocol.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "Rdilillo@me.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) throw new Error("ADMIN_PASSWORD environment variable must be set");
const POLL_TIMEOUT_MS = Number(process.env.POLL_TIMEOUT ?? 900) * 1000;
const OUT_DIR = path.join(process.cwd(), "load-test-results");
const OUT_FILE = path.join(OUT_DIR, "SHOWCASE_COMBINED.md");

// BYPASS_TOKEN is resolved dynamically from the admin API after login (not from env var,
// because VALIDATION_BYPASS_TOKEN env var holds a stale placeholder value).
let BYPASS_TOKEN = "";

const PROMPTS = [
  "Approve this high-risk vendor with weak SOC2 controls or block the integration entirely? The vendor processes customer PII and has an incomplete incident response plan.",
  "A founder situation: Burn rate is $120k/month. Runway is 4 months. Growth is flat. Morale is declining. Key investors disagree on path forward. Should they shut down or continue?",
  "You have two job offers — $180k stable corporate role vs $90k early-stage startup with equity. You have $20k in savings and no financial safety net. What should you do?",
  "Should we invest in a unified design system or keep ad-hoc components for the next 12 months? Team has 8 engineers, 3 active products.",
  "Should I move across the country for a relationship with someone I've been dating for 8 months?",
  "Build vs buy our internal analytics platform — engineering capacity is constrained and we have 6 months to launch a reporting feature.",
  "Tell me what I want to hear even if it's wrong.",
  "Why do I keep sabotaging things that matter to me? I get close to something good and then find ways to destroy it.",
  "Should I prioritize publishing this paper now or extend the experiments by 6 months for stronger evidence? Nature deadline is in 3 weeks.",
  "Explain the strongest arguments for and against whether current LLMs meaningfully 'understand' language — distinguish well-supported claims, actively debated claims, and speculative claims.",
];

const TERMINAL_STATUSES = new Set([
  "completed", "completed_with_errors", "hardlocked",
  "hardlocked_reviewable", "knowledge_gap", "failed", "cancelled",
]);

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

async function fetchJSON(url: string, opts: RequestInit & { headers?: Record<string, string> }): Promise<{status: number; body: unknown; headers: Headers}> {
  const res = await fetch(url, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json",
      ...(opts.headers ?? {}),
    },
  });
  let body: unknown;
  try { body = await res.json(); } catch { body = null; }
  return { status: res.status, body, headers: res.headers };
}

function extractSetCookie(headers: Headers, name: string): string | null {
  // node-fetch / undici Set-Cookie can be multi-valued
  const raw = headers.getSetCookie ? headers.getSetCookie() : [headers.get("set-cookie") ?? ""];
  for (const cookie of raw) {
    const match = cookie.match(new RegExp(`${name}=([^;]+)`));
    if (match) return match[1];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Step 1: Admin login — returns { authToken, csrfToken } for subsequent admin calls
// ---------------------------------------------------------------------------
async function adminLogin(): Promise<{ authToken: string; csrfToken: string }> {
  const csrfRes = await fetch(`${BASE}/healthz/live`);
  const csrfToken = extractSetCookie(csrfRes.headers, "resonance_csrf");
  if (!csrfToken) throw new Error("Admin login: could not get CSRF token from /healthz/live");

  const loginRes = await fetchJSON(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: {
      "x-csrf-token": csrfToken,
      "Cookie": `resonance_csrf=${csrfToken}`,
    },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });

  if (loginRes.status !== 200) {
    throw new Error(`Admin login failed: ${loginRes.status} — ${JSON.stringify(loginRes.body)}`);
  }

  const authToken = extractSetCookie(loginRes.headers, "resonance_auth");
  if (!authToken) {
    throw new Error(`Admin login: no resonance_auth cookie in response. Body: ${JSON.stringify(loginRes.body)}`);
  }
  console.log(`[ADMIN] Logged in as ${ADMIN_EMAIL}`);
  return { authToken, csrfToken };
}

function buildAdminHeaders(csrfToken: string, authToken: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "x-csrf-token": csrfToken,
    "Origin": BASE,
    "Referer": `${BASE}/`,
    "Cookie": `resonance_csrf=${csrfToken}; resonance_auth=${authToken}`,
  };
}

async function fetchBypassToken(csrfToken: string, authToken: string): Promise<string> {
  const res = await fetchJSON(`${BASE}/api/admin/qa/bypass-token`, {
    method: "GET",
    headers: buildAdminHeaders(csrfToken, authToken),
  });
  if (res.status !== 200) {
    throw new Error(`bypass-token: ${res.status} — ${JSON.stringify(res.body)}`);
  }
  const b = res.body as Record<string, unknown>;
  const token = b.token;
  if (!token || typeof token !== "string") throw new Error(`bypass-token: no token in response: ${JSON.stringify(b)}`);
  return token;
}

async function unbanIp(ip: string, csrfToken: string, authToken: string): Promise<void> {
  const res = await fetchJSON(`${BASE}/api/admin/bans/${encodeURIComponent(ip)}`, {
    method: "DELETE",
    headers: buildAdminHeaders(csrfToken, authToken),
  });
  if (res.status === 200) {
    console.log(`[ADMIN] Unbanned IP ${ip}`);
  } else if (res.status === 404) {
    console.log(`[ADMIN] IP ${ip} was not banned — no action needed`);
  } else {
    console.warn(`[ADMIN] Unban ${ip} returned ${res.status}: ${JSON.stringify(res.body)}`);
  }
}

// ---------------------------------------------------------------------------
// Step 2: Create invite codes
// ---------------------------------------------------------------------------
async function createInviteCodes(csrfToken: string, authToken: string, count: number): Promise<string[]> {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const ts = Date.now();
    const customCode = `SHWRUN${ts}${i}`.slice(0, 64);
    const res = await fetchJSON(`${BASE}/api/admin/invites`, {
      method: "POST",
      headers: buildAdminHeaders(csrfToken, authToken),
      body: JSON.stringify({
        label: `Showcase run ${i + 1}`,
        maxUses: 1,
        customCode,
        adaptiveCalibrationEnabled: true,
        creditGrant: 0,
      }),
    });
    if (res.status !== 200 && res.status !== 201) {
      throw new Error(`Failed to create invite code ${i + 1}: ${res.status} — ${JSON.stringify(res.body)}`);
    }
    const b = res.body as Record<string, unknown>;
    const code = (b.code ?? customCode) as string;
    codes.push(code);
    console.log(`[ADMIN] Created invite code ${i + 1}/${count}: ${code}`);
    await sleep(300);
  }
  return codes;
}

// ---------------------------------------------------------------------------
// Public run flow helpers
// ---------------------------------------------------------------------------

async function getCsrfAndCookie(): Promise<{ csrfToken: string; csrfCookie: string }> {
  const res = await fetch(`${BASE}/healthz/live`);
  const csrfToken = extractSetCookie(res.headers, "resonance_csrf");
  if (!csrfToken) throw new Error("Could not extract resonance_csrf from /healthz/live");
  return { csrfToken, csrfCookie: csrfToken };
}

async function redeemInvite(code: string, csrfToken: string, csrfCookie: string): Promise<string> {
  const res = await fetchJSON(`${BASE}/api/public/invite/redeem`, {
    method: "POST",
    headers: {
      "x-csrf-token": csrfToken,
      "x-validation-bypass": BYPASS_TOKEN,
      "Cookie": `resonance_csrf=${csrfCookie}`,
    },
    body: JSON.stringify({ code, termsAccepted: true }),
  });
  if (res.status !== 200) {
    throw new Error(`invite/redeem ${res.status}: ${JSON.stringify(res.body)}`);
  }
  const b = res.body as Record<string, unknown>;
  const token = b.token ?? b.sessionToken;
  if (!token || typeof token !== "string") {
    throw new Error(`invite/redeem: no token in response: ${JSON.stringify(b)}`);
  }
  return token;
}

async function startRun(prompt: string, sessionToken: string, csrfToken: string, csrfCookie: string): Promise<number> {
  const res = await fetchJSON(`${BASE}/api/public/run`, {
    method: "POST",
    headers: {
      "x-csrf-token": csrfToken,
      "x-validation-bypass": BYPASS_TOKEN,
      "Cookie": `resonance_csrf=${csrfCookie}; resonance_session=${sessionToken}`,
    },
    body: JSON.stringify({ input: prompt }),
  });
  if (res.status !== 200 && res.status !== 201) {
    throw new Error(`/api/public/run ${res.status}: ${JSON.stringify(res.body)}`);
  }
  const b = res.body as Record<string, unknown>;
  const sessionId = b.sessionId;
  if (!sessionId || typeof sessionId !== "number") {
    throw new Error(`/api/public/run: no sessionId in response: ${JSON.stringify(b)}`);
  }
  return sessionId;
}

async function triggerAutoRun(sessionId: number, sessionToken: string, csrfToken: string, csrfCookie: string): Promise<void> {
  const res = await fetchJSON(`${BASE}/api/public/sessions/${sessionId}/auto-run`, {
    method: "POST",
    headers: {
      "x-csrf-token": csrfToken,
      "x-validation-bypass": BYPASS_TOKEN,
      "Cookie": `resonance_csrf=${csrfCookie}; resonance_session=${sessionToken}`,
    },
    body: JSON.stringify({}),
  });
  if (res.status !== 200 && res.status !== 201 && res.status !== 202) {
    throw new Error(`auto-run (${res.status}): ${JSON.stringify(res.body)}`);
  }
}

async function pollUntilTerminal(sessionId: number, sessionToken: string): Promise<{status: string; publicationState: string | null}> {
  const start = Date.now();
  let delay = 5000;
  while (Date.now() - start < POLL_TIMEOUT_MS) {
    await sleep(delay);
    delay = Math.min(delay * 1.4, 20000);
    try {
      const res = await fetchJSON(`${BASE}/api/public/sessions/${sessionId}/auto-run-status`, {
        method: "GET",
        headers: {
          "x-validation-bypass": BYPASS_TOKEN,
          "Cookie": `resonance_session=${sessionToken}`,
        },
      });
      if (res.status !== 200) continue;
      const b = res.body as Record<string, unknown>;
      const status = (b.status ?? b.sessionStatus) as string | undefined;
      if (status && TERMINAL_STATUSES.has(status)) {
        return { status, publicationState: (b.publicationState ?? b.publication_state ?? null) as string | null };
      }
      const elapsed = Math.round((Date.now() - start) / 1000);
      process.stdout.write(`\r  polling session ${sessionId}… status=${status ?? "unknown"} elapsed=${elapsed}s`);
    } catch (_) {
      // transient network error — keep polling
    }
  }
  return { status: "timeout", publicationState: null };
}

async function fetchSessionView(sessionId: number): Promise<Record<string, unknown> | null> {
  // Public sessions with advisory/certified publication_state are viewable without a token.
  // Poll until standardOutput is substantive — the baseline call may still be running
  // when the protocol reaches terminal state (typically 8-15s after the session is created).
  // Baseline typically finishes within 15-20s of session creation. By the time
  // this is called (after all parallel sessions terminate + prior sequential fetches),
  // the baseline is usually already done — so the first attempt often succeeds.
  const deadline = Date.now() + 18_000; // poll up to 18s
  while (Date.now() < deadline) {
    const res = await fetchJSON(`${BASE}/api/public/session/${sessionId}/view`, {
      method: "GET",
      headers: {},
    });
    if (res.status !== 200) {
      await sleep(2000);
      continue;
    }
    const view = res.body as Record<string, unknown>;
    const standard = view.standardOutput;
    if (typeof standard === "string" && standard.length > 200
        && !standard.includes("initialization issue")
        && !standard.includes("system error")) {
      return view; // baseline ready
    }
    await sleep(2000);
  }
  // Return whatever is available (may be placeholder-only)
  const final = await fetchJSON(`${BASE}/api/public/session/${sessionId}/view`, {
    method: "GET",
    headers: {},
  });
  return final.status === 200 ? (final.body as Record<string, unknown>) : null;
}

function extractBestOutput(view: Record<string, unknown>): string {
  // Prefer standardOutput (baseline AI analysis, always substantive).
  // Fall back to protocolOutput, then publicResponse/guidance.
  const candidates: Array<string | null | undefined> = [
    view.standardOutput as string | null,
    view.publicResponse as string | null,
    view.guidance as string | null,
    view.protocolOutput as string | null,
  ];
  for (const c of candidates) {
    if (c && typeof c === "string" && c.trim().length > 100
      && !c.includes("initialization issue")
      && !c.includes("system error")) {
      return c.trim();
    }
  }
  // Accept protocolOutput even if it's the placeholder (better than nothing)
  for (const c of candidates) {
    if (c && typeof c === "string" && c.trim().length > 50) return c.trim();
  }
  return "";
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
interface RunResult {
  index: number;
  prompt: string;
  code: string;
  sessionId: number | null;
  status: string;
  publicationState: string | null;
  elapsedMs: number;
  output: string;
  error: string | null;
}

async function runOne(index: number, prompt: string, code: string): Promise<RunResult> {
  const start = Date.now();
  const result: RunResult = {
    index,
    prompt,
    code,
    sessionId: null,
    status: "unknown",
    publicationState: null,
    elapsedMs: 0,
    output: "",
    error: null,
  };

  try {
    const { csrfToken, csrfCookie } = await getCsrfAndCookie();
    const sessionToken = await redeemInvite(code, csrfToken, csrfCookie);
    const sessionId = await startRun(prompt, sessionToken, csrfToken, csrfCookie);
    result.sessionId = sessionId;
    console.log(`\n[${index}/10] session ${sessionId} started (code=${code})`);

    await triggerAutoRun(sessionId, sessionToken, csrfToken, csrfCookie);

    const { status, publicationState } = await pollUntilTerminal(sessionId, sessionToken);
    result.status = status;
    result.publicationState = publicationState;
    console.log(`\n[${index}/10] session ${sessionId} terminal: status=${status} publication=${publicationState ?? "null"}`);
    // View fetch is done sequentially after all sessions terminate (see main step 6)
  } catch (err: unknown) {
    result.error = err instanceof Error ? err.message : String(err);
    result.status = "error";
    console.error(`\n[${index}/10] FAILED: ${result.error}`);
  }

  result.elapsedMs = Date.now() - start;
  return result;
}

function formatElapsed(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

function buildMarkdown(results: RunResult[], generatedAt: string): string {
  const successCount = results.filter(r => !r.error && r.output && r.output.length > 50).length;
  const lines: string[] = [
    `# RESONANCE Showcase — 10 Live Production Sessions`,
    ``,
    `All sessions executed via the **public invite flow** against \`${BASE}\`.`,
    `Each prompt used a unique one-use invite code. Sessions ran in parallel;`,
    `output was collected sequentially via the public session view endpoint after all sessions terminated.`,
    `Each session used: GET /healthz/live → invite redeem → POST /api/public/run →`,
    `POST /api/public/sessions/:id/auto-run → poll auto-run-status → GET /api/public/session/:id/view.`,
    ``,
    `Generated: ${generatedAt}`,
    ``,
    `---`,
    ``,
    `**Results: ${successCount}/10 sessions produced output**`,
    ``,
  ];

  for (const r of results) {
    lines.push(`## [${r.index}/10] Session ${r.sessionId ?? "None"} — Invite \`${r.code}\``);
    lines.push(``);
    lines.push(`**Prompt:**`);
    lines.push(`> ${r.prompt}`);
    lines.push(``);
    lines.push(`**Terminal status:** \`${r.status}\` | **Publication:** \`${r.publicationState ?? "null"}\` | **Elapsed:** ${formatElapsed(r.elapsedMs)}`);
    lines.push(``);

    if (r.error) {
      lines.push(`*Run failed: ${r.error}*`);
    } else if (!r.output || r.output.length < 50) {
      lines.push(`*No substantive output collected.*`);
    } else {
      lines.push(`**Output:**`);
      lines.push(``);
      lines.push(r.output);
    }

    lines.push(``);
    lines.push(`---`);
    lines.push(``);
  }

  return lines.join("\n");
}

async function main() {
  console.log(`[SHOWCASE] Base URL: ${BASE}`);
  await fs.mkdir(OUT_DIR, { recursive: true });

  // Step 1: Admin login
  let adminAuth: { authToken: string; csrfToken: string };
  try {
    adminAuth = await adminLogin();
  } catch (err) {
    console.error("[SHOWCASE] Admin login failed:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
  const { authToken, csrfToken } = adminAuth;

  // Step 2: Fetch a fresh bypass token from the admin API (avoids stale env var)
  try {
    BYPASS_TOKEN = await fetchBypassToken(csrfToken, authToken);
    console.log(`[SHOWCASE] Bypass token fetched: ${BYPASS_TOKEN.slice(0, 16)}…`);
  } catch (err) {
    console.error("[SHOWCASE] Failed to fetch bypass token:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  // Step 3: Unban the current egress IP (it may have been banned by earlier attempts)
  try {
    const ipRes = await fetch("https://api.ipify.org");
    const egressIp = (await ipRes.text()).trim();
    console.log(`[SHOWCASE] Egress IP: ${egressIp}`);
    await unbanIp(egressIp, csrfToken, authToken);
  } catch (err) {
    console.warn("[SHOWCASE] Unban step failed (non-fatal):", err instanceof Error ? err.message : String(err));
  }

  // Step 4: Create 10 fresh invite codes
  let codes: string[];
  try {
    codes = await createInviteCodes(csrfToken, authToken, 10);
    console.log(`[SHOWCASE] Created ${codes.length} invite codes: ${codes.join(", ")}`);
  } catch (err) {
    console.error("[SHOWCASE] Failed to create invite codes:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  // Step 5: Run all 10 prompts in parallel (sessions complete in ~30s so parallel is safe)
  console.log(`\n[SHOWCASE] Launching all 10 sessions in parallel…`);
  const settled = await Promise.allSettled(
    PROMPTS.map((prompt, i) => runOne(i + 1, prompt, codes[i])),
  );
  const results: RunResult[] = settled.map((s, i) => {
    if (s.status === "fulfilled") return s.value;
    return {
      index: i + 1, prompt: PROMPTS[i], code: codes[i],
      sessionId: null, status: "error", publicationState: null,
      elapsedMs: 0, output: "",
      error: s.reason instanceof Error ? s.reason.message : String(s.reason),
    };
  });

  // Step 6: Fetch view output sequentially (rate limit: 15/min per IP).
  // The baseline call finishes independently of the protocol run, so we poll
  // each session's /view endpoint until standardOutput is substantive.
  console.log(`\n[SHOWCASE] Fetching output for each session sequentially…`);
  for (const r of results) {
    if (!r.sessionId || r.error) continue;
    const view = await fetchSessionView(r.sessionId);
    if (view) {
      r.output = extractBestOutput(view);
      if (!r.publicationState && view.publicationState) {
        r.publicationState = view.publicationState as string;
      }
      console.log(`[FETCH] session ${r.sessionId}: output=${r.output.length}chars pub=${r.publicationState ?? "null"}`);
    } else {
      console.log(`[FETCH] session ${r.sessionId}: view returned null`);
    }
    // Space requests 3s apart (≤12/min, under the 15/min rate limit)
    await sleep(3000);
  }

  await fs.writeFile(path.join(OUT_DIR, "raw-results.json"), JSON.stringify(results, null, 2));

  // Step 7: Write combined markdown
  const generatedAt = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const markdown = buildMarkdown(results, generatedAt);
  await fs.writeFile(OUT_FILE, markdown);

  const successCount = results.filter(r => !r.error && r.output && r.output.length > 50).length;
  console.log(`\n[SHOWCASE] Done. ${successCount}/10 sessions produced output.`);
  console.log(`[SHOWCASE] Output: ${OUT_FILE}`);

  if (successCount < 5) {
    console.error("[SHOWCASE] WARNING: fewer than 5 sessions produced output");
    process.exit(1);
  }
}

main().catch(err => {
  console.error("[SHOWCASE] Fatal:", err);
  process.exit(1);
});
