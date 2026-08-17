#!/usr/bin/env npx tsx
/**
 * End-to-end smoke test for a single RESONANCE session.
 *
 * Flow:
 *   1. POST /api/auth/login  (admin credentials required — admin bypasses session-token gate)
 *   2. POST /api/public/run  (creates a session, returns { sessionId })
 *   3. Poll GET  /api/public/session/:id/view  until terminal state
 *   4. Assert publicationState ∈ { certified, advisory } and protocolOutput is non-empty
 *      and is not a canned error envelope.
 *
 * Exit 0 = PASS, Exit 1 = FAIL.
 *
 * Required env vars:
 *   SMOKE_ADMIN_EMAIL    — email of an admin account
 *   SMOKE_ADMIN_PASSWORD — password for that account
 *
 * Optional:
 *   BASE_URL             — defaults to http://localhost:5000
 *   SMOKE_TIMEOUT_MS     — poll deadline in ms, default 600 000 (10 min)
 *   SMOKE_PROMPT         — override the test prompt (default: simple factual question)
 */

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:5000").replace(/\/$/, "");
const EMAIL = process.env.SMOKE_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.SMOKE_ADMIN_PASSWORD ?? "";
const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS ?? 600_000);
const POLL_INTERVAL_MS = 15_000;
const PROMPT =
  process.env.SMOKE_PROMPT ??
  "What is the capital city of France? Give a single factual sentence.";

const TERMINAL_STATUSES = new Set([
  "completed",
  "completed_with_errors",
  "failed",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
]);

const CANNED_LEAD_PHRASES = [
  "the system encountered an initialization issue",
  "i can't release a reliable answer",
  "i cannot release a reliable answer",
];

function isCannedEnvelope(text: string): boolean {
  const t = text.trim().toLowerCase();
  return CANNED_LEAD_PHRASES.some((lead) => t.startsWith(lead));
}

function fail(msg: string, extra?: unknown): never {
  console.error(`[SMOKE][FAIL] ${msg}`);
  if (extra !== undefined) console.error(JSON.stringify(extra, null, 2));
  process.exit(1);
}

interface JsonResponse {
  ok: boolean;
  status: number;
  headers: Headers;
  body: unknown;
}

async function fetchJson(url: string, init?: RequestInit): Promise<JsonResponse> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  let body: unknown = null;
  try {
    const text = await res.text();
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { ok: res.ok, status: res.status, headers: res.headers, body };
}

async function main(): Promise<void> {
  if (!EMAIL || !PASSWORD) {
    fail("SMOKE_ADMIN_EMAIL and SMOKE_ADMIN_PASSWORD must be set");
  }

  console.log(`[SMOKE] Target: ${BASE_URL}`);
  console.log(`[SMOKE] Prompt: "${PROMPT.slice(0, 80)}..."`);

  // ── 1. Authenticate ──────────────────────────────────────────────────────────
  const loginRes = await fetchJson(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });

  if (!loginRes.ok) {
    fail(`Login failed — HTTP ${loginRes.status}`, loginRes.body);
  }

  const loginBody = loginRes.body as Record<string, unknown>;
  if (loginBody?.requires2FA) {
    fail("Admin account has 2FA enabled — smoke test requires a non-2FA admin account");
  }

  // Capture the auth cookie from the Set-Cookie response header.
  // Node fetch returns multiple cookies as a comma-joined string in one header entry.
  const rawSetCookie = loginRes.headers.get("set-cookie") ?? "";
  if (!rawSetCookie) {
    fail("Login succeeded but no Set-Cookie header was returned — cannot authenticate subsequent requests");
  }
  // Parse out only the name=value portion of each cookie (strip path, expires, etc.).
  const cookies = rawSetCookie
    .split(/,(?=[^ ])/g)
    .map((c) => c.split(";")[0].trim())
    .filter(Boolean)
    .join("; ");

  console.log("[SMOKE] Authenticated — cookies captured");

  // ── 2. Create session via /api/public/run ────────────────────────────────────
  const runRes = await fetchJson(`${BASE_URL}/api/public/run`, {
    method: "POST",
    headers: { Cookie: cookies },
    body: JSON.stringify({
      input: PROMPT,
      provider: "openai",
    }),
  });

  if (!runRes.ok) {
    fail(`Session creation failed — HTTP ${runRes.status}`, runRes.body);
  }

  const runBody = runRes.body as Record<string, unknown>;

  // /api/public/run can return { bypass, result } for trivially simple arithmetic.
  if (runBody?.bypass === true) {
    console.log(`[SMOKE][PASS] Bypass response (arithmetic fast-path): "${runBody.result}"`);
    process.exit(0);
  }

  const sessionId = runBody?.sessionId as number | undefined;
  if (!sessionId) {
    fail("No sessionId returned from /api/public/run", runBody);
  }
  console.log(`[SMOKE] Session created: #${sessionId}`);

  // ── 3. Poll /api/public/session/:id/view until terminal ─────────────────────
  const deadline = Date.now() + TIMEOUT_MS;
  const startAt = Date.now();
  let lastStatus: string | null = null;
  let terminalBody: Record<string, unknown> | null = null;
  let withheldEarly = false;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));

    const elapsed = Math.round((Date.now() - startAt) / 1000);
    const viewRes = await fetchJson(`${BASE_URL}/api/public/session/${sessionId}/view`, {
      headers: { Cookie: cookies },
    });

    if (viewRes.status === 403) {
      // 403 "Session is still in progress" → keep polling.
      // 403 with publicationState "withheld" → session was withheld — stop immediately.
      const b403 = viewRes.body as Record<string, unknown> | null;
      if (b403?.publicationState === "withheld") {
        withheldEarly = true;
        terminalBody = b403;
        break;
      }
      console.log(`[SMOKE] Session #${sessionId} still in progress (${elapsed}s elapsed)`);
      continue;
    }

    if (!viewRes.ok) {
      console.warn(`[SMOKE] Poll returned HTTP ${viewRes.status} — retrying`);
      continue;
    }

    // 200 response — check status field.
    const b = viewRes.body as Record<string, unknown>;
    const rawStatus = b.status as string | undefined;
    lastStatus = rawStatus ?? null;
    console.log(`[SMOKE] Session #${sessionId} status=${rawStatus} (${elapsed}s elapsed)`);

    if (rawStatus && TERMINAL_STATUSES.has(rawStatus)) {
      terminalBody = b;
      break;
    }
  }

  if (!terminalBody) {
    fail(`Session #${sessionId} did not reach a terminal state within ${TIMEOUT_MS / 1000}s`);
  }

  // ── 4. Assert: not withheld ──────────────────────────────────────────────────
  if (withheldEarly) {
    fail(
      `Session #${sessionId} was withheld before completion`,
      { publicationState: (terminalBody as Record<string, unknown>)?.publicationState, withholdReason: (terminalBody as Record<string, unknown>)?.withholdReason },
    );
  }

  // ── 5. Assert: publication state is certified or advisory ────────────────────
  // The 200 view response exposes publication state via reportState.releaseStatus:
  //   "released"      → certified
  //   "advisory_only" → advisory
  //   "withheld"      → withheld
  const reportState = terminalBody!.reportState as Record<string, unknown> | undefined;
  const releaseStatus = reportState?.releaseStatus as string | undefined;
  const certStatus = reportState?.certificationStatus as string | undefined;

  const isPublished = releaseStatus === "released" || releaseStatus === "advisory_only";
  if (!isPublished) {
    fail(
      `Session #${sessionId} has unexpected publication outcome — releaseStatus="${releaseStatus}" certificationStatus="${certStatus}"`,
      {
        status: lastStatus,
        releaseStatus,
        certificationStatus: certStatus,
        failureReason: terminalBody!.failureReason,
        outputStatus: terminalBody!.outputStatus,
      },
    );
  }

  // ── 6. Assert: protocolOutput is non-empty ───────────────────────────────────
  const protocolOutput = (terminalBody!.protocolOutput as string | undefined | null) ?? "";
  const answerText = protocolOutput.trim();
  if (answerText.length < 50) {
    fail(
      `protocolOutput is empty or too short (${answerText.length} chars)`,
      { releaseStatus, answerPreview: answerText.slice(0, 200) },
    );
  }

  // ── 7. Assert: answer is not a canned error envelope ────────────────────────
  if (isCannedEnvelope(answerText)) {
    fail(
      `protocolOutput is a canned error envelope`,
      { releaseStatus, answerPreview: answerText.slice(0, 300) },
    );
  }

  const label = releaseStatus === "released" ? "certified" : "advisory";
  console.log(`[SMOKE][PASS] Session #${sessionId} → ${label} (${lastStatus})`);
  console.log(`[SMOKE] Answer preview: "${answerText.slice(0, 200)}"`);
  process.exit(0);
}

main().catch((err: unknown) => {
  console.error("[SMOKE][FATAL]", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
