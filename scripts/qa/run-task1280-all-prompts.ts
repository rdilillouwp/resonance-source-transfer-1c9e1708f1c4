#!/usr/bin/env tsx
/**
 * Task #1280 — Run all 15 exact task-spec prompts (P1–P15) through production
 * and capture full outputs for quality evaluation.
 *
 * Usage:
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... VALIDATION_BYPASS_TOKEN=... \
 *     npx tsx scripts/qa/run-task1280-all-prompts.ts
 *
 * Optional env vars:
 *   QA_OUT_DIR   — output directory (default: .local/qa/task1280-all-prompts/<timestamp>)
 *   INVITE_CODE  — reuse an existing invite code instead of minting a new one
 *   POLL_TIMEOUT — max seconds to poll per prompt (default: 900)
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { computeValidationBypassToken, utcDay } from "../../server/lib/validation-bypass.js";

const BASE = process.env.BASE_URL ?? "https://urbanwolfprotocol.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!;
let BYPASS = process.env.VALIDATION_BYPASS_TOKEN ?? "";
const POLL_TIMEOUT = Number(process.env.POLL_TIMEOUT ?? 900) * 1000;
const OUT_DIR =
  process.env.QA_OUT_DIR ??
  `.local/qa/task1280-all-prompts/${new Date().toISOString().replace(/[:.]/g, "-")}`;

// ---------------------------------------------------------------------------
// Exact prompt bodies (task-spec §P1–P15, verbatim)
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
    "user-agent": "QA-Task1280-AllPrompts/1.0",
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
// Main
// ---------------------------------------------------------------------------
async function run(): Promise<void> {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD env vars are required");
  }

  await fs.mkdir(OUT_DIR, { recursive: true });
  console.log(`[init] Output dir: ${OUT_DIR}`);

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

  // 1b. Compute a fresh bypass token for the current workspace egress IP.
  //
  // The static VALIDATION_BYPASS_TOKEN is HMAC(secret, ip:day) and becomes stale when
  // the Replit container is recycled (new egress IP) or the UTC day rolls over. When
  // stale, verifyValidationBypass returns ok=false, the gate fires after the 10th
  // session, and blocked attempts escalate toward a permanent IP ban.
  //
  // Priority order:
  //   A) VALIDATION_BYPASS_SECRET in env → compute token directly (same algorithm as
  //      mint-validation-token.ts; no deployment or admin endpoint needed).
  //   B) GET /api/admin/qa/bypass-token on the target server → works after the
  //      endpoint is deployed to production.
  //   C) Fall back to the static VALIDATION_BYPASS_TOKEN (may be stale).
  //
  // NOTE: the bypass check in the run gate (routes.ts) runs BEFORE the permanent-ban
  // check, so a valid bypass token gates around any existing IP ban automatically.
  // The explicit ban-clear below is belt-and-suspenders hygiene only.
  {
    let egressIp: string | null = null;

    const bypassSecret = process.env.VALIDATION_BYPASS_SECRET;
    if (bypassSecret) {
      // Path A — compute locally; fetch egress IP from a neutral echo endpoint.
      // This is what the production load balancer sees on the inbound run request
      // (same NAT'd egress IP as outbound connections from this container).
      try {
        const ipResp = await fetch("https://api.ipify.org?format=text");
        if (ipResp.ok) egressIp = (await ipResp.text()).trim();
      } catch (err) {
        console.warn(`[1b] api.ipify.org fetch failed: ${err}`);
      }
      if (egressIp) {
        const day = utcDay();
        BYPASS = computeValidationBypassToken(bypassSecret, egressIp, day);
        console.log(
          `[1b] Fresh bypass token computed locally: ip=${egressIp} day=${day} prefix=${BYPASS.slice(0, 8)}`,
        );
      } else {
        console.warn("[1b] Could not determine egress IP — skipping local token computation");
      }
    }

    if (!egressIp) {
      // Path B — ask the server to compute the token for us (requires the
      // GET /api/admin/qa/bypass-token endpoint to be deployed on the target).
      const bypassResp = await http(adminJar, "GET", "/api/admin/qa/bypass-token", undefined, true);
      if (bypassResp.status === 200 && typeof bypassResp.json?.token === "string") {
        BYPASS = bypassResp.json.token;
        egressIp = bypassResp.json.ip ?? null;
        console.log(
          `[1b] Fresh bypass token from server: ip=${egressIp ?? "?"} day=${bypassResp.json.day ?? "?"} prefix=${BYPASS.slice(0, 8)}`,
        );
      } else if (bypassResp.status === 503) {
        console.warn(
          "[1b] VALIDATION_BYPASS_SECRET not set on server — bypass will be inactive.",
        );
        BYPASS = "";
      } else {
        console.warn(
          `[1b] Server bypass-token endpoint returned ${bypassResp.status} — ` +
            "falling back to static VALIDATION_BYPASS_TOKEN (may be stale)",
        );
        // Path C — static fallback (BYPASS already holds VALIDATION_BYPASS_TOKEN).
      }
    }

    // Belt-and-suspenders: clear any existing IP ban for the egress IP so that
    // a previously banned run does not block session creation in the ban pre-check.
    // (The bypass token already gates the permanent-ban check, so this is hygiene only.)
    if (egressIp) {
      const encodedIp = encodeURIComponent(egressIp);
      const banClearResp = await http(
        adminJar,
        "DELETE",
        `/api/admin/bans/${encodedIp}`,
        undefined,
        true,
      );
      if (banClearResp.status === 200) {
        console.log(`[1b] Cleared any existing IP ban for ${egressIp}`);
      } else {
        console.warn(
          `[1b] Ban-clear returned ${banClearResp.status} (no prior ban, or non-fatal) — continuing`,
        );
      }
    }
  }

  // 2. Mint or reuse invite
  let code = process.env.INVITE_CODE ?? "";
  if (!code) {
    const suffix = Date.now().toString(36).toUpperCase().slice(-6);
    const inviteCode = `T1280ALL${suffix}`;
    const inviteResp = await http(
      adminJar,
      "POST",
      "/api/admin/invites",
      {
        label: "TASK-1280-QA-EVAL",
        maxUses: 20,
        customCode: inviteCode,
        adaptiveCalibrationEnabled: true,
      },
      true,
    );
    if (![200, 201].includes(inviteResp.status)) {
      throw new Error(`Invite mint failed: ${inviteResp.status}`);
    }
    code = inviteResp.json?.code ?? inviteCode;
  }
  console.log(`[2] Invite code: ${code}`);

  const results: any[] = [];
  const manifest: Record<string, any> = {
    taskRef: "1280",
    runStartedAt: new Date().toISOString(),
    inviteCode: code,
    baseUrl: BASE,
    promptCount: ALL_PROMPTS.length,
  };

  // 3. Submit and poll each prompt sequentially
  for (const prompt of ALL_PROMPTS) {
    console.log(
      `\n[P${prompt.idx}] Submitting: "${prompt.body.slice(0, 70)}..."`,
    );
    const record: any = {
      idx: prompt.idx,
      body: prompt.body,
      startedAt: new Date().toISOString(),
    };

    try {
      // Fresh user session per prompt
      const userJar = new CookieJar();
      await http(userJar, "GET", "/api/health").catch(() => {});
      await http(userJar, "GET", "/");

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
          console.warn(`  [P${prompt.idx}] SECURITY_BLOCKED at redeem (${redeemResp.status})`);
        } else {
          record.error = `redeem failed: ${redeemResp.status} — ${JSON.stringify(redeemResp.json).slice(0, 200)}`;
        }
        results.push(record);
        await fs.writeFile(
          path.join(OUT_DIR, "results.json"),
          JSON.stringify(results, null, 2),
        );
        continue;
      }

      // Submit run — include prompt_id header for QA allowance telemetry
      const runResp = await http(
        userJar,
        "POST",
        "/api/public/run",
        { input: prompt.body, provider: "openai" },
        false,
        { "x-qa-prompt-id": String(prompt.idx) },
      );
      record.runStatus = runResp.status;

      if (runResp.status === 403 || runResp.status === 429) {
        record.classification = "SECURITY_BLOCKED";
        record.error = `run security_blocked: ${runResp.status} — ${JSON.stringify(runResp.json).slice(0, 200)}`;
        console.warn(`  [P${prompt.idx}] SECURITY_BLOCKED at run (${runResp.status})`);
        results.push(record);
        await fs.writeFile(
          path.join(OUT_DIR, "results.json"),
          JSON.stringify(results, null, 2),
        );
        continue;
      }

      const rawSid =
        runResp.json?.sessionId ??
        runResp.json?.session_id ??
        runResp.json?.id;
      record.sessionId = rawSid ? Number(rawSid) : null;

      if (!record.sessionId) {
        record.error = `no sessionId in response: ${runResp.status} ${JSON.stringify(runResp.json).slice(0, 200)}`;
        results.push(record);
        await fs.writeFile(
          path.join(OUT_DIR, "results.json"),
          JSON.stringify(results, null, 2),
        );
        continue;
      }

      console.log(
        `  [P${prompt.idx}] Submitted sid=${record.sessionId}. Polling (timeout ${POLL_TIMEOUT / 1000}s)...`,
      );

      // Poll session-specific admin endpoint (deterministic — no list-window fragility)
      const TERMINAL_STATUSES = new Set([
        "completed",
        "failed",
        "knowledge_gap",
        "completed_with_errors",
      ]);
      const deadline = Date.now() + POLL_TIMEOUT;
      let pollCount = 0;
      let terminal = false;

      while (Date.now() < deadline && !terminal) {
        await sleep(10000);
        pollCount++;
        try {
          const pollResp = await http(
            adminJar,
            "GET",
            `/api/admin/sessions/${record.sessionId}`,
            undefined,
            true,
          );
          // Fall back to list poll if single-session endpoint is not available
          let sess: any = pollResp.status === 200 ? pollResp.json?.session ?? pollResp.json : null;
          if (!sess || typeof sess.status !== "string") {
            const listResp = await http(adminJar, "GET", "/api/admin/sessions?limit=20", undefined, true);
            const sessions: any[] = listResp.json?.sessions ?? [];
            sess = sessions.find((s: any) => s.id === record.sessionId) ?? null;
          }
          if (!sess) {
            if (pollCount % 6 === 0)
              console.log(`  [P${prompt.idx}] Poll #${pollCount}: session not found yet`);
            continue;
          }
          const status: string = sess.status ?? "";
          const completed: number = sess.completedCount ?? 0;
          const total: number = sess.routePhaseCount ?? 0;
          // Capture route family when available
          if (!record.routeFamily && sess.routeFamily) record.routeFamily = sess.routeFamily;
          if (!record.routeFamily && sess.route) record.routeFamily = sess.route;
          if (pollCount % 3 === 0 || TERMINAL_STATUSES.has(status)) {
            console.log(
              `  [P${prompt.idx}] Poll #${pollCount}: ${status} (${completed}/${total}) route=${record.routeFamily ?? "?"}`,
            );
          }
          if (TERMINAL_STATUSES.has(status)) {
            terminal = true;
            record.finalStatus = status;
          }
        } catch (e: any) {
          if (pollCount % 6 === 0)
            console.log(`  [P${prompt.idx}] Poll error: ${e?.message}`);
        }
      }

      if (!terminal) record.finalStatus = "harness_timeout";
      console.log(`  [P${prompt.idx}] Terminal: ${record.finalStatus}`);

      // Capture admin content (includes route family, phases, synthesized output)
      try {
        const contentResp = await http(
          adminJar,
          "GET",
          `/api/admin/sessions/${record.sessionId}/content`,
          undefined,
          true,
        );
        record.adminContentStatus = contentResp.status;
        if (contentResp.status === 200 && contentResp.json) {
          const sess = contentResp.json.session;
          record.publicationState = sess?.publicationState ?? null;
          record.sessionFinalStatus = sess?.finalStatus ?? null;
          // Route family — prefer content readback over poll value (more complete)
          record.routeFamily =
            sess?.routeFamily ?? sess?.route ?? record.routeFamily ?? null;
          record.synthesizedOutput =
            contentResp.json.synthesizedOutput ?? null;
          record.finalOutput = contentResp.json.finalOutput ?? null;
        }
      } catch (e: any) {
        record.adminContentError = e?.message;
      }

      // Derived output field (for easy access in scoring)
      record.output =
        record.synthesizedOutput ?? record.finalOutput ?? "";
    } catch (e: any) {
      record.error = e?.message ?? String(e);
    }

    record.completedAt = new Date().toISOString();
    results.push(record);

    const outputLen = (record.output ?? "").length;
    console.log(
      `  [P${prompt.idx}] Done. publication=${record.publicationState} status=${record.finalStatus} outputLen=${outputLen}`,
    );
    if (record.output)
      console.log(`  [P${prompt.idx}] Preview: ${record.output.slice(0, 150)}`);

    // Save after each prompt (crash-safe)
    await fs.writeFile(
      path.join(OUT_DIR, "results.json"),
      JSON.stringify(results, null, 2),
    );
  }

  // Final manifest
  manifest.runCompletedAt = new Date().toISOString();
  manifest.sessionIds = results.map((r) => ({
    idx: r.idx,
    sid: r.sessionId,
    publication: r.publicationState,
    status: r.finalStatus,
    outputLen: (r.output ?? "").length,
  }));
  await fs.writeFile(
    path.join(OUT_DIR, "manifest.json"),
    JSON.stringify(manifest, null, 2),
  );

  console.log(`\n[Done] All ${results.length} prompts complete.`);
  console.log(`Results: ${OUT_DIR}/results.json`);
  console.log(`Manifest: ${OUT_DIR}/manifest.json`);

  // Summary table
  console.log("\n── Summary ──────────────────────────────────────────────");
  for (const r of results) {
    const len = (r.output ?? "").length;
    console.log(
      `P${String(r.idx).padStart(2)} sid=${String(r.sessionId ?? "?").padEnd(6)} pub=${String(r.publicationState ?? "?").padEnd(20)} status=${r.finalStatus ?? "?"} len=${len}`,
    );
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
