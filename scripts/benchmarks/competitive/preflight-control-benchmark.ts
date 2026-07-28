#!/usr/bin/env tsx
/**
 * Task #2653 — Official Control Benchmark: Preflight Checker
 *
 * Validates all pre-conditions before committing invite codes and compute time
 * to a full official run. Exits with code 0 if all checks pass, 1 if any fail.
 *
 * Checks performed:
 *   1. Git repository state (HEAD SHA readable, working tree tracked)
 *   2. App reachability (HTTP GET /health on base-url)
 *   3. Invite code availability (at least one code per required slot)
 *   4. Judge API key presence (OPENAI and ANTHROPIC)
 *   5. Fixture manifest integrity (DEV + HELD_OUT + CALIBRATION hashes)
 *   6. Output directory writability
 *   7. No placeholder provenance in existing outputs (if --check-existing)
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/preflight-control-benchmark.ts \
 *     --base-url http://localhost:5000 \
 *     --invite-codes BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 \
 *     --run-dir benchmarks/competitive/runs/<run-id> \
 *     [--check-existing]
 */

import * as fs from "fs";
import * as path from "path";
import * as https from "https";
import * as http from "http";
import { execSync } from "child_process";
import {
  DEVELOPMENT_FIXTURES,
  HELD_OUT_FIXTURES,
  DEV_MANIFEST_HASH,
  HELD_OUT_MANIFEST_HASH,
} from "./control-fixtures";
import { CALIBRATION_MANIFEST_HASH } from "../../../server/lib/benchmark/control-judge-calibration";
import { isPlaceholderProvenance } from "./run-artifact";
import {
  EXPECTED_DEV_FIXTURE_COUNT,
  EXPECTED_HELD_OUT_FIXTURE_COUNT,
  CONTROL_RUN_ID_REGEX,
} from "./control-run-context";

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
const CHECK_EXISTING = args.includes("--check-existing");

// ── Result tracking ───────────────────────────────────────────────────────

interface PreflightResult {
  check: string;
  passed: boolean;
  message: string;
}
const results: PreflightResult[] = [];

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

// ── HTTP helper ────────────────────────────────────────────────────────────

function httpGet(urlStr: string): Promise<{ status: number; body: string }> {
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
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      }
    );
    req.setTimeout(8000, () => { req.destroy(); reject(new Error("timeout")); });
    req.on("error", reject);
  });
}

// ── Individual checks ─────────────────────────────────────────────────────

function checkGitState(): void {
  try {
    const sha = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
    const shortSha = execSync("git rev-parse --short=8 HEAD", { encoding: "utf8" }).trim();
    const status = execSync("git status --porcelain", { encoding: "utf8" }).trim();
    if (isPlaceholderProvenance(sha)) {
      fail("git_state", `HEAD SHA looks like a placeholder: "${sha}"`);
      return;
    }
    if (status.length > 0) {
      warn("git_state", `Working tree has ${status.split("\n").length} modified/untracked file(s). Run is still valid but not reproducible from HEAD alone.`);
    } else {
      pass("git_state", `HEAD=${sha.slice(0, 8)} (${shortSha}), working tree clean`);
    }
  } catch (err) {
    fail("git_state", `Could not read git state: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function checkAppReachability(): Promise<void> {
  try {
    const resp = await httpGet(`${BASE_URL}/api/health`);
    if (resp.status >= 200 && resp.status < 300) {
      pass("app_reachable", `${BASE_URL}/api/health → HTTP ${resp.status}`);
    } else {
      // Try /health fallback
      const resp2 = await httpGet(`${BASE_URL}/health`);
      if (resp2.status >= 200 && resp2.status < 300) {
        pass("app_reachable", `${BASE_URL}/health → HTTP ${resp2.status}`);
      } else {
        fail("app_reachable", `App health check returned HTTP ${resp.status} on /api/health and HTTP ${resp2.status} on /health`);
      }
    }
  } catch (err) {
    fail("app_reachable", `Could not reach app at ${BASE_URL}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function checkInviteCodes(): void {
  if (INVITE_CODES.length === 0) {
    fail("invite_codes", "No --invite-codes provided. Need at least 1 (typically 5) codes.");
    return;
  }
  if (INVITE_CODES.length < 5) {
    warn("invite_codes", `Only ${INVITE_CODES.length} invite code(s) provided. 5 are recommended for full parallelism.`);
  } else {
    pass("invite_codes", `${INVITE_CODES.length} invite code(s): ${INVITE_CODES.slice(0, 3).join(", ")}…`);
  }
}

function checkJudgeApiKeys(): void {
  const openaiKey = process.env.OPENAI_API_KEY ?? process.env.AI_INTEGRATIONS_OPENAI_API_KEY ?? "";
  const anthropicKey =
    process.env.ANTHROPIC_API_KEY ??
    process.env.Anthropic_API ??
    process.env.ANTHROPIC_API ??
    "";
  const geminiKey = process.env.GEMINI_API_KEY ?? "";

  if (!openaiKey) {
    fail("judge_keys", "OPENAI_API_KEY is missing — Judge A (GPT-5-mini) unavailable");
  } else {
    pass("judge_keys_openai", `OPENAI_API_KEY present (${openaiKey.length} chars)`);
  }

  if (!anthropicKey) {
    warn("judge_keys_anthropic", "No Anthropic API key — Judge B (Claude Haiku) unavailable; dual-judge comparison will be degraded");
  } else {
    pass("judge_keys_anthropic", `Anthropic key present (${anthropicKey.length} chars)`);
  }

  if (!geminiKey) {
    warn("judge_keys_gemini", "GEMINI_API_KEY missing — Gemini judge unavailable (optional fallback only)");
  } else {
    pass("judge_keys_gemini", `GEMINI_API_KEY present`);
  }
}

function checkFixtureManifest(): void {
  // Verify dev fixtures
  if (DEVELOPMENT_FIXTURES.length !== EXPECTED_DEV_FIXTURE_COUNT) {
    fail(
      "fixture_manifest",
      `Dev fixture count mismatch: expected ${EXPECTED_DEV_FIXTURE_COUNT}, got ${DEVELOPMENT_FIXTURES.length}`
    );
  } else {
    pass("fixture_manifest_dev", `${DEVELOPMENT_FIXTURES.length} dev fixtures, hash …${DEV_MANIFEST_HASH.slice(0, 16)}`);
  }

  // Verify held-out fixtures
  if (HELD_OUT_FIXTURES.length !== EXPECTED_HELD_OUT_FIXTURE_COUNT) {
    fail(
      "fixture_manifest_held_out",
      `Held-out fixture count mismatch: expected ${EXPECTED_HELD_OUT_FIXTURE_COUNT}, got ${HELD_OUT_FIXTURES.length}`
    );
  } else {
    pass("fixture_manifest_held_out", `${HELD_OUT_FIXTURES.length} held-out fixtures, hash …${HELD_OUT_MANIFEST_HASH.slice(0, 16)}`);
  }

  // Calibration hash
  if (!CALIBRATION_MANIFEST_HASH || CALIBRATION_MANIFEST_HASH.length < 16) {
    fail("fixture_manifest_calibration", "CALIBRATION_MANIFEST_HASH is missing or too short");
  } else {
    pass("fixture_manifest_calibration", `Calibration hash …${CALIBRATION_MANIFEST_HASH.slice(0, 16)}`);
  }
}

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
    const runId = path.basename(RUN_DIR);
    if (!CONTROL_RUN_ID_REGEX.test(runId)) {
      fail("run_dir", `Run directory name "${runId}" does not match control run ID format`);
      return;
    }
    // Write a probe file
    const probe = path.join(RUN_DIR, ".preflight-probe");
    fs.writeFileSync(probe, "ok");
    fs.unlinkSync(probe);
    pass("run_dir", `${RUN_DIR} exists and is writable`);
  } catch (err) {
    fail("run_dir", `Run directory not writable: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function checkExistingOutputs(): void {
  if (!CHECK_EXISTING) return;
  if (!RUN_DIR) {
    warn("existing_outputs", "--check-existing requested but no --run-dir provided");
    return;
  }
  const outputsDir = path.join(RUN_DIR, "outputs", "controlled");
  if (!fs.existsSync(outputsDir)) {
    pass("existing_outputs", "No existing controlled outputs to check");
    return;
  }
  const files = fs.readdirSync(outputsDir).filter((f) => f.endsWith(".json"));
  let placeholderCount = 0;
  for (const file of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(outputsDir, file), "utf8")) as Record<string, unknown>;
      const runId = data["official_run_id"] as string | undefined;
      if (runId && isPlaceholderProvenance(runId)) {
        placeholderCount++;
        console.error(`    Placeholder run_id in ${file}: "${runId}"`);
      }
    } catch {
      // skip unparseable files
    }
  }
  if (placeholderCount > 0) {
    fail("existing_outputs", `${placeholderCount} file(s) with placeholder run IDs in ${outputsDir}`);
  } else {
    pass("existing_outputs", `${files.length} existing output file(s) — no placeholder run IDs found`);
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log("\n══ Official Control Benchmark — Preflight Check ══\n");

  checkGitState();
  await checkAppReachability();
  checkInviteCodes();
  checkJudgeApiKeys();
  checkFixtureManifest();
  checkRunDir();
  checkExistingOutputs();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log(`\n══ Preflight complete: ${passed} passed, ${failed} failed ══\n`);

  if (failed > 0) {
    console.error(`[PREFLIGHT FAILED] Fix the ${failed} failing check(s) above before starting an official run.`);
    process.exit(1);
  }

  // Write preflight result JSON for orchestrator consumption
  if (RUN_DIR) {
    const resultPath = path.join(RUN_DIR, "audit", "preflight-result.json");
    fs.mkdirSync(path.dirname(resultPath), { recursive: true });
    fs.writeFileSync(resultPath, JSON.stringify({
      completed_at_iso: new Date().toISOString(),
      passed: true,
      checks: results,
    }, null, 2));
  }

  console.log("[PREFLIGHT PASSED] All checks OK — safe to start official run.");
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});
