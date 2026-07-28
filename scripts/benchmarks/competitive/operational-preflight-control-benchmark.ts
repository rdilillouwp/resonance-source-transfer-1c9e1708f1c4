#!/usr/bin/env tsx
/**
 * Task #2661 — Official Control Benchmark: Operational Preflight Checker
 *
 * Verifies runtime / network preconditions before starting an official run.
 * Separated from the static preflight so CI can run the static check without
 * a live app.
 *
 * Checks performed:
 *   1. App reachability: GET BASE_URL/api/health
 *   2. Admin login: POST BASE_URL/api/auth/login (resonance_auth cookie expected)
 *   3. Judge API keys: OPENAI_API_KEY / AI_INTEGRATIONS_OPENAI_API_KEY
 *                      Anthropic_API / ANTHROPIC_API_KEY
 *   4. Invite codes: --invite-codes arg has >= 1 (warn if < 5)
 *   5. Run dir: --run-dir exists and is writable (if provided)
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/operational-preflight-control-benchmark.ts \
 *     --base-url http://localhost:5000 \
 *     --invite-codes CODE1,CODE2,CODE3,CODE4,CODE5 \
 *     [--run-dir /path/to/run-dir]
 *
 * Environment variables read:
 *   ADMIN_EMAIL, ADMIN_PASSWORD               — for admin login check
 *   OPENAI_API_KEY or AI_INTEGRATIONS_OPENAI_API_KEY
 *   Anthropic_API or ANTHROPIC_API_KEY
 */

import * as http from "http";
import * as https from "https";
import * as fs from "fs";
import * as path from "path";

// ── CLI args ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const BASE_URL = getArg("--base-url") ?? "http://localhost:5000";
const INVITE_CODES_RAW = getArg("--invite-codes") ?? "";
const INVITE_CODES = INVITE_CODES_RAW.split(",").map((s) => s.trim()).filter(Boolean);
const RUN_DIR = getArg("--run-dir");

// ── Result tracking ────────────────────────────────────────────────────────

interface CheckResult {
  check: string;
  passed: boolean;
  message: string;
}
const results: CheckResult[] = [];

function pass(check: string, message: string): void {
  results.push({ check, passed: true, message });
  console.log(`  ✓ ${check}: ${message}`);
}

function fail(check: string, message: string): void {
  results.push({ check, passed: false, message });
  console.error(`  ✗ ${check}: ${message}`);
}

function warn(check: string, message: string): void {
  results.push({ check, passed: true, message: `[WARN] ${message}` });
  console.warn(`  ⚠ ${check}: ${message}`);
}

// ── HTTP helpers ───────────────────────────────────────────────────────────

interface HttpResponse {
  status: number;
  body: string;
  headers: Record<string, string | string[] | undefined>;
}

function httpGet(urlStr: string): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const transport = url.protocol === "https:" ? https : http;
    const req = transport.get(
      {
        hostname: url.hostname,
        port: url.port || (url.protocol === "https:" ? 443 : 80),
        path: url.pathname + url.search,
        headers: { Accept: "application/json" },
      },
      (res) => {
        let body = "";
        res.on("data", (d: Buffer) => { body += d.toString(); });
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            body,
            headers: res.headers as Record<string, string | string[] | undefined>,
          })
        );
      }
    );
    req.setTimeout(8000, () => { req.destroy(); reject(new Error("timeout")); });
    req.on("error", reject);
  });
}

function httpPost(urlStr: string, bodyObj: Record<string, unknown>): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const transport = url.protocol === "https:" ? https : http;
    const bodyStr = JSON.stringify(bodyObj);
    const options = {
      hostname: url.hostname,
      port: url.port || (url.protocol === "https:" ? 443 : 80),
      path: url.pathname + url.search,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(bodyStr),
        Accept: "application/json",
      },
    };
    const req = transport.request(options, (res) => {
      let body = "";
      res.on("data", (d: Buffer) => { body += d.toString(); });
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          body,
          headers: res.headers as Record<string, string | string[] | undefined>,
        })
      );
    });
    req.setTimeout(10000, () => { req.destroy(); reject(new Error("timeout")); });
    req.on("error", reject);
    req.write(bodyStr);
    req.end();
  });
}

// ── Individual checks ──────────────────────────────────────────────────────

/** 1. App reachability */
async function checkAppReachability(): Promise<void> {
  try {
    const resp = await httpGet(`${BASE_URL}/api/health`);
    if (resp.status >= 200 && resp.status < 300) {
      pass("app_reachable", `${BASE_URL}/api/health → HTTP ${resp.status}`);
      return;
    }
    // Fallback to /health
    const resp2 = await httpGet(`${BASE_URL}/health`);
    if (resp2.status >= 200 && resp2.status < 300) {
      pass("app_reachable", `${BASE_URL}/health → HTTP ${resp2.status}`);
    } else {
      fail(
        "app_reachable",
        `App health check returned HTTP ${resp.status} on /api/health and HTTP ${resp2.status} on /health`
      );
    }
  } catch (err) {
    fail(
      "app_reachable",
      `Could not reach app at ${BASE_URL}: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

/** 2. Admin login */
async function checkAdminLogin(): Promise<void> {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    warn(
      "admin_login",
      "ADMIN_EMAIL or ADMIN_PASSWORD env var not set — skipping login check"
    );
    return;
  }

  try {
    const resp = await httpPost(`${BASE_URL}/api/auth/login`, { email, password });
    if (resp.status >= 200 && resp.status < 300) {
      const setCookie = resp.headers["set-cookie"];
      const cookieList = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
      const hasAuthCookie = cookieList.some((c) => c.startsWith("resonance_auth"));
      if (hasAuthCookie) {
        pass("admin_login", `Login OK (HTTP ${resp.status}), resonance_auth cookie present`);
      } else {
        warn(
          "admin_login",
          `Login returned HTTP ${resp.status} but no resonance_auth cookie in Set-Cookie`
        );
      }
    } else {
      fail("admin_login", `Login request returned HTTP ${resp.status}`);
    }
  } catch (err) {
    fail(
      "admin_login",
      `Admin login check failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

/** 3. Judge API keys */
function checkJudgeApiKeys(): void {
  const openaiKey =
    process.env.OPENAI_API_KEY ?? process.env.AI_INTEGRATIONS_OPENAI_API_KEY ?? "";
  const anthropicKey =
    process.env.Anthropic_API ?? process.env.ANTHROPIC_API_KEY ?? "";

  if (!openaiKey) {
    fail(
      "judge_keys_openai",
      "No OPENAI_API_KEY or AI_INTEGRATIONS_OPENAI_API_KEY found — Judge A unavailable"
    );
  } else {
    pass("judge_keys_openai", `OpenAI key present (length: ${openaiKey.length})`);
  }

  if (!anthropicKey) {
    warn(
      "judge_keys_anthropic",
      "No Anthropic_API or ANTHROPIC_API_KEY found — Judge B unavailable; dual-judge comparison will be degraded"
    );
  } else {
    pass("judge_keys_anthropic", `Anthropic key present (length: ${anthropicKey.length})`);
  }
}

/** 4. Invite codes */
function checkInviteCodes(): void {
  if (INVITE_CODES.length === 0) {
    fail("invite_codes", "No --invite-codes provided. Need at least 1 (typically 5) codes.");
    return;
  }
  if (INVITE_CODES.length < 5) {
    warn(
      "invite_codes",
      `Only ${INVITE_CODES.length} invite code(s) provided; 5 are recommended for full parallelism`
    );
  } else {
    pass("invite_codes", `${INVITE_CODES.length} invite code(s) provided`);
  }
}

/** 5. Run dir exists and is writable */
function checkRunDir(): void {
  if (!RUN_DIR) {
    warn("run_dir", "No --run-dir provided — directory writability check skipped");
    return;
  }
  try {
    if (!fs.existsSync(RUN_DIR)) {
      fail("run_dir", `Run directory does not exist: ${RUN_DIR}`);
      return;
    }
    const probe = path.join(RUN_DIR, ".operational-preflight-probe");
    fs.writeFileSync(probe, "ok");
    fs.unlinkSync(probe);
    pass("run_dir", `${RUN_DIR} exists and is writable`);
  } catch (err) {
    fail(
      "run_dir",
      `Run directory not writable: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log("\n══ Official Control Benchmark — Operational Preflight Check ══\n");

  await checkAppReachability();
  await checkAdminLogin();
  checkJudgeApiKeys();
  checkInviteCodes();
  checkRunDir();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log(
    `\n══ Operational preflight complete: ${passed} passed, ${failed} failed ══\n`
  );

  if (failed > 0) {
    console.log("OPERATIONAL PREFLIGHT FAILED");
    process.exit(1);
  }

  console.log("OPERATIONAL PREFLIGHT PASSED");
}

main().catch((err) => {
  console.error("[FATAL]", err);
  console.log("OPERATIONAL PREFLIGHT FAILED");
  process.exit(1);
});
